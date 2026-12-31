const dayMs = 86_400_000;
const closedStatuses = new Set(['resolved', 'false positive']);
const urgencyByCategory = {
  POSSIBLE_DUPLICATE: 0.95,
  UNAPPROVED_TRANSACTION: 0.9,
  COMPLAINT_CONFLICT: 0.9,
  REVERSED_PAYMENT: 0.75,
  FAILED_PAYMENT: 0.75,
  MISSING_PAYMENT: 0.75,
  UNDERPAYMENT: 0.7,
  OVERPAYMENT: 0.65,
  DELAYED_SETTLEMENT: 0.6,
  IDENTIFIER_MISMATCH: 0.6,
  AMBIGUOUS_MATCH: 0.5,
  PENDING_PAYMENT: 0.45,
  MATCHED: 0,
};

export const defaultWeights = Object.freeze({
  financialExposure: 0.35,
  caseAge: 0.2,
  operationalUrgency: 0.2,
  evidenceAvailability: 0.1,
  linkedDiscrepancies: 0.15,
});

function exposure(caseRecord) {
  const amount = caseRecord.exposure_minor ?? caseRecord.exposure ?? 0;
  return Number.isSafeInteger(amount) ? Math.max(0, amount) : 0;
}

function age(caseRecord, asOf) {
  if (Number.isSafeInteger(caseRecord.ageDays) && caseRecord.ageDays >= 0) return caseRecord.ageDays;
  const opened = Date.parse(caseRecord.occurredAt ?? caseRecord.occurred_at ?? caseRecord.createdAt ?? caseRecord.created_at ?? '');
  return Number.isFinite(opened) ? Math.max(0, Math.floor((Date.parse(asOf) - opened) / dayMs)) : 0;
}

export function prioritize(caseRecord, { weights = {}, asOf = new Date().toISOString() } = {}) {
  const effectiveWeights = { ...defaultWeights, ...weights };
  const totalWeight = Object.keys(defaultWeights).reduce((total, factor) => {
    const weight = effectiveWeights[factor];
    if (!Number.isFinite(weight) || weight < 0) throw new RangeError(`Invalid priority weight: ${factor}`);
    return total + weight;
  }, 0);
  if (!Number.isFinite(totalWeight) || !totalWeight) throw new RangeError('Priority weights must have a positive total.');
  if (!Number.isFinite(Date.parse(asOf))) throw new RangeError('Invalid priority calculation date.');

  const flags = new Set([caseRecord.category, ...(caseRecord.flags ?? [])].filter(Boolean));
  const ageDays = age(caseRecord, asOf);
  const availableEvidence = [
    caseRecord.approval_id ?? caseRecord.approvalId ?? caseRecord.approval,
    caseRecord.transaction_ids?.length ?? caseRecord.transactionIds?.length ?? caseRecord.transactions?.length,
    caseRecord.confirmation_ids?.length ?? caseRecord.confirmationIds?.length ?? caseRecord.confirmations?.length,
    caseRecord.complaint_ids?.length ?? caseRecord.complaintIds?.length ?? caseRecord.complaints?.length,
  ].filter(Boolean).length;
  const normalized = {
    financialExposure: Math.min(1, exposure(caseRecord) / 7_500_000),
    caseAge: Math.min(1, ageDays / 90),
    operationalUrgency: Math.max(0, ...Array.from(flags, flag => urgencyByCategory[flag] ?? 0.3)),
    evidenceAvailability: availableEvidence / 4,
    linkedDiscrepancies: Math.min(1, Math.max(0, flags.size - 1) / 3),
  };
  const factors = Object.fromEntries(Object.entries(normalized).map(([name, value]) => {
    const weight = effectiveWeights[name] / totalWeight;
    return [name, { normalized: value, weight, points: Number((value * weight * 100).toFixed(2)) }];
  }));
  const score = Math.round(Object.values(factors).reduce((sum, factor) => sum + factor.points, 0));
  const priority = score >= 70 ? 'Critical' : score >= 45 ? 'High' : score >= 25 ? 'Medium' : 'Low';
  return { score, priority, factors, ageDays };
}

function queueSummary(name, ordered, rows, slots, duration, budget) {
  const selection = ordered.slice(0, slots);
  const selected = selection.map(item => item.id);
  const selectedIds = new Set(selected);
  const durationMinutes = selection.length * duration;
  const exposureMinor = selection.reduce((sum, item) => sum + item.exposure, 0);
  if (!Number.isSafeInteger(exposureMinor)) throw new RangeError('Selected exposure exceeds the supported minor-unit range.');
  return {
    name,
    selected,
    unselected: rows.filter(item => !selectedIds.has(item.id)).map(item => item.id),
    caseCount: selection.length,
    timeMinutes: durationMinutes,
    exposureMinor,
    averageWaitDays: selection.length ? Number((selection.reduce((sum, item) => sum + item.age, 0) / selection.length).toFixed(1)) : null,
    utilization: budget ? durationMinutes / budget : 0,
  };
}

export function optimize(cases, {
  hours = 8, investigators = 1, durationMinutes = 30, asOf = new Date().toISOString(), agingShare = 0.2,
} = {}) {
  if (!Number.isFinite(hours) || hours < 0 || hours > 168 || !Number.isInteger(investigators) || investigators < 1 || investigators > 100 ||
      !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440 ||
      !Number.isFinite(agingShare) || agingShare < 0 || agingShare > 1 || !Number.isFinite(Date.parse(asOf))) {
    throw new RangeError('Enter 0–168 hours per investigator, 1–100 investigators, and 1–1,440 minutes per case.');
  }
  const minutesPerInvestigator = Math.floor(hours * 60);
  const budgetMinutes = minutesPerInvestigator * investigators;
  const slots = Math.floor(minutesPerInvestigator / durationMinutes) * investigators;
  const rows = cases.filter(record => !closedStatuses.has(String(record.status ?? '').replaceAll('_', ' ').toLowerCase())).map(record => {
    const computed = prioritize(record, { asOf });
    return { id: record.id, exposure: exposure(record), age: computed.ageDays, score: computed.score };
  });
  const fifo = rows.slice().sort((left, right) => right.age - left.age || left.id.localeCompare(right.id));
  const byExposure = rows.slice().sort((left, right) => right.exposure - left.exposure || right.age - left.age || left.id.localeCompare(right.id));
  const byPriority = rows.slice().sort((left, right) => right.score - left.score || right.age - left.age || left.id.localeCompare(right.id));
  const reserveSlots = Math.min(slots, agingShare ? Math.ceil(slots * agingShare) : 0);
  const oldest = fifo.filter(row => row.age >= 30).slice(0, reserveSlots);
  const oldestIds = new Set(oldest.map(item => item.id));
  const highestExposure = byExposure[0]?.exposure || 1;
  const utility = row => 0.65 * row.score / 100 + 0.35 * row.exposure / highestExposure;
  const remaining = rows.filter(item => !oldestIds.has(item.id));
  remaining.sort((left, right) => utility(right) - utility(left) || right.age - left.age || left.id.localeCompare(right.id));
  const strategies = [
    queueSummary('Optimised queue', [...oldest, ...remaining], rows, slots, durationMinutes, budgetMinutes),
    queueSummary('First in, first out', fifo, rows, slots, durationMinutes, budgetMinutes),
    queueSummary('Highest exposure first', byExposure, rows, slots, durationMinutes, budgetMinutes),
    queueSummary('Highest priority first', byPriority, rows, slots, durationMinutes, budgetMinutes),
  ];
  return {
    budgetMinutes,
    reservedMinutes: oldest.length * durationMinutes,
    selected: strategies[0].selected,
    unselected: strategies[0].unselected,
    strategies,
    tradeoffs: [
      'Reserve capacity for cases open at least 30 days, then maximise combined urgency and exposure at the entered case duration.',
      'Unused minutes can arise when an individual investigator has less than one case duration remaining.',
      'Coverage measures unverified exposure under review. Recoveries require separate confirmation.',
    ],
  };
}
