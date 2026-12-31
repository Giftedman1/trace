const rounded = value => Math.round(value * 100) / 100;
const ratio = (numerator, denominator, definition) => ({
  numerator, denominator, value: denominator ? numerator / denominator : null, definition,
});
const moneyPattern = /(−?)₦([\d,]+)\.(\d{2})/g;

export function checkRendered(result, evidence) {
  const references = new Set([evidence.id, evidence.approval?.approval_id, ...evidence.transaction_ids,
    ...evidence.confirmation_ids, ...evidence.complaint_ids].filter(Boolean));
  const amounts = [...result.summary.matchAll(moneyPattern)].map(([, sign, whole, minor]) =>
    (sign ? -1n : 1n) * (BigInt(whole.replaceAll(',', '')) * 100n + BigInt(minor)));
  const expectedAmounts = [evidence.approved_minor, evidence.confirmed_minor, evidence.difference_minor].map(BigInt);
  const missing = [
    !evidence.approval && 'An approval record is absent from the linked evidence.',
    !evidence.transactions.length && 'A provider transaction record is absent from the linked evidence.',
    !evidence.confirmations.length && 'A provider confirmation is absent from the linked evidence.',
  ].filter(Boolean);
  return {
    amountsOk: expectedAmounts.length === amounts.length && expectedAmounts.every((amount, index) => amounts[index] === amount),
    citationsOk: result.observations.length > 0 && result.observations.every(observation =>
      observation.evidenceRefs.length > 0 && observation.evidenceRefs.every(id => references.has(id))),
    missingExpected: missing.length,
    missingFound: missing.filter(gap => result.missingInformation.includes(gap)).length,
    humanReview: result.humanReviewRequired === true,
  };
}

export function latency(values) {
  const ranked = values.filter(Number.isFinite).sort((a, b) => a - b);
  const count = ranked.length;
  if (!count) return { count: 0, mean: null, median: null, p95: null, min: null, max: null };
  return { count, mean: rounded(ranked.reduce((a, b) => a + b, 0) / count),
    median: (ranked[Math.floor((count - 1) / 2)] + ranked[Math.floor(count / 2)]) / 2,
    p95: ranked[Math.ceil(.95 * count) - 1], min: ranked[0], max: ranked.at(-1) };
}

export function summarizeSystem(rows, key) {
  const results = rows.flatMap(row => row.systems[key] ? [row.systems[key]] : []);
  const total = results.length;
  const selected = key === 'A' ? results : results.filter(item => item.analysis.modelValidated);
  const count = predicate => results.filter(({ analysis }) => predicate(analysis)).length;
  const attempts = results.flatMap(item => item.analysis.attempts);
  const raw = attempts.flatMap(attempt => attempt.rawChecks ? [attempt.rawChecks] : []);
  const accepted = selected.length;
  const missingSum = prop => selected.reduce((sum, result) => sum + result.checks[prop], 0);
  return {
    attempted: total, accepted, responseAttempts: attempts.filter(attempt => attempt.response).length,
    modelTextAttempts: attempts.filter(attempt => attempt.modelText).length,
    netAttempts: attempts.length,
    firstAccepted: ratio(count(analysis => analysis.attempts[0]?.accepted), total, 'Cases accepted on attempt one / cases attempted.'),
    firstJson: ratio(count(analysis => analysis.attempts[0]?.jsonValid), total, 'Cases with parsed JSON on attempt one / cases attempted, including timeouts.'),
    finalJson: ratio(count(analysis => analysis.attempts.at(-1)?.jsonValid), total, 'Cases with parsed JSON on the last attempt / cases attempted.'),
    validationFailure: ratio(count(analysis => analysis.attempts.some(attempt => attempt.failure === 'validation')), total, 'Cases with at least one failed grounding check / cases attempted.'),
    timeout: ratio(count(analysis => analysis.attempts.some(attempt => attempt.failure === 'timeout')), total, 'Cases with at least one timeout / cases attempted.'),
    retry: ratio(count(analysis => analysis.retryCount > 0), total, 'Cases retried at least once / cases attempted.'),
    fallback: ratio(count(analysis => analysis.fallback), total, 'Cases displayed as fallback / cases attempted.'),
    success: ratio(accepted, total, 'Outputs meeting the system acceptance criteria / cases attempted. Model fallbacks are excluded from acceptance.'),
    financial: ratio(selected.filter(item => item.checks.amountsOk).length, accepted, 'Accepted outputs matching all three integer ledger values / accepted outputs.'),
    citations: ratio(selected.filter(item => item.checks.citationsOk).length, accepted, 'Accepted outputs with supported citations / accepted outputs.'),
    missingEvidence: ratio(missingSum('missingFound'), missingSum('missingExpected'), 'Correctly listed absent record types / expected absent record types in accepted outputs.'),
    humanReview: ratio(selected.filter(item => item.checks.humanReview).length, accepted, 'Accepted outputs requiring review / accepted outputs.'),
    rawDiagnostics: {
      attemptedReferences: raw.reduce((sum, checks) => sum + checks.referencesChecked, 0),
      invalidReferences: raw.reduce((sum, checks) => sum + checks.invalidReferences, 0),
      invalidRecommendations: raw.reduce((sum, checks) => sum + checks.invalidRecommendations, 0),
      ...Object.fromEntries(['unsupportedMoneyMarker', 'statusMarker', 'dateMarker', 'recoveryMarker', 'fraudMarker'].map(key => [
        key, ratio(raw.filter(checks => checks[key]).length, raw.length, 'Parsed attempts containing a marker in unsolicited fields / all parsed attempts. Markers flag review and do not independently establish claims.'),
      ])),
    },
    latencyMs: latency(selected.map(item => item.analysis.latencyMs)),
    loadMs: latency(attempts.map(item => item.timings?.loadMs)),
    inputTokens: latency(attempts.map(item => item.usage?.prompt_tokens)),
    outputTokens: latency(attempts.map(item => item.usage?.completion_tokens)),
    tokensPerSecond: latency(attempts.map(item => item.timings?.generationMs > 0 ? item.usage?.completion_tokens * 1000 / item.timings.generationMs : null)),
  };
}
