const DAY = 86_400_000;

const normal = (value) => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const dateMs = (value) => (value ? Date.parse(value) : NaN);
const atMost = (date, other, days) => Math.abs(dateMs(date) - dateMs(other)) <= days * DAY;
const STATUS_ALIASES = new Map([
  ['SUCCESSFUL', 'SUCCESS'], ['SETTLED', 'SUCCESS'], ['COMPLETED', 'SUCCESS'], ['PAID', 'SUCCESS'],
  ['REJECTED', 'FAILED'],
]);
const status = (row) => {
  const value = normal(row.transaction_status);
  return STATUS_ALIASES.get(value) ?? value;
};
const settled = (row) => status(row) === 'SUCCESS';
const reversed = (row) => ['REVERSED', 'REVERSAL'].includes(status(row));
const activeApproval = (row) => ['APPROVED', 'ACTIVE'].includes(normal(row.approval_status ?? 'APPROVED'));
const cycleOf = (row) => row.payment_cycle || row.transaction_date?.slice(0, 7) || '';
const withinCycle = (row, approval) => !row.payment_cycle || row.payment_cycle === approval.payment_cycle;
const sameCurrency = (row, approval) => (row.currency || 'NGN') === (approval.currency || 'NGN');
const sameProgramme = (row, approval) => !row.programme_id || !approval.programme_id || row.programme_id === approval.programme_id;
const expected = (approval) => approval.approved_amount_minor - (approval.authorized_deduction_minor || 0);
const addTo = (map, key, value) => {
  if (!key) return;
  const entries = map.get(key);
  if (entries) entries.push(value);
  else map.set(key, [value]);
};

function typoKeys(key) {
  const keys = new Set([key]);
  if (key.length >= 4 && key.length <= 80) {
    for (let index = 0; index < key.length; index++) {
      keys.add(key.slice(0, index) + key.slice(index + 1));
    }
  }
  return keys;
}

function transactionFingerprint(row) {
  return JSON.stringify([
    row.approval_reference, row.beneficiary_id, row.provider, row.transaction_amount_minor,
    row.transaction_date, status(row), row.settlement_date, row.payment_reference, row.currency,
    row.payment_cycle, row.reverses_transaction_id,
  ].map((value) => value || ''));
}

function assertAmount(amount, label) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError(`${label} must be nonnegative integer minor units.`);
}

function candidateMatches(row, candidates, reference, beneficiary) {
  const rowCycle = cycleOf(row);
  const beneficiaryTypos = typoKeys(beneficiary);
  return [...candidates].flatMap((approval) => {
    if (!sameCurrency(row, approval) || !sameProgramme(row, approval)) return [];
    const candidateBeneficiary = normal(approval.beneficiary_id);
    const exactBeneficiary = beneficiary && beneficiary === candidateBeneficiary;
    const fuzzyBeneficiary = beneficiary && candidateBeneficiary && !exactBeneficiary &&
      [...typoKeys(candidateBeneficiary)].some((key) => beneficiaryTypos.has(key));
    const exactReference = reference === approval;
    const sameCycle = rowCycle === approval.payment_cycle;
    const nearDate = atMost(row.transaction_date, approval.approval_date, 31);
    const sameAmount = row.transaction_amount_minor === expected(approval);
    if (!exactReference && ((!exactBeneficiary && !fuzzyBeneficiary) || (!sameCycle && !nearDate))) return [];
    const score = (exactReference ? 50 : 0) + (exactBeneficiary ? 50 : fuzzyBeneficiary ? 30 : 0) +
      (sameCycle ? 20 : 0) + (sameAmount ? 20 : 0) + (nearDate ? 10 : 0);
    if (score < 50) return [];
    return [{
      approval_id: approval.approval_id,
      score: Math.min(score, 100),
      reasons: [
        exactReference && 'Approval reference', exactBeneficiary && 'Normalised beneficiary ID',
        fuzzyBeneficiary && 'Similar beneficiary ID', sameCycle && 'Same payment cycle',
        sameAmount && 'Same expected amount', nearDate && 'Date within 31 days',
      ].filter(Boolean),
    }];
  }).sort((a, b) => b.score - a.score || a.approval_id.localeCompare(b.approval_id)).slice(0, 3);
}

function validReversal(row, target) {
  return target && settled(target) && sameCurrency(row, target) && sameProgramme(row, target) &&
    row.provider === target.provider && row.transaction_amount_minor === target.transaction_amount_minor &&
    row.transaction_date >= target.transaction_date;
}

function linkedPaymentResult(approval, rows, flags, asOf) {
  const reversalTargets = new Set();
  const rowById = new Map(rows.map((row) => [row.transaction_id, row]));
  let reversalIssue = false;
  for (const row of rows.filter(reversed)) {
    if (!row.reverses_transaction_id && status(row) === 'REVERSED') continue;
    const target = rowById.get(row.reverses_transaction_id);
    if (validReversal(row, target) && !reversalTargets.has(target.transaction_id)) {
      reversalTargets.add(target.transaction_id);
    } else {
      reversalIssue = true;
    }
  }
  const successes = rows.filter((row) => settled(row) && !reversalTargets.has(row.transaction_id) && !row.duplicate_export);
  const confirmedMinor = successes.reduce((sum, row) => sum + row.transaction_amount_minor, 0);
  assertAmount(confirmedMinor, 'Confirmed total');
  const differenceMinor = expected(approval) - confirmedMinor;
  const pending = rows.some((row) => status(row) === 'PENDING');
  const hasReversal = rows.some(reversed);
  if (!rows.length) flags.add('MISSING_PAYMENT');
  if (pending) flags.add('PENDING_PAYMENT');
  if (reversalIssue || (hasReversal && differenceMinor > 0)) flags.add('REVERSED_PAYMENT');
  if (rows.some((row) => status(row) === 'FAILED') && differenceMinor > 0) flags.add('FAILED_PAYMENT');
  if (successes.length > 1 && approval.installments_allowed !== true && approval.installments_allowed !== 1) {
    flags.add('POSSIBLE_DUPLICATE');
  }
  if (successes.length && differenceMinor > 0) flags.add('UNDERPAYMENT');
  if (differenceMinor < 0) flags.add('OVERPAYMENT');
  const allowedDays = approval.authorized_wait_days ?? 7;
  if (successes.some((row) => dateMs(row.settlement_date || row.transaction_date) - dateMs(approval.approval_date) > allowedDays * DAY) ||
      (pending && dateMs(asOf) - dateMs(approval.approval_date) > allowedDays * DAY)) {
    flags.add('DELAYED_SETTLEMENT');
  }
  return { confirmedMinor, differenceMinor };
}

const CATEGORY_ORDER = [
  'IDENTIFIER_MISMATCH', 'AMBIGUOUS_MATCH', 'UNAPPROVED_TRANSACTION', 'MISSING_PAYMENT',
  'POSSIBLE_DUPLICATE', 'REVERSED_PAYMENT', 'FAILED_PAYMENT', 'PENDING_PAYMENT', 'UNDERPAYMENT',
  'OVERPAYMENT', 'DELAYED_SETTLEMENT', 'COMPLAINT_CONFLICT',
];

const paymentReferenceKey = (row) => row.payment_reference && settled(row) &&
  JSON.stringify([row.provider, row.payment_reference]);

function discrepancy(flags) {
  const sorted = CATEGORY_ORDER.filter((category) => flags.has(category));
  return { category: sorted[0] ?? 'MATCHED', flags: sorted };
}

export function reconcile({
  approvals, transactions, beneficiaries = [], confirmations = [], complaints = [],
  asOf = '2026-07-01', approximate = true, reviewedLinks = {},
}) {
  const eligible = approvals.filter(activeApproval);
  const approvalsById = new Map();
  const approvalReferences = new Map();
  const beneficiaryKeys = new Map();
  const beneficiariesById = new Map(beneficiaries.map((row) => [row.beneficiary_id, row]));
  const evidenceConfirmations = new Map();
  const evidenceComplaints = new Map();
  const approvalFlags = new Map();
  const allocations = new Map();
  const groupedTransactions = new Map();
  const unmatchedCandidates = [];
  const unallocated = [];
  const providerReferences = new Map();
  const transactionsById = new Map(transactions.map((row) => [row.transaction_id, row]));

  for (const approval of eligible) {
    assertAmount(approval.approved_amount_minor, 'Approval amount');
    assertAmount(approval.authorized_deduction_minor || 0, 'Authorised deduction');
    assertAmount(expected(approval), 'Net expected amount');
    if (!approval.approval_id || approvalsById.has(approval.approval_id)) throw new Error('Approval identifiers must be unique.');
    approvalsById.set(approval.approval_id, approval);
    addTo(approvalReferences, normal(approval.approval_id), approval);
    addTo(approvalReferences, normal(approval.corrected_reference), approval);
    if (approximate) {
      for (const key of typoKeys(normal(approval.beneficiary_id))) addTo(beneficiaryKeys, key, approval);
    }
    approvalFlags.set(approval.approval_id, new Set());
  }
  for (const row of confirmations) addTo(evidenceConfirmations, row.transaction_id, row);
  for (const row of complaints) addTo(evidenceComplaints, row.related_transaction_id, row);
  for (const row of transactions) {
    assertAmount(row.transaction_amount_minor, 'Transaction amount');
    if (!row.transaction_id) throw new Error('Every transaction requires an identifier.');
    addTo(groupedTransactions, row.transaction_id, row);
    addTo(providerReferences, paymentReferenceKey(row), row);
  }

  const transactionEntries = [...groupedTransactions].sort(([left], [right]) => left.localeCompare(right));
  const referenceDuplicates = new Map();
  const referenceConflicts = new Set();
  for (const [key, rows] of providerReferences) {
    if (rows.length < 2) continue;
    const fingerprints = new Set(rows.map(transactionFingerprint));
    if (fingerprints.size > 1) referenceConflicts.add(key);
    else referenceDuplicates.set(key, rows.map((row) => row.transaction_id).sort((a, b) => a.localeCompare(b))[0]);
  }
  for (const [id, entries] of transactionEntries) {
    const row = entries[0];
    const duplicateConflict = entries.some((entry) => transactionFingerprint(entry) !== transactionFingerprint(row));
    const beneficiary = normal(row.beneficiary_id);
    const reversalTarget = row.reverses_transaction_id && transactionsById.get(row.reverses_transaction_id);
    const approvalReference = row.approval_reference || reversalTarget?.approval_reference;
    const exactReferences = [...new Set(approvalReferences.get(normal(approvalReference)) || [])];
    const reference = exactReferences.length === 1 ? exactReferences[0] : null;
    const reviewTarget = Object.hasOwn(reviewedLinks, id) && approvalsById.get(reviewedLinks[id]);
    const acceptedReview = reviewTarget && sameCurrency(row, reviewTarget) && sameProgramme(row, reviewTarget);
    const exact = reference && sameCurrency(row, reference) && sameProgramme(row, reference) && withinCycle(row, reference) &&
      (!beneficiary || beneficiary === normal(reference.beneficiary_id));
    const approved = acceptedReview ? reviewTarget : exact ? reference : null;
    const providerKey = paymentReferenceKey(row);
    const referenceConflict = referenceConflicts.has(providerKey);
    const primaryExportId = referenceDuplicates.get(providerKey);
    const duplicateExport = Boolean(primaryExportId && id !== primaryExportId);

    if (approved && !duplicateConflict) {
      if (entries.length > 1 || duplicateExport || referenceConflict) approvalFlags.get(approved.approval_id).add('POSSIBLE_DUPLICATE');
      addTo(allocations, approved.approval_id, duplicateExport || referenceConflict ? { ...row, duplicate_export: true } : row);
      continue;
    }
    const potential = new Set(exactReferences);
    if (approximate) {
      for (const key of typoKeys(beneficiary)) {
        for (const approval of beneficiaryKeys.get(key) || []) potential.add(approval);
      }
    }
    const candidates = candidateMatches(row, potential, reference, beneficiary);
    const flags = new Set([
      exactReferences.length > 1 || (!reference && candidates.length) ? 'AMBIGUOUS_MATCH'
        : reference ? 'IDENTIFIER_MISMATCH' : 'UNAPPROVED_TRANSACTION',
    ]);
    if (duplicateConflict || duplicateExport || referenceConflict) flags.add('POSSIBLE_DUPLICATE');
    if (candidates.length) unmatchedCandidates.push({ transaction_id: id, candidates });
    unallocated.push({ row, reference, candidates, flags, duplicateConflict: duplicateConflict || referenceConflict, duplicateExport });
  }

  const results = [];
  for (const approval of eligible) {
    const id = approval.approval_id;
    const rows = allocations.get(id) || [];
    const flags = approvalFlags.get(id);
    const { confirmedMinor, differenceMinor } = linkedPaymentResult(approval, rows, flags, asOf);
    const supportingConfirmations = rows.flatMap((row) => evidenceConfirmations.get(row.transaction_id) || []);
    const supportingComplaints = rows.flatMap((row) => evidenceComplaints.get(row.transaction_id) || []);
    if (confirmedMinor >= expected(approval) && confirmedMinor > 0 &&
        supportingComplaints.some((row) => ['NONRECEIPT', 'MISSINGPAYMENT', 'PAYMENTNOTRECEIVED'].includes(normal(row.complaint_category)) &&
          !['RESOLVED', 'CLOSED'].includes(normal(row.resolution_status)))) flags.add('COMPLAINT_CONFLICT');
    const beneficiary = beneficiariesById.get(approval.beneficiary_id);
    results.push({
      id: `TRC-A-${encodeURIComponent(id)}`,
      approval_id: id,
      programme_id: approval.programme_id,
      beneficiary_id: approval.beneficiary_id,
      state: beneficiary?.state || approval.state || 'Unspecified',
      provider: rows.find(settled)?.provider || rows[0]?.provider || 'Unassigned',
      payment_cycle: approval.payment_cycle,
      ...discrepancy(flags),
      approved_minor: approval.approved_amount_minor,
      confirmed_minor: confirmedMinor,
      difference_minor: differenceMinor,
      exposure_minor: Math.abs(differenceMinor),
      expected_minor: expected(approval),
      transaction_ids: rows.map((row) => row.transaction_id),
      confirmation_ids: supportingConfirmations.map((row) => row.confirmation_id),
      complaint_ids: supportingComplaints.map((row) => row.complaint_id),
      candidates: [],
      occurred_at: approval.approval_date,
    });
  }
  const remainingShortfalls = new Map(results.map((result) => [result.approval_id, Math.max(0, result.difference_minor)]));
  const unallocatedById = new Map(unallocated.map((entry) => [entry.row.transaction_id, entry]));
  const unallocatedReversals = new Set();
  for (const entry of unallocated) {
    const { row } = entry;
    if (!reversed(row)) continue;
    entry.flags.add('REVERSED_PAYMENT');
    const target = unallocatedById.get(row.reverses_transaction_id);
    if (!entry.duplicateConflict && target && !target.duplicateConflict && validReversal(row, target.row)) {
      unallocatedReversals.add(target.row.transaction_id);
      target.flags.add('REVERSED_PAYMENT');
    }
  }
  for (const { row, reference, candidates, flags, duplicateConflict, duplicateExport } of unallocated) {
    const beneficiary = beneficiariesById.get(row.beneficiary_id);
    const confirmed = settled(row) && !duplicateConflict && !duplicateExport && !unallocatedReversals.has(row.transaction_id)
      ? row.transaction_amount_minor : 0;
    // Account for possible overlap in exposure without allocating any source payment.
    const leadingCandidate = candidates[0]?.approval_id;
    const possibleOverlap = Math.min(confirmed, remainingShortfalls.get(leadingCandidate) ?? 0);
    if (possibleOverlap) remainingShortfalls.set(leadingCandidate, remainingShortfalls.get(leadingCandidate) - possibleOverlap);
    results.push({
      id: `TRC-T-${encodeURIComponent(row.transaction_id)}`,
      approval_id: null,
      programme_id: row.programme_id || reference?.programme_id || beneficiary?.programme_id || 'CSP-NG',
      beneficiary_id: row.beneficiary_id || null,
      state: beneficiary?.state || 'Unspecified',
      provider: row.provider || 'Unassigned',
      payment_cycle: row.transaction_date?.slice(0, 7) || row.payment_cycle || '',
      ...discrepancy(flags),
      approved_minor: 0,
      confirmed_minor: confirmed,
      difference_minor: -confirmed || 0,
      exposure_minor: confirmed - possibleOverlap,
      potential_overlap_minor: possibleOverlap,
      expected_minor: 0,
      transaction_ids: [row.transaction_id],
      confirmation_ids: (evidenceConfirmations.get(row.transaction_id) || []).map((entry) => entry.confirmation_id),
      complaint_ids: (evidenceComplaints.get(row.transaction_id) || []).map((entry) => entry.complaint_id),
      candidates,
      occurred_at: row.transaction_date,
    });
  }
  return { results, cases: results.filter((result) => result.category !== 'MATCHED'), unmatchedCandidates };
}
