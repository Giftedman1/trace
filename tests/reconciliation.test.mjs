import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconcile } from '../shared/reconcile.mjs';
import { generateDataset } from '../shared/synthetic.mjs';

const approval = {
  approval_id: 'PAY-A1', beneficiary_id: 'BNF-001', programme_id: 'CSP-NG', payment_cycle: '2026-01',
  approval_date: '2026-01-05', approved_amount_minor: 10_050, currency: 'NGN', approval_status: 'approved',
};
const payment = {
  transaction_id: 'TX-A1', approval_reference: 'PAY-A1', beneficiary_id: 'BNF-001', payment_cycle: '2026-01',
  transaction_date: '2026-01-06', settlement_date: '2026-01-07', transaction_amount_minor: 10_050,
  provider: 'Fictional Transfers', payment_reference: 'REF-A1', currency: 'NGN', transaction_status: 'success',
};
const run = (transactions, extra = {}) => reconcile({
  approvals: [approval], transactions, asOf: '2026-01-12', ...extra,
});
const change = (properties) => ({ ...payment, ...properties });
const get = (transactions, extra) => run(transactions, extra).results[0];

test('matching preserves exact kobo amounts and normalises punctuation and spacing', () => {
  const result = get([change({ approval_reference: ' pay_a1 ', beneficiary_id: 'bnf001' })]);
  assert.equal(result.category, 'MATCHED');
  assert.equal(result.confirmed_minor, 10_050);
  assert.deepEqual(result.transaction_ids, ['TX-A1']);
});

test('missing, underpayments and overpayments keep a signed difference and one exposure', () => {
  assert.equal(get([]).category, 'MISSING_PAYMENT');
  assert.equal(get([]).exposure_minor, 10_050);
  const short = get([change({ transaction_amount_minor: 9_000 })]);
  const over = get([change({ transaction_amount_minor: 11_000 })]);
  assert.deepEqual([short.category, short.difference_minor, short.exposure_minor], ['UNDERPAYMENT', 1050, 1050]);
  assert.deepEqual([over.category, over.difference_minor, over.exposure_minor], ['OVERPAYMENT', -950, 950]);
});

test('duplicate exports are counted once and conflicting provider references are quarantined', () => {
  const duplicate = get([payment, change({ transaction_id: 'TX-COPY' }), payment]);
  assert.equal(duplicate.category, 'POSSIBLE_DUPLICATE');
  assert.equal(duplicate.confirmed_minor, 10_050);
  assert.equal(duplicate.exposure_minor, 0);
  const conflict = get([payment, change({ transaction_id: 'TX-COPY', transaction_amount_minor: 9_000 })]);
  assert.equal(conflict.category, 'POSSIBLE_DUPLICATE');
  assert.equal(conflict.confirmed_minor, 0);
});

test('multiple distinct successful transfers remain visible and contribute to net confirmed amount', () => {
  const second = change({ transaction_id: 'TX-TWO', payment_reference: 'REF-TWO' });
  const result = get([payment, second]);
  assert.deepEqual(result.flags, ['POSSIBLE_DUPLICATE', 'OVERPAYMENT']);
  assert.equal(result.confirmed_minor, 20_100);
  assert.equal(result.exposure_minor, 10_050);
});

test('approved instalments and deductions reconcile against authorised net amounts', () => {
  const partOne = change({ transaction_amount_minor: 5_000 });
  const partTwo = change({ transaction_id: 'TX-02', payment_reference: 'REF-02', transaction_amount_minor: 5_000 });
  const result = get([partOne, partTwo], {
    approvals: [{ ...approval, installments_allowed: true, authorized_deduction_minor: 50 }],
  });
  assert.equal(result.category, 'MATCHED');
  assert.equal(result.approved_minor, 10_050);
  assert.equal(result.confirmed_minor, 10_000);
  assert.equal(result.expected_minor, 10_000);
});

test('failed retries and a verified reversal followed by a replacement are not double counted', () => {
  const attempt = change({ transaction_status: 'failed', settlement_date: '' });
  const replacement = change({ transaction_id: 'TX-02', payment_reference: 'REF-02' });
  assert.equal(get([attempt]).category, 'FAILED_PAYMENT');
  assert.equal(get([attempt, replacement]).category, 'MATCHED');
  const reversal = change({
    transaction_id: 'TX-R', payment_reference: 'REF-R', transaction_date: '2026-01-07',
    transaction_status: 'reversal', reverses_transaction_id: 'TX-A1',
  });
  assert.equal(get([payment, reversal]).category, 'REVERSED_PAYMENT');
  assert.equal(get([payment, reversal]).confirmed_minor, 0);
  assert.equal(get([payment, reversal, replacement]).category, 'MATCHED');
  const invalidReversal = { ...reversal, transaction_amount_minor: 50 };
  assert.equal(get([payment, invalidReversal]).confirmed_minor, 10_050);
  assert.equal(get([payment, invalidReversal]).category, 'REVERSED_PAYMENT');
});

test('a pending settlement can carry an age flag without a second exposure', () => {
  const pending = change({ transaction_status: 'pending', settlement_date: '' });
  const result = get([pending], { asOf: '2026-01-20' });
  assert.deepEqual(result.flags, ['PENDING_PAYMENT', 'DELAYED_SETTLEMENT']);
  assert.equal(result.exposure_minor, 10_050);
});

test('approximate matching suggests candidates and only a reviewed link allocates a payment', () => {
  const row = change({ approval_reference: 'TY-PO', beneficiary_id: 'BNFX-001' });
  const result = run([row]);
  assert.equal(result.results[0].category, 'MISSING_PAYMENT');
  assert.equal(result.results[1].category, 'AMBIGUOUS_MATCH');
  assert.equal(result.results[1].exposure_minor, 0);
  assert.equal(result.unmatchedCandidates[0].candidates[0].approval_id, 'PAY-A1');
  const reviewed = run([row], { reviewedLinks: { 'TX-A1': 'PAY-A1' } });
  assert.equal(reviewed.results[0].category, 'MATCHED');
  assert.equal(reviewed.results[0].id, result.results[0].id);
  assert.equal(run([row], { approximate: false }).unmatchedCandidates.length, 0);
});

test('only one unallocated payment can overlap the same approval shortfall', () => {
  const first = change({ approval_reference: '', payment_reference: 'REF-ONE' });
  const second = change({ transaction_id: 'TX-TWO', approval_reference: '', payment_reference: 'REF-TWO' });
  const { results } = run([first, second]);
  assert.equal(results[0].confirmed_minor, 0);
  assert.equal(results.reduce((total, item) => total + item.exposure_minor, 0), 20_100);
  assert.equal(results.reduce((total, item) => total + (item.potential_overlap_minor || 0), 0), 10_050);
  assert.equal(run([payment, second]).results[1].exposure_minor, 10_050);
});

test('a verified reversal cancels a successful unallocated payment without assigning either row', () => {
  const original = change({ approval_reference: '', beneficiary_id: '' });
  const reversal = {
    ...original, transaction_id: 'TX-REVERSE', transaction_status: 'reversal', payment_reference: 'REF-REV',
    transaction_date: '2026-01-08', reverses_transaction_id: 'TX-A1',
  };
  const { results } = run([original, reversal]);
  assert.equal(results[1].confirmed_minor, 0);
  assert.equal(results[1].exposure_minor, 0);
  assert.ok(results[1].flags.includes('REVERSED_PAYMENT'));
  const unrelatedProvider = { ...reversal, provider: 'Other Fictional Transfers' };
  assert.equal(run([original, unrelatedProvider]).results[1].confirmed_minor, 10_050);
});

test('reference collisions, cycle disagreements and currency mismatches do not allocate automatically', () => {
  const other = { ...approval, approval_id: 'PAY-A2', corrected_reference: 'PAY_A1', payment_cycle: '2026-02' };
  const collision = run([payment], { approvals: [approval, other] });
  assert.equal(collision.results[2].category, 'AMBIGUOUS_MATCH');
  const wrongCycle = run([change({ payment_cycle: '2026-02' })]).results;
  assert.equal(wrongCycle[0].confirmed_minor, 0);
  assert.equal(wrongCycle[1].category, 'IDENTIFIER_MISMATCH');
  assert.equal(wrongCycle[1].payment_cycle, '2026-01');
  assert.equal(get([change({ currency: 'USD' })], { reviewedLinks: { 'TX-A1': 'PAY-A1' } }).confirmed_minor, 0);
});

test('unapproved payments and contradictory complaints retain source identifiers', () => {
  const complaint = {
    complaint_id: 'CMP-A', related_transaction_id: 'TX-A1', complaint_category: 'non_receipt', resolution_status: 'open',
  };
  const result = run([payment, change({ transaction_id: 'TX-X', payment_reference: 'REF-X', approval_reference: '', beneficiary_id: '' })], {
    complaints: [complaint], confirmations: [{ confirmation_id: 'CNF-A', transaction_id: 'TX-A1' }],
  });
  assert.deepEqual(result.results[0].complaint_ids, ['CMP-A']);
  assert.deepEqual(result.results[0].confirmation_ids, ['CNF-A']);
  assert.equal(result.results[0].category, 'COMPLAINT_CONFLICT');
  assert.equal(result.results[1].category, 'UNAPPROVED_TRANSACTION');
  assert.equal(result.results[1].exposure_minor, 10_050);
});

test('invalid monetary inputs and missing source identifiers fail visibly', () => {
  assert.throws(() => get([change({ transaction_amount_minor: 0.5 })]), /minor units/);
  assert.throws(() => get([change({ transaction_id: '' })]), /identifier/);
  assert.throws(() => run([], { approvals: [approval, approval] }), /unique/);
});

test('synthetic generator is reproducible and outputs all six independent payment cycles', () => {
  const { ground_truth, ...sources } = generateDataset({ size: 30, seed: 12 });
  const repeat = generateDataset({ size: 30, seed: 12 });
  assert.deepEqual(sources.approvals, repeat.approvals);
  assert.equal(sources.approvals.length, 180);
  assert.equal(new Set(sources.approvals.map((row) => row.payment_cycle)).size, 6);
  assert.ok(ground_truth.every((row) => row.category));
  assert.equal(reconcile(sources).results.filter((row) => row.approval_id).length, 180);
});
