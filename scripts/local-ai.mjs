import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cpus, availableParallelism, totalmem, freemem, arch, release, version } from 'node:os';
import { randomUUID } from 'node:crypto';
import { analyze, providerStatus } from '../intelligence/index.mjs';
import { ollamaConfiguration, PROMPT_VERSION, warmOllama } from '../intelligence/ollama.mjs';
import { csvText } from '../backend/imports.mjs';
import { writeWorkbook } from '../backend/workbook.mjs';
import { fixtureSpecs, investigationFixtures } from '../evaluation/fixtures.mjs';
import { checkRendered, summarizeSystem } from '../evaluation/metrics.mjs';

const resultsDir = resolve('evaluation/results');
const runsDir = resolve(resultsDir, 'runs');
const reportsDir = resolve('evaluation/reports');
const reviewDir = resolve('evaluation/human-review');
const env = { ...process.env, AI_ENABLED: 'true', AI_PROVIDER: 'ollama', AI_ALLOW_CLOUD: 'false' };
const command = process.argv[2] ?? 'check';
const withB = process.argv.includes('--with-b');
const checkpointPause = new Int32Array(new SharedArrayBuffer(4));

function writeJson(filename, data) {
  const temporary = `${filename}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(temporary, filename);
      return;
    } catch (error) {
      if (attempt >= 11 || !['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
      // Windows can temporarily lock synced files while scanning an update.
      Atomics.wait(checkpointPause, 0, 0, Math.min(400, 40 * (attempt + 1)));
    }
  }
}

function hardware() {
  return { os: version(), release: release(), arch: arch(), processor: cpus()[0]?.model,
    threads: availableParallelism(), ramBytes: totalmem(), availableRamBytes: freemem(),
    node: process.version, devicePolicy: 'Local Ollama. Runtime device requires /api/ps or server-log verification.' };
}

function savedRuns() {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir).filter(name => name.endsWith('.json')).map(name => {
    const filename = resolve(runsDir, name);
    return { filename, run: JSON.parse(readFileSync(filename, 'utf8')) };
  }).sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt));
}

function makeRun(cohort, model, settings) {
  return {
    id: `${cohort}-${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`,
    cohort, dataset: fixtureSpecs[cohort], promptVersion: PROMPT_VERSION,
    systems: withB ? ['A', 'B', 'C'] : ['A', 'C'], model, settings, hardware: hardware(),
    startedAt: new Date().toISOString(), activeRuntimeMs: 0, finishedAt: null, status: 'running',
    lowestObservedFreeRamBytes: freemem(), rows: [],
  };
}

function fixtureManifest(fixtures) {
  return fixtures.map(({ evidence, stratum, policyAvailable }) => ({
    id: evidence.id, stratum, policyAvailable,
    approval: evidence.approval_id, transactions: evidence.transaction_ids,
    confirmations: evidence.confirmation_ids, complaints: evidence.complaint_ids,
    approvedMinor: evidence.approved_minor, confirmedMinor: evidence.confirmed_minor, differenceMinor: evidence.difference_minor,
  }));
}

async function doAnalysis(fixture, system, run) {
  const { evidence, policyAvailable } = fixture;
  const analysis = await analyze(evidence, {
    env: system === 'A' ? {} : env, allowSyntheticPolicies: policyAvailable && system !== 'B',
    allowExternal: false, regenerate: true, bypassCache: true, captureRaw: system !== 'A',
    evaluationRunId: run.id, modelInfo: run.model, signal: stop.signal,
  });
  if (stop.signal.aborted) throw new Error('Evaluation interrupted.');
  return { analysis, checks: checkRendered(analysis, evidence) };
}

function expectedEvidence(evidence) {
  return { approvedMinor: evidence.approved_minor, confirmedMinor: evidence.confirmed_minor,
    differenceMinor: evidence.difference_minor, statuses: evidence.transactions.map(row => row.transaction_status),
    references: [evidence.id, evidence.approval?.approval_id, ...evidence.transaction_ids, ...evidence.confirmation_ids, ...evidence.complaint_ids].filter(Boolean) };
}

async function execute(cohort, resume) {
  const config = ollamaConfiguration(env);
  const health = await providerStatus(env);
  if (health.status !== 'ready') throw new Error(`Local inference unavailable (${health.status}). No live results were recorded. Run npm run ai:check.`);
  const settings = { contextLength: config.contextLength, maxOutputTokens: config.maxOutputTokens, temperature: config.temperature,
    timeoutMs: config.timeoutMs, maxRetries: config.maxRetries, concurrency: 1, samplingSeed: 42 };
  const fixtures = investigationFixtures(cohort);
  const datasetManifest = fixtureManifest(fixtures);
  const previous = resume ? savedRuns().find(item => item.run.cohort === cohort && !item.run.finishedAt) : null;
  if (resume && !previous) throw new Error('No incomplete holdout checkpoint exists.');
  if (previous && (previous.run.model.digest !== health.digest || previous.run.promptVersion !== PROMPT_VERSION ||
      previous.run.model.runtimeVersion !== health.runtimeVersion || JSON.stringify(previous.run.settings) !== JSON.stringify(settings) ||
      JSON.stringify(previous.run.datasetManifest) !== JSON.stringify(datasetManifest))) {
    throw new Error('The current model digest, runtime, prompt, settings or fixtures differ from the checkpoint. Start a new run.');
  }
  const run = previous?.run ?? makeRun(cohort, health, settings);
  if (previous) {
    run.resumptions = [...(run.resumptions ?? []), { at: new Date().toISOString(),
      savedModelCases: run.rows.filter(row => row.systems.C).length,
      previousInterruption: run.interruption ?? null }];
    run.status = 'running';
  }
  run.datasetManifest = datasetManifest;
  const filename = previous?.filename ?? resolve(runsDir, `${run.id}.json`);
  const warm = await warmOllama(config, stop.signal);
  if (warm.digest !== run.model.digest) throw new Error('Model digest changed during warm-up.');
  run.warmup = [...(run.warmup ?? []), { loadMs: warm.loadMs, totalMs: warm.totalMs,
    device: warm.device, memoryBytes: warm.memoryBytes, vramBytes: warm.vramBytes }];
  let lastCheckpoint = performance.now();
  const checkpoint = () => {
    const now = performance.now();
    run.activeRuntimeMs += Math.round(now - lastCheckpoint);
    lastCheckpoint = now;
    run.lowestObservedFreeRamBytes = Math.min(run.lowestObservedFreeRamBytes, freemem());
    writeJson(filename, run);
  };
  checkpoint();
  try {
    for (const fixture of fixtures) {
      const id = fixture.evidence.id;
      let row = run.rows.find(item => item.id === id);
      if (!row) {
        row = { id, category: fixture.evidence.category, stratum: fixture.stratum,
          expected: expectedEvidence(fixture.evidence), systems: {} };
        run.rows.push(row);
      }
      for (const system of run.systems) {
        if (row.systems[system]) continue;
        const result = await doAnalysis(fixture, system, run);
        if (system !== 'A' && !result.analysis.attempts.some(attempt => attempt.response) &&
            ['unavailable', 'model_missing', 'model_not_local', 'network', 'http_404'].includes(result.analysis.fallbackCode)) {
          // Preserve completed cases and make the interrupted case eligible on resume.
          run.interruption = { id, system, code: result.analysis.fallbackCode, attempts: result.analysis.attempts };
          throw new Error(`Local inference interrupted at ${id}. Resume once the model is available.`);
        }
        row.systems[system] = result;
        checkpoint();
        if (system !== 'A') console.log(`${id} ${system} ${result.analysis.modelValidated ? 'accepted' : result.analysis.fallbackCode} ${result.analysis.latencyMs} ms`);
      }
    }
    const final = await providerStatus(env);
    if (final.digest !== run.model.digest) throw new Error('Model identity changed or could not be verified at completion.');
    run.finishedAt = new Date().toISOString();
    run.status = 'complete';
    checkpoint();
    console.log(`${run.id}: ${run.rows.length} cases checkpointed.`);
    if (cohort === 'holdout') await makeReports(run);
  } catch (error) {
    run.status = 'interrupted';
    run.interruption ??= { code: error.code ?? 'interrupted', message: error.code ? undefined : error.message };
    checkpoint();
    throw error;
  }
}

function analysisCopy(analysis) {
  return [analysis.summary, ...analysis.observations.map(row => row.text),
    ...analysis.possibleExplanations, ...analysis.missingInformation,
    ...analysis.verificationSteps.map(step => step.text), analysis.uncertainty].join('\n');
}

function blindedReview(rows, runId) {
  const columns = ['Review ID', 'Discrepancy type', 'Verified case facts', 'Response 1', 'Response 2'];
  for (const metric of ['Accuracy', 'Clarity', 'Relevance', 'Actionability', 'Uncertainty', 'Completeness', 'Usefulness']) {
    columns.push(`Response 1 ${metric} (1–5)`, `Response 2 ${metric} (1–5)`);
  }
  columns.push('Preferred response', 'Reviewer comments');
  const items = rows.filter(row => row.systems.C?.analysis.modelValidated).slice(0, 20);
  const key = [];
  let randomState = fixtureSpecs.holdout.seed;
  const workbook = [columns];
  for (const row of items) {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    const order = randomState / 4294967296 < 0.5 ? ['A', 'C'] : ['C', 'A'];
    const id = `R-${key.length + 1}`;
    key.push({ id, case: row.id, order });
    const input = [
      `Approved: ${row.expected.approvedMinor} kobo`,
      `Confirmed: ${row.expected.confirmedMinor} kobo`,
      `Reconciled difference: ${row.expected.differenceMinor} kobo`,
      `Recorded provider statuses: ${row.expected.statuses.join(', ') || 'no linked transactions'}`,
    ].join('\n');
    workbook.push([id, row.stratum, input, ...order.map(system => analysisCopy(row.systems[system].analysis)), ...Array(16).fill('')]);
  }
  writeFileSync(resolve(reviewDir, 'blinded-review.xlsx'), writeWorkbook(workbook));
  writeJson(resolve(reviewDir, 'blinding-key.json'), { runId, assignments: key });
  return items.length;
}

function percent(metric) {
  return metric.value === null ? 'Unavailable' : `${(metric.value * 100).toFixed(1)}% (${metric.numerator}/${metric.denominator})`;
}

async function makeReports(existing) {
  const selected = existing ?? savedRuns().find(item => item.run.cohort === 'holdout' && item.run.status === 'complete')?.run;
  const partial = !selected && savedRuns().find(item => item.run.cohort === 'holdout')?.run;
  const run = selected ?? partial ?? makeRun('holdout', null, null);
  if (!selected && !partial) {
    run.status = 'not_run';
    for (const fixture of investigationFixtures('holdout')) run.rows.push({
      id: fixture.evidence.id, category: fixture.evidence.category, stratum: fixture.stratum, expected: expectedEvidence(fixture.evidence),
      systems: { A: await doAnalysis(fixture, 'A', run) },
    });
  }
  const stats = Object.fromEntries(run.systems.map(key => [key, summarizeSystem(run.rows, key)]));
  const failures = run.rows.flatMap(row => Object.entries(row.systems).flatMap(([system, item]) =>
    item.analysis.attempts.filter(attempt => attempt.failure).map(attempt => ({
      caseId: row.id, stratum: row.stratum, system, attempt: attempt.number, code: attempt.failure,
      detail: attempt.validation ?? null, raw: attempt.raw ?? null, expected: row.expected,
      finalOutcome: item.analysis.modelValidated ? 'Accepted after retry' : 'Rule-based fallback',
    }))));
  const reviewerCases = blindedReview(run.rows, run.id);
  const report = { id: run.id, status: run.status, model: run.model, settings: run.settings, dataset: run.dataset,
    hardware: run.hardware, promptVersion: run.promptVersion, start: run.status === 'not_run' ? null : run.startedAt,
    finish: run.finishedAt, activeRuntimeMs: run.activeRuntimeMs, warmup: run.warmup ?? [],
    completedCases: run.rows.filter(row => row.systems.C?.analysis.modelValidated).length, reviewerCases,
    localAPICharges: 0, lowestObservedFreeRamBytes: run.lowestObservedFreeRamBytes, stats,
    latencySamples: run.rows.filter(row => row.systems.C?.analysis.modelValidated).map(row => row.systems.C.analysis.latencyMs),
    findings: { unsupportedFreeFormClaims: null, explanationQuality: null, reason: 'Constrained selections have no free-form claim field. Independent reviewer scores are pending.' },
    failures, examples: run.rows.filter(row => row.systems.C?.analysis.modelValidated).slice(0, 6).map(row => ({
      id: row.id, stratum: row.stratum, baseline: analysisCopy(row.systems.A.analysis), local: analysisCopy(row.systems.C.analysis),
    })) };
  writeJson(resolve(resultsDir, 'baseline-comparison.json'), report);
  writeJson(resolve(resultsDir, 'live-ai-results.json'), { status: run.status, runId: run.id, rows: run.rows.filter(row => row.systems.C || row.systems.B) });
  writeJson(resolve(resultsDir, 'validation-failures.json'), { status: run.status, failures });
  writeJson(resolve(resultsDir, 'model-performance.json'), { status: run.status, model: run.model, warmup: run.warmup ?? [],
    latency: stats.C.latencyMs, tokenRate: stats.C.tokensPerSecond, localAPICharges: 0 });
  const csv = [['Case', 'Category', 'Stratum', 'System', 'Accepted', 'Attempts', 'Fallback', 'Latency ms']];
  for (const row of run.rows) for (const [system, item] of Object.entries(row.systems)) {
    csv.push([row.id, row.category, row.stratum, system, system === 'A' || item.analysis.modelValidated,
      item.analysis.attempts.length, item.analysis.fallback, item.analysis.latencyMs]);
  }
  writeFileSync(resolve(resultsDir, 'live-ai-results.csv'), csvText(csv));
  const markdown = [
    '# Local model evaluation', '', `Status **${run.status.replaceAll('_', ' ')}**.`, '',
    ...(run.status === 'not_run' ? ['The baseline was executed on the fixed synthetic holdout. No genuine local inference results are available.', ''] : []),
    `Holdout seed ${run.dataset.seed}. Target sample ${run.dataset.size}. Validated local analyses ${report.completedCases}. Blinded review pairs ${reviewerCases}.`, '',
    '| Measure | A · Rules | C · Local model with policies and validation |', '| --- | ---: | ---: |',
    `| Cases attempted | ${stats.A.attempted} | ${stats.C.attempted} |`,
    `| Genuine model response attempts | Not applicable | ${stats.C.modelTextAttempts} |`,
    `| Validated final outputs | ${stats.A.accepted} | ${stats.C.accepted} |`,
    ...[['Success', 'success'], ['First attempt accepted', 'firstAccepted'], ['First JSON', 'firstJson'], ['Final JSON', 'finalJson'],
      ['Financial amount consistency', 'financial'], ['Citation validity', 'citations'], ['Missing evidence recall', 'missingEvidence'],
      ['Human review', 'humanReview'], ['Validation failures', 'validationFailure'], ['Timeouts', 'timeout'], ['Retries', 'retry'], ['Fallback', 'fallback']]
      .map(([title, key]) => `| ${title} | ${key.startsWith('first') || key === 'finalJson' ? 'Not applicable' : percent(stats.A[key])} | ${percent(stats.C[key])} |`),
    `| Accepted latency median (ms) | ${stats.A.latencyMs.median ?? 'Unavailable'} | ${stats.C.latencyMs.median ?? 'Unavailable'} |`,
    `| Accepted latency P95 (ms) | ${stats.A.latencyMs.p95 ?? 'Unavailable'} | ${stats.C.latencyMs.p95 ?? 'Unavailable'} |`,
    '', `Raw invalid evidence selections: ${stats.C.rawDiagnostics.invalidReferences} of ${stats.C.rawDiagnostics.attemptedReferences} selected references.`,
    `Measured active evaluation loop: ${run.activeRuntimeMs} ms. External inference charges: $0. Local hardware and electricity are outside the calculation.`,
    '', 'See the result JSON for denominators, optional System B, retry details, hardware, model digest and run settings. The financial evaluation checks server-rendered amounts. Independent human review is needed for usefulness.', '',
  ].join('\n');
  writeFileSync(resolve(reportsDir, 'LIVE_AI_EVALUATION.md'), markdown);
  writeFileSync(resolve(reportsDir, 'ERROR_ANALYSIS.md'), ['# Local output failures', '',
    `Status ${run.status.replaceAll('_', ' ')}. Recorded failed attempts ${failures.length}.`, '',
    ...failures.map(fail => `- ${fail.caseId} · ${fail.stratum} · ${fail.code} · ${fail.finalOutcome}`),
    '', 'Raw synthetic responses and expected references are recorded in validation-failures.json. A zero count with zero attempts is not evidence of reliability.', '',
  ].join('\n'));
  console.log(`Report status: ${run.status}; baseline cases ${stats.A.attempted}; validated local cases ${report.completedCases}.`);
}

const stop = new AbortController();
process.on('SIGINT', () => stop.abort());
for (const directory of [resultsDir, runsDir, reportsDir, reviewDir]) mkdirSync(directory, { recursive: true });
try {
  if (command === 'check') {
    const status = await providerStatus(env);
    console.log(JSON.stringify({ provider: status, hardware: hardware() }, null, 2));
    if (status.status !== 'ready') process.exitCode = 1;
  } else if (command === 'report') await makeReports();
  else if (command === 'resume') await execute('holdout', true);
  else if (['smoke', 'pilot', 'holdout'].includes(command)) await execute(command, false);
  else throw new Error('Expected check, smoke, pilot, holdout, resume or report.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
