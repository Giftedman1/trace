import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { amountString, csvText, importKinds, parseImport } from '../backend/imports.mjs';
import { createZip, writeWorkbook } from '../backend/workbook.mjs';
import { reconcile } from '../shared/reconcile.mjs';

const directory = resolve('frontend/public/samples');
mkdirSync(directory, { recursive: true });
const names = ['Ahmed', 'Fatima', 'Ibrahim', 'Aisha', 'Musa', ...Array.from({ length: 19 }, (_, n) => `Training participant ${n + 6}`)];
const people = names.map((name, n) => ({ beneficiary_id: `SAMPLE-B${n + 1}`, synthetic_display_name: name, state: ['Kwara', 'Kano', 'Kaduna'][n % 3], programme_id: 'CSP-NG' }));
const approvals = people.slice(0, 23).map(({ beneficiary_id }, n) => ({ approval_id: `SAMPLE-A${n + 1}`, beneficiary_id, payment_cycle: '2026-06', approved_amount: 50_000, approval_date: '2026-06-01', currency: 'NGN', installments_allowed: n === 11 ? 'yes' : 'no', authorized_wait_days: 7 }));
const cycle = '2026-06';
const transaction = (n, suffix, amount = 50_000, status = 'successful', options = {}) => ({
  transaction_id: `SAMPLE-T${n}${suffix}`, approval_reference: `SAMPLE-A${n}`, beneficiary_id: `SAMPLE-B${n}`,
  provider: 'Fictional RiverPay', transaction_amount: amount, transaction_date: '2026-06-04', transaction_status: status,
  payment_reference: `DEMO-REF${n}${suffix}`, currency: 'NGN', payment_cycle: cycle, ...options,
});
const first = [transaction(1, 'A'), transaction(2, 'A', 35_000), transaction(3, 'A', 50_000, 'failed'), transaction(4, 'A'), transaction(5, 'A'), transaction(5, 'B')];
const transactions = [...first, transaction(7, 'A', 60_000), transaction(8, 'A', 50_000, 'pending'),
  transaction(9, 'A'), transaction(9, 'B', 50_000, 'reversal', { reverses_transaction_id: 'SAMPLE-T9A' }),
  transaction(10, 'A', 50_000, 'successful', { settlement_date: '2026-06-18' }), transaction(11, 'A'),
  transaction(12, 'A', 20_000), transaction(12, 'B', 30_000), transaction(13, 'A', 50_000, 'failed'), transaction(13, 'B'),
  transaction(14, 'A', 50_000, 'successful', { approval_reference: 'SAMPLE-A14-TYPO' }),
  ...Array.from({ length: 9 }, (_, i) => transaction(i + 15, 'A')), transaction(24, 'A', 25_000)];
const confirmations = [{ confirmation_id: 'SAMPLE-C1', transaction_id: 'SAMPLE-T1A', confirmation_date: '2026-06-05', confirmation_status: 'confirmed', currency: 'NGN', confirmed_amount: 50_000 }];
const complaints = [{ complaint_id: 'SAMPLE-K1', beneficiary_id: 'SAMPLE-B11', related_transaction_id: 'SAMPLE-T11A', complaint_date: '2026-06-08', complaint_text: 'Fictional participant reported the payment was not received.', complaint_category: 'non_receipt', resolution_status: 'open' }];
const files = { beneficiaries: 'beneficiaries', approvals: 'approved-payments', transactions: 'provider-transactions', confirmations: 'provider-confirmations', complaints: 'beneficiary-complaints' };

function makeSamples(dataset) {
  const parts = {};
  const source = Object.fromEntries(Object.keys(files).map(kind => [kind, []]));
  for (const [kind, records] of Object.entries(dataset)) {
    const fields = importKinds[kind].fields;
    const rows = [fields, ...records.map(record => fields.map(field => record[field] ?? ''))];
    const name = files[kind];
    parts[`${name}.csv`] = csvText(rows);
    parts[`${name}.xlsx`] = writeWorkbook(rows);
    const parsed = ['csv', 'xlsx'].map(extension => {
      const filename = `${name}.${extension}`;
      const result = parseImport({ kind, filename, content: Buffer.from(parts[filename]).toString('base64') }, source, { sandbox: true });
      assert.deepEqual(result.rejected, []);
      assert.equal(result.accepted.length, records.length);
      return result.accepted;
    });
    assert.deepEqual(...parsed);
    source[kind] = parsed[0];
  }
  return { parts, source };
}

const five = makeSamples({ beneficiaries: people.slice(0, 5), approvals: approvals.slice(0, 5), transactions: first });
const full = makeSamples({ beneficiaries: people, approvals, transactions, confirmations, complaints });
const run = source => reconcile({ ...source, asOf: '2026-07-01' });
const small = run(five.source).results;
const totals = ['approved_minor', 'confirmed_minor'].map(key => small.reduce((sum, row) => sum + row[key], 0));
const gross = small.reduce((sum, row) => sum + Math.abs(row.difference_minor), 0);
assert.deepEqual([...totals, totals[0] - totals[1], gross], [25_000_000, 23_500_000, 1_500_000, 11_500_000]);
assert.deepEqual(small.map(row => row.category), ['MATCHED', 'UNDERPAYMENT', 'FAILED_PAYMENT', 'MATCHED', 'POSSIBLE_DUPLICATE']);
const changedTransactions = five.source.transactions.map(row => row.transaction_id === 'SAMPLE-T2A' ? { ...row, transaction_amount_minor: 4_500_000 } : row);
assert.equal(run({ ...five.source, transactions: changedTransactions }).cases.find(row => row.approval_id === 'SAMPLE-A2').difference_minor, 500_000);
const fullResult = run(full.source);
const table = rows => rows.map(row => `| ${row.approval_id || row.transaction_ids[0]} | ${row.category} | ${amountString(row.approved_minor)} | ${amountString(row.confirmed_minor)} | ${amountString(row.difference_minor)} |`).join('\n');
const headings = '| Record | Classification | Approved (NGN) | Confirmed (NGN) | Difference (NGN) |\n| --- | --- | ---: | ---: | ---: | ---: |\n';
const expected = `# Expected sample results\n\nImport beneficiaries, approvals and transactions in that order. For the 24-beneficiary pack, then import confirmations and complaints. Run reconciliation as of 2026-07-01. Files are fictional and separate from the frozen evaluation.\n\n## Five-payment walkthrough\n\n${headings}${table(small)}\n\nApproved ₦250,000, confirmed ₦235,000, net shortfall ₦15,000 and gross absolute differences ₦115,000 (₦15,000 + ₦50,000 + ₦50,000). Musa has two distinct settled references. The excess is not treated as a repeated export.\n\nChange the amount of SAMPLE-T2A from 35000 to 45000 in provider-transactions.xlsx. Select Replace all records of this source type, preview, confirm and rerun. The Fatima case (SAMPLE-A2) changes from ₦15,000 to ₦5,000.\n\n## Full sample cases\n\n${headings}${table(fullResult.cases)}\n\nThe two author­ised instalments in SAMPLE-A12 and the completed retry in SAMPLE-A13 reconcile exactly.\n`;

const dictionaryFields = {
  beneficiary_id: 'Fictional person identifier | identifier | SAMPLE-B2', synthetic_display_name: 'Fictional display name | text | Fatima',
  state: 'Nigerian state | text | Kwara', lga: 'Local government area | text | Ilorin West', registration_date: 'Registration date | date | 2026-06-01', programme_id: 'Programme code | identifier | CSP-NG', eligibility_status: 'Eligibility label | text | eligible',
  approval_id: 'Unique approval key | identifier | SAMPLE-A2', payment_cycle: 'Approval period | YYYY-MM | 2026-06', approved_amount: 'Authorised amount in naira | decimal | 50000.00', approval_date: 'Approval date | date | 2026-06-01', currency: 'Currency code | text | NGN', approval_status: 'Approval state | text | approved', authorized_deduction: 'Approved deduction in naira | decimal | 0.00', installments_allowed: 'Allow instalments | yes/no | yes', authorized_wait_days: 'Settlement threshold in days | integer | 7', corrected_reference: 'Corrected payment key | identifier | SAMPLE-A14',
  transaction_id: 'Unique provider row key | identifier | SAMPLE-T2A', approval_reference: 'Approval key supplied by provider | identifier | SAMPLE-A2', provider: 'Fictional provider label | text | Fictional RiverPay', transaction_amount: 'Provider amount in naira | decimal | 35000.00', transaction_date: 'Provider transaction date | date | 2026-06-04', transaction_status: 'Provider status | text | successful', settlement_date: 'Observed settlement date | date | 2026-06-05', payment_reference: 'Separate provider payment reference | identifier | DEMO-REF2A', reverses_transaction_id: 'Original transaction required for a reversal | identifier | SAMPLE-T9A',
  confirmation_id: 'Unique confirmation key | identifier | SAMPLE-C1', confirmation_date: 'Provider confirmation date | date | 2026-06-05', confirmation_status: 'Provider confirmation label | text | confirmed', confirmation_reference: 'Provider confirmation reference | identifier | SAMPLE-REF-C1', confirmed_amount: 'Provider-confirmed amount in naira | decimal | 50000.00',
  complaint_id: 'Unique fictional complaint key | identifier | SAMPLE-K1', related_transaction_id: 'Existing related transaction key | identifier | SAMPLE-T11A', complaint_date: 'Complaint date | date | 2026-06-08', complaint_text: 'Fictional complaint description | text | Participant reported no payment.', complaint_category: 'Complaint label | text | non_receipt', resolution_status: 'Complaint resolution label | text | open',
};
const dictionary = '# Sample data dictionary\n\nUse UTF-8 CSV or a one-sheet XLSX with a header row. Dates are YYYY-MM-DD. Amounts are plain NGN decimals, without symbols or thousands separators. An exact amount header with `_minor` appended instead expects integer kobo. Identifiers start with a letter or digit, use up to 80 characters, and allow letters, digits, period, underscore, colon, slash and hyphen. Keep source IDs unique per file type.\n\nProvider statuses are `successful`, `failed`, `pending`, `reversed` and `reversal`. Common aliases include `success`, `settled`, `completed` and `paid` for `successful`, and `rejected` for `failed`. `reversal` requires the original transaction ID.\n\n' + Object.entries(importKinds).map(([kind, spec]) => `## ${kind}\n\n| Column | Required | Meaning | Type | Example |\n| --- | --- | --- | --- | --- |\n${spec.fields.map(field => `| ${field} | ${spec.required.includes(field) ? 'Yes' : 'No'} | ${dictionaryFields[field]} |`).join('\n')}\n`).join('\n');

for (const [file, value] of Object.entries(full.parts)) writeFileSync(resolve(directory, file), value);
writeFileSync(resolve(directory, 'data-dictionary.md'), dictionary);
writeFileSync(resolve(directory, 'expected-results.md'), expected);
const notes = { 'data-dictionary.md': dictionary, 'expected-results.md': expected };
writeFileSync(resolve(directory, 'trace-five-payments.zip'), createZip({ ...five.parts, ...notes }));
writeFileSync(resolve(directory, 'trace-sample-data.zip'), createZip({ ...full.parts, ...notes, ...Object.fromEntries(Object.entries(five.parts).map(([name, value]) => [`five-payments/${name}`, value])) }));
console.log(`Verified both file formats and the five-payment arithmetic. The full sample has ${fullResult.cases.length} cases.`);
