import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { reconcile } from '../shared/reconcile.mjs';
import { generateDataset } from '../shared/synthetic.mjs';
import { analyze, optimize } from '../intelligence/index.mjs';

const seed = 41087;
const asOf = '2026-07-01';
const fraction = (numerator, denominator) => denominator ? numerator / denominator : null;
const elapsed = start => Number((performance.now() - start).toFixed(2));

function measures(tp, fp, tn, fn) {
  return {
    precision: fraction(tp, tp + fp), recall: fraction(tp, tp + fn), f1: fraction(2 * tp, 2 * tp + fp + fn),
    falsePositiveRate: fraction(fp, fp + tn), falseNegativeRate: fraction(fn, tp + fn),
    confusionMatrix: { truePositive: tp, falsePositive: fp, trueNegative: tn, falseNegative: fn },
  };
}

function exactPrimaryPredictions(result) {
  const predictions = new Map();
  for (const row of result.results) {
    if (row.approval_id) predictions.set(`approval:${row.approval_id}`, row.category);
    else for (const transactionId of row.transaction_ids) predictions.set(`transaction:${transactionId}`, row.category);
  }
  return predictions;
}

function detection(result, truth, source) {
  const predicted = exactPrimaryPredictions(result);
  const expected = new Map(source.transactions.map(transaction => [`transaction:${transaction.transaction_id}`, 'MATCHED']));
  for (const row of truth) expected.set(`${row.entity_type}:${row.entity_id}`, row.category);
  const matrix = {};
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const [id, category] of expected) {
    const prediction = predicted.get(id) ?? 'MATCHED';
    const row = matrix[category] ??= {};
    row[prediction] = (row[prediction] ?? 0) + 1;
    if (category === 'MATCHED' && prediction === 'MATCHED') tn += 1;
    else if (category === 'MATCHED') fp += 1;
    else if (prediction === 'MATCHED') fn += 1;
    else tp += 1;
  }

  const classes = new Set([...Object.keys(matrix), ...Object.values(matrix).flatMap(Object.keys)]);
  const byCategory = Object.fromEntries(Array.from(classes).sort().map(category => {
    const truePositive = matrix[category]?.[category] ?? 0;
    const falsePositive = Object.entries(matrix).reduce((sum, [expectedCategory, row]) => sum + (expectedCategory === category ? 0 : row[category] ?? 0), 0);
    const support = Object.values(matrix[category] ?? {}).reduce((sum, count) => sum + count, 0);
    const falseNegative = support - truePositive;
    const trueNegative = expected.size - truePositive - falsePositive - falseNegative;
    return [category, { support, ...measures(truePositive, falsePositive, trueNegative, falseNegative) }];
  }));
  return { sampleSize: expected.size, ...measures(tp, fp, tn, fn), categoryConfusionMatrix: matrix, byCategory };
}

function candidates(result, truth) {
  const expected = truth.filter(row => row.entity_type === 'transaction' && row.related_approval_id);
  const byTransaction = new Map(result.unmatchedCandidates.map(row => [row.transaction_id, row.candidates]));
  const allocations = new Map(result.results.filter(row => row.approval_id)
    .flatMap(row => row.transaction_ids.map(id => [id, row.approval_id])));
  const ranks = expected.map(item => (byTransaction.get(item.entity_id) ?? [])
    .findIndex(candidate => candidate.approval_id === item.related_approval_id));
  const reviewCandidates = expected.filter(item => (byTransaction.get(item.entity_id)?.length ?? 0) > 1).length;
  const automated = expected.filter(item => allocations.has(item.entity_id));
  const incorrect = automated.filter(item => allocations.get(item.entity_id) !== item.related_approval_id);
  return {
    sampleSize: expected.length,
    candidateRecall: fraction(ranks.filter(rank => rank >= 0).length, expected.length),
    top1Accuracy: fraction(ranks.filter(rank => rank === 0).length, expected.length),
    top3Accuracy: fraction(ranks.filter(rank => rank >= 0 && rank < 3).length, expected.length),
    ambiguousMatchRate: fraction(reviewCandidates, expected.length),
    automaticallyMatched: automated.length,
    incorrectAutomaticMatchingRate: fraction(incorrect.length, automated.length),
  };
}

function index(rows, key) {
  return new Map(rows.map(row => [row[key], row]));
}

function claimedMinor(text) {
  return Array.from(text.matchAll(/(−?)₦([\d,]+)\.(\d{2})/g), ([, sign, units, kobo]) => {
    const magnitude = BigInt(units.replaceAll(',', '')) * 100n + BigInt(kobo);
    return sign ? -magnitude : magnitude;
  });
}

async function offlineSummaryChecks(result, source) {
  const approvals = index(source.approvals, 'approval_id');
  const transactions = index(source.transactions, 'transaction_id');
  const confirmations = index(source.confirmations, 'confirmation_id');
  const complaints = index(source.complaints, 'complaint_id');
  const sample = result.cases.filter((_, index) => index % 4 === 0).slice(0, 60);
  let numeric = 0;
  let citations = 0;
  let missing = 0;
  const latency = [];
  for (const row of sample) {
    const caseDetail = {
      ...row, synthetic: true, approval: approvals.get(row.approval_id),
      transactions: row.transaction_ids.map(id => transactions.get(id)).filter(Boolean),
      confirmations: row.confirmation_ids.map(id => confirmations.get(id)).filter(Boolean),
      complaints: row.complaint_ids.map(id => complaints.get(id)).filter(Boolean),
    };
    const start = performance.now();
    const analysis = await analyze(caseDetail, { env: {}, regenerate: true });
    latency.push(elapsed(start));
    const amounts = claimedMinor(analysis.summary);
    if (amounts.length === 3 && amounts[0] === BigInt(row.approved_minor) &&
        amounts[1] === BigInt(row.confirmed_minor) && amounts[2] === BigInt(row.difference_minor)) numeric += 1;
    const references = new Set([row.id, row.approval_id, ...row.transaction_ids, ...row.confirmation_ids, ...row.complaint_ids]);
    if (analysis.observations.every(item => item.evidenceRefs.length && item.evidenceRefs.every(id => references.has(id)))) citations += 1;
    const expectedEvidenceGaps = [!caseDetail.approval, !caseDetail.transactions.length, !caseDetail.confirmations.length].filter(Boolean).length;
    if (analysis.missingInformation.length === expectedEvidenceGaps) missing += 1;
  }
  latency.sort((left, right) => left - right);
  return {
    mode: 'Rule-based evidence summary', sampleSize: sample.length,
    numericalConsistency: fraction(numeric, sample.length), referenceValidity: fraction(citations, sample.length),
    missingEvidenceIdentification: fraction(missing, sample.length), unsupportedFactualClaims: null,
    latencyMs: { median: latency[Math.floor(latency.length / 2)] ?? null, p95: latency[Math.floor((latency.length - 1) * 0.95)] ?? null },
    costs: null,
    note: 'Automated numeric, reference membership and gap completeness checks. Unsupported prose and usefulness require human assessment.',
  };
}

export async function evaluate() {
  const { ground_truth: truth, historical_investigations: _history, ...source } = generateDataset({ size: 725, seed, anomalyRate: 0.11 });
  let start = performance.now();
  const exact = reconcile({ ...source, asOf, approximate: false });
  const exactTime = elapsed(start);
  start = performance.now();
  const approximate = reconcile({ ...source, asOf, approximate: true });
  const approximateTime = elapsed(start);
  const queue = optimize(approximate.cases, { hours: 8, investigators: 2, durationMinutes: 30, asOf });
  return {
    generatedAt: new Date().toISOString(), synthetic: true,
    inputs: { seed, beneficiaries: source.beneficiaries.length, cycles: 6, approvals: source.approvals.length, transactions: source.transactions.length, anomalyRate: 0.11, asOf },
    experiments: {
      A: { name: 'Exact reconciliation', processingMs: exactTime, detection: detection(exact, truth, source), candidates: candidates(exact, truth) },
      B: { name: 'Approximate match suggestions', processingMs: approximateTime, detection: detection(approximate, truth, source), candidates: candidates(approximate, truth) },
      C: { name: 'Evidence-grounded investigation summaries', liveStatus: 'Live AI evaluation has not been run.', offlineChecks: await offlineSummaryChecks(approximate, source) },
      D: { name: 'Investigation queue capacity comparison', hoursPerInvestigator: 8, investigators: 2, durationMinutes: 30,
        budgetMinutes: queue.budgetMinutes, reservedMinutes: queue.reservedMinutes,
        strategies: queue.strategies.map(({ selected: _selected, unselected: _unselected, ...strategy }) => strategy) },
    },
    methodology: [
      'The fixed evaluation seed differs from the sample workspace seed. Ground truth is passed only to metric computation.',
      'Binary detection counts any non-matched primary label as detected. The per-category confusion matrix measures exact label agreement.',
      'Approval-level outcomes and transaction-level unallocated outcomes are separate labeled units. Other transaction units default to MATCHED.',
      'Candidate metrics cover synthetic transactions with a known intended approval that requires review. An ambiguous candidate list contains multiple suggestions.',
      'Approximate candidates require human approval. An undefined rate or unavailable measure appears as null.',
      'Synthetic results depend on prescribed scenarios and do not establish real programme accuracy or recoverable amounts.',
    ],
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  const report = await evaluate();
  const destination = new URL('../data/evaluation/latest.json', import.meta.url);
  await mkdir(new URL('.', destination), { recursive: true });
  await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Evaluation written to ${fileURLToPath(destination)}`);
  for (const key of ['A', 'B']) {
    const experiment = report.experiments[key];
    console.log(`${key} ${experiment.name}: detection F1 ${experiment.detection.f1?.toFixed(4)}, candidate recall ${experiment.candidates.candidateRecall?.toFixed(4)}`);
  }
  console.log(report.experiments.C.liveStatus);
}
