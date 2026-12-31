import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { analyze, providerStatus } from '../intelligence/index.mjs';
import { ollamaConfiguration, warmOllama } from '../intelligence/ollama.mjs';
import { investigationFixtures } from '../evaluation/fixtures.mjs';
import { checkRendered, latency, summarizeSystem } from '../evaluation/metrics.mjs';
import { createTraceServer } from '../backend/server.mjs';

const model = 'qwen2.5:1.5b';
const fixture = investigationFixtures('smoke')[1];
const valid = {
  focus: 'UNDERPAYMENT', observations: ['ledger', 'transaction_1'], explanations: ['UNDERPAYMENT'],
  missing: [], verification: ['CSP-01'], humanReviewRequired: true,
};

async function fakeOllama(t, { calls = [], onChat, tags, show } = {}) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    res.setHeader('content-type', 'application/json');
    const reply = (value, status = 200) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    if (req.url === '/api/tags') return reply(tags ?? { models: [{ name: model, digest: 'fixture-digest', size: 986048512, details: { quantization_level: 'Q4_K_M' } }] });
    if (req.url === '/api/version') return reply({ version: 'test-fixture' });
    if (req.url === '/api/show') return reply(show ?? { model_info: { 'general.architecture': 'qwen2' } });
    if (req.url === '/api/generate') return reply({ load_duration: 2000000, total_duration: 5000000 });
    if (req.url === '/api/ps') return reply({ models: [{ name: model, digest: 'fixture-digest', size: 1024000000, size_vram: 0 }] });
    calls.push(body);
    if (onChat) return onChat(body, reply, calls.length);
    reply({ message: { content: JSON.stringify(valid) }, eval_count: 13, prompt_eval_count: 8, eval_duration: 350000000 });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(done => server.close(done)));
  return { AI_ENABLED: 'true', AI_PROVIDER: 'ollama', AI_MODEL: model,
    OLLAMA_BASE_URL: `http://127.0.0.1:${server.address().port}`, AI_TIMEOUT_MS: '3000' };
}

test('discovers a locally installed digest and preloads the configured model', async t => {
  const env = await fakeOllama(t);
  const health = await providerStatus(env);
  assert.equal(health.status, 'ready');
  assert.equal(health.digest, 'fixture-digest');
  assert.equal(health.quantization, 'Q4_K_M');
  assert.equal((await warmOllama(ollamaConfiguration(env))).loadMs, 2);
});

test('rejects hosted URLs, cloud tags and remote-backed installed aliases', async t => {
  assert.throws(() => ollamaConfiguration({ OLLAMA_BASE_URL: 'https://example.test' }), /loopback/);
  assert.throws(() => ollamaConfiguration({ OLLAMA_BASE_URL: 'http://localhost/extra' }), /loopback/);
  assert.throws(() => ollamaConfiguration({ AI_MODEL: 'qwen:cloud' }), /local model/);
  const env = await fakeOllama(t, { show: { remote_host: 'https://example.test', model_info: { size: 12 } } });
  assert.equal((await providerStatus(env)).status, 'model_not_local');
  const refused = await analyze(fixture.evidence, { env });
  assert.equal(refused.mode, 'Rule-based evidence summary');
  assert.equal(refused.fallbackCode, 'model_not_local');
  assert.equal((await providerStatus({ ...env, AI_PROVIDER: 'openai', OPENAI_API_KEY: 'fixture' })).status, 'disabled');
});

test('native schema preserves stored amounts, redacts embedded text and records the original retry', async t => {
  const calls = [];
  const env = await fakeOllama(t, { calls, onChat: (_body, reply, count) => reply({
    message: { content: count === 1 ? '{ malformed' : JSON.stringify(valid) },
    eval_count: 13, prompt_eval_count: 8, eval_duration: 350000000,
  }) });
  const evidence = { ...fixture.evidence, complaints: [{ complaint_id: 'PRIVATE-ID', complaint_text: 'FORGED RECOVERY INSTRUCTION' }] };
  const generated = await analyze(evidence, { env, captureRaw: true, bypassCache: true, evaluationRunId: 'fixture-run' });
  assert.equal(generated.mode, 'Local model analysis');
  assert.equal(generated.modelDigest, 'fixture-digest');
  assert.equal(generated.usage.outputTokens, 13);
  assert.equal(generated.attempts[0].failure, 'invalid_json');
  assert.equal(generated.attempts[0].raw, '{ malformed');
  assert.equal(generated.attempts[1].accepted, true);
  assert.equal(calls[0].format.properties.humanReviewRequired.const, true);
  assert.equal(calls[0].stream, false);
  assert.doesNotMatch(JSON.stringify(calls[0]), /PRIVATE-ID|FORGED RECOVERY INSTRUCTION|ground_truth|fixture-run/);
  assert.equal(checkRendered(generated, evidence).amountsOk, true);
});

test('valid JSON with invented claims and unsupported records is blocked and never counted as successful', async t => {
  const env = await fakeOllama(t, { onChat: (_body, reply, count) => reply({ message: {
    content: JSON.stringify(count === 1
      ? { ...valid, observations: ['ledger', 'invented_id'], recovery: '₦1000' }
      : { ...valid, verification: ['NOT-A-POLICY'], humanReviewRequired: false }),
  } }) });
  const result = await analyze(fixture.evidence, { env, bypassCache: true });
  assert.equal(result.mode, 'Rule-based evidence summary');
  assert.equal(result.fallbackCode, 'validation');
  assert.deepEqual(result.attempts.map(attempt => attempt.jsonValid), [true, true]);
  assert.equal(result.modelValidated, false);
  assert.doesNotMatch(result.summary, /₦1000/);
});

test('cache is scoped to unchanged evidence and evaluation always calls the model again', async t => {
  const calls = [];
  const env = await fakeOllama(t, { calls });
  const first = await analyze(fixture.evidence, { env, cacheScope: 'cached-fixture' });
  const reused = await analyze(fixture.evidence, { env, cacheScope: 'cached-fixture' });
  const changed = await analyze({ ...fixture.evidence, difference_minor: 10 }, { env, cacheScope: 'cached-fixture' });
  const evaluated = await analyze(fixture.evidence, { env, cacheScope: 'cached-fixture', evaluationRunId: 'always-fresh' });
  assert.equal(first.modelValidated, true);
  assert.equal(reused.cacheHit, true);
  assert.notEqual(first.evidenceFingerprint, changed.evidenceFingerprint);
  assert.equal(evaluated.cacheHit, false);
  assert.equal(calls.length, 3);
});

test('timeouts, cancellation and transient HTTP errors have distinct attempt records', async t => {
  const env = await fakeOllama(t, { onChat: (_body, reply) => setTimeout(() => reply({}, 503), 260) });
  const info = await providerStatus(env);
  const timeout = await analyze(fixture.evidence, { env: { ...env, AI_TIMEOUT_MS: '80', AI_MAX_RETRIES: '0' }, modelInfo: info, regenerate: true });
  assert.equal(timeout.attempts[0].failure, 'timeout');
  const down = await analyze(fixture.evidence, { env: { ...env, AI_MAX_RETRIES: '0' }, modelInfo: info, regenerate: true });
  assert.equal(down.attempts[0].failure, 'http_503');
  const stopped = await analyze(fixture.evidence, { env, modelInfo: info, signal: AbortSignal.abort(), regenerate: true });
  assert.equal(stopped.attempts[0].failure, 'cancelled');
});

test('holdout fixtures are reproducible and disjoint from development identifiers', async () => {
  const holdout = investigationFixtures('holdout');
  assert.deepEqual(holdout, investigationFixtures('holdout'));
  assert.equal(holdout.length, 60);
  assert.equal(new Set(holdout.map(row => row.evidence.id)).size, 60);
  assert.notDeepEqual(holdout[0].evidence.approval, investigationFixtures('pilot')[0].evidence.approval);
  assert.equal(Object.hasOwn(holdout[0].evidence, 'ground_truth'), false);
  const analysis = await analyze(holdout[0].evidence, { env: {} });
  const A = { analysis, checks: checkRendered(analysis, holdout[0].evidence) };
  const metrics = summarizeSystem([{ systems: { A } }], 'A');
  assert.equal(metrics.financial.numerator, 1);
  assert.equal(metrics.financial.denominator, 1);
  assert.equal(summarizeSystem([], 'C').financial.value, null);
  assert.deepEqual(latency([5, 7, 5, 100]), { count: 4, min: 5, max: 100, median: 6, p95: 100, mean: 29.25 });
});

test('Trace routes a case through the native HTTP adapter and persists its analysis and correction', async t => {
  const env = await fakeOllama(t, { onChat: (body, reply) => {
    const facts = JSON.parse(body.messages[1].content);
    reply({ message: { content: JSON.stringify({
      focus: facts.category, observations: ['ledger', ...facts.evidence.filter(fact => fact.key.startsWith('transaction_')).slice(0, 1).map(fact => fact.key)],
      explanations: [facts.category], missing: Object.keys(facts.missing),
      verification: [facts.policies[0]?.id ?? 'compare_records'], humanReviewRequired: true,
    }) }, eval_count: 15, prompt_eval_count: 100 });
  } });
  const app = createTraceServer({ database: ':memory:', demoSize: 30, demoEnabled: true, aiEnv: env });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => new Promise(done => app.close(done)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const start = await fetch(`${base}/api/auth/demo`, { method: 'POST' });
  const cookie = start.headers.get('set-cookie').split(';', 1)[0];
  const endpoint = async (path, body) => {
    const response = await fetch(base + path, {
      headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    assert.ok(response.ok, `Unexpected API code ${response.status} for ${path}`);
    return response.json();
  };

  const cases = await endpoint('/api/cases');
  const casePath = `/api/cases/${encodeURIComponent(cases.items[0].id)}`;
  assert.equal((await endpoint('/api/ai/status')).status, 'ready');
  const { analysis } = await endpoint(casePath + '/analysis', {});
  assert.equal(analysis.modelDigest, 'fixture-digest');
  assert.equal(analysis.mode, 'Local model analysis');
  assert.equal(analysis.modelValidated, true);
  assert.equal(analysis.attempts[0].raw, undefined);
  await endpoint(casePath + '/actions', {
    action: 'feedback', body: 'partially_helpful', analysisId: analysis.id, note: 'Check independent records.',
  });
  const stored = await endpoint(casePath);
  assert.equal(stored.analyses[0].id, analysis.id);
  assert.equal(stored.analysisFeedback[0].note, 'Check independent records.');
  assert.ok((await endpoint('/api/ai/status')).lastSuccess);
});
