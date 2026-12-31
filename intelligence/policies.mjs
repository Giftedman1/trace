export const policies = Object.freeze([
  {
    id: 'CSP-01', title: 'Synthetic programme payment controls', section: '1. Amount and approval',
    text: 'Compare the total settled amount with the authorised payment schedule. Only deduct a fee where the approval explicitly authorises it and the deduction is supported by provider evidence.',
    categories: ['UNDERPAYMENT', 'OVERPAYMENT', 'UNAPPROVED_TRANSACTION', 'MISSING_PAYMENT'],
  },
  {
    id: 'CSP-02', title: 'Synthetic programme payment controls', section: '2. Cycle and schedule',
    text: 'Review the approved monthly cycle and its effective dates before linking records across cycles. Require a verified approval reference for a cross-cycle correction.',
    categories: ['IDENTIFIER_MISMATCH', 'AMBIGUOUS_MATCH', 'MISSING_PAYMENT'],
  },
  {
    id: 'CSP-03', title: 'Synthetic programme payment controls', section: '3. Authorised instalments',
    text: 'Link multiple transfers as instalments where the schedule authorises them and the net settled total is supported by unique provider references.',
    categories: ['UNDERPAYMENT', 'POSSIBLE_DUPLICATE', 'OVERPAYMENT'],
  },
  {
    id: 'CSP-04', title: 'Synthetic provider settlement guide', section: '1. Settlement window',
    text: 'Use the waiting period authorised on the approval, typically seven calendar days. Once it expires, request the provider settlement extract and compare transaction status with the latest applicable confirmation.',
    categories: ['PENDING_PAYMENT', 'DELAYED_SETTLEMENT', 'MISSING_PAYMENT'],
  },
  {
    id: 'CSP-05', title: 'Synthetic provider settlement guide', section: '2. Duplicate review',
    text: 'Compare export rows and settlement identifiers. Distinguish repeated export records from separate transfers using independent proof of settlement.',
    categories: ['POSSIBLE_DUPLICATE', 'OVERPAYMENT'],
  },
  {
    id: 'CSP-06', title: 'Synthetic provider settlement guide', section: '3. Failed, reversed, and replaced transactions',
    text: 'Obtain the provider result for failed or reversed transactions. Check whether a replacement attempt settled and verify that the original transfer did not remain settled.',
    categories: ['FAILED_PAYMENT', 'REVERSED_PAYMENT', 'PENDING_PAYMENT'],
  },
  {
    id: 'CSP-07', title: 'Synthetic investigation procedures', section: '1. Complaint escalation',
    text: 'Obtain independent confirmation through approved programme channels. A complaint records a reported issue and requires verification alongside provider evidence.',
    categories: ['COMPLAINT_CONFLICT'],
  },
  {
    id: 'CSP-08', title: 'Synthetic investigation procedures', section: '2. Verified recoveries',
    text: 'Record a recovery only after finance verifies the returned amount and its settlement reference. Preserve evidence and approval of the accounting correction.',
    categories: ['OVERPAYMENT', 'UNAPPROVED_TRANSACTION', 'POSSIBLE_DUPLICATE'],
  },
]);

export function retrievePolicies(category, flags = [], limit = 3) {
  const sought = new Set([category, ...flags]);
  const ranked = policies.map(policy => ({
    policy,
    score: policy.categories.reduce((score, match) => score + (match === category ? 3 : Number(sought.has(match))), 0),
  }));
  return ranked.filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score || left.policy.id.localeCompare(right.policy.id))
    .slice(0, limit)
    .map(({ policy }) => ({ id: policy.id, title: policy.title, section: policy.section, text: policy.text, synthetic: true }));
}
