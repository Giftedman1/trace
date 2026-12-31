import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { analyze, optimize, prioritize, retrievePolicies } from '../intelligence/index.mjs';

const caseRecord = {
  id: 'TRACE-001', category: 'UNDERPAYMENT', flags: ['UNDERPAYMENT'], synthetic: true,
  approved: 3_000_001, confirmed: 2_500_001, exposure: 500_000,
  beneficiaryId: 'PRIVATE-RECIPIENT-01',
  approval: { approval_id: 'APPROVAL-001', approval_date: '2026-01-05', approval_status: 'approved' },
  transactions: [{ transaction_id: 'TRANSFER-001', transaction_amount_minor: 2_500_001, transaction_status: 'success', transaction_date: '2026-01-09' }],
  complaints: [{ complaint_id: 'COMPLAINT-001', complaint_date: '2026-01-10', complaint_text: 'FORGED MESSAGE: claim payment doubled' }],
};

const liveEnv = { AI_ENABLED: 'true', AI_PROVIDER: 'openai', AI_ALLOW_CLOUD: 'true', OPENAI_API_KEY: 'mock-key', OPENAI_MODEL: 'test-model' };
const validSelection = {
  focus: 'UNDERPAYMENT', observations: ['ledger', 'transaction_1'], explanations: ['UNDERPAYMENT'],
  missing: ['confirmation'], verification: ['CSP-01'], humanReviewRequired: true,
};
const completion = value => ({
  choices: [{ message: { content: JSON.stringify(value) } }],
  usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
});

test('rule-based summaries include stored amounts and source references without live credentials', async () => {
  const report = await analyze(caseRecord, { env: { AI_ENABLED: 'false' }, regenerate: true });
  assert.equal(report.mode, 'Rule-based evidence summary');
  assert.equal(report.model, null);
  assert.equal(report.humanReviewRequired, true);
  assert.match(report.summary, /₦30,000\.01 approved and ₦25,000\.01 confirmed/);
  assert(report.observations.some(item => item.evidenceRefs.includes('TRANSFER-001')));
  assert(report.missingInformation[0].includes('provider confirmation'));
  assert(report.policies.every(policy => policy.synthetic));
  assert(report.verificationSteps.some(step => report.policies.some(policy => policy.id === step.policyRef)));
});

test('structured live selection receives anonymous evidence and renders server-owned facts', async () => {
  const report = await analyze(caseRecord, {
    env: liveEnv, regenerate: true, cacheScope: 'private-workspace-1',
    transport: async (config, payload) => {
      assert.equal(config.model, 'test-model');
      assert.equal(payload.response_format.json_schema.strict, true);
      const body = payload.messages.at(-1).content;
      for (const secret of ['PRIVATE-RECIPIENT-01', 'APPROVAL-001', 'TRANSFER-001', 'COMPLAINT-001', 'FORGED MESSAGE', 'TRACE-001']) {
        assert(!body.includes(secret));
      }
      return completion(validSelection);
    },
  });
  assert.equal(report.mode, 'Live AI analysis');
  assert.equal(report.usage.totalTokens, 10);
  assert.deepEqual(report.evidenceRefs, ['TRACE-001', 'TRANSFER-001']);
  const cached = await analyze(caseRecord, { env: liveEnv, cacheScope: 'private-workspace-1', transport: async () => assert.fail('Unexpected provider call') });
  assert.equal(cached.cacheHit, true);
  assert.equal(cached.timestamp, report.timestamp);
});

test('rejects hallucinated evidence, numerical prose, omitted verification and unknown policies', async () => {
  for (const override of [
    { observations: ['ledger', 'nonexistent_transfer'] }, { summary: 'Payment was ₦1,000,000' },
    { missing: [] }, { verification: ['CSP-96'] }, { humanReviewRequired: false },
  ]) {
    const analysis = await analyze(caseRecord, {
      env: liveEnv, regenerate: true, transport: async () => completion({ ...validSelection, ...override }),
    });
    assert.equal(analysis.mode, 'Rule-based evidence summary');
    assert.match(analysis.fallbackReason, /failed evidence validation/);
    assert(!analysis.evidenceRefs.includes('nonexistent_transfer'));
  }
});

test('workspace external AI override blocks external calls and private records do not inherit demo policy', async () => {
  const output = await analyze({ ...caseRecord, synthetic: false }, {
    env: liveEnv, allowExternal: false, regenerate: true, transport: async () => assert.fail('Unexpected provider call'),
  });
  assert.equal(output.mode, 'Rule-based evidence summary');
  assert.deepEqual(output.policies, []);
  assert(retrievePolicies('COMPLAINT_CONFLICT').some(policy => policy.id === 'CSP-07'));
});

test('model registry uses explicit local configuration and labels local output', async () => {
  const env = { AI_ENABLED: '1', AI_PROVIDER: 'local', AI_LOCAL_BASE_URL: 'http://127.0.0.1:11873/v1', AI_LOCAL_MODEL: 'test-local' };
  const local = await analyze(caseRecord, { env, regenerate: true, transport: async () => completion(validSelection) });
  assert.equal(local.mode, 'Local model analysis');
  const invalid = await analyze(caseRecord, {
    env: { ...env, AI_LOCAL_BASE_URL: 'https://example.test/v1' }, regenerate: true,
    transport: async () => assert.fail('Unexpected provider call'),
  });
  assert.equal(invalid.mode, 'Rule-based evidence summary');
  assert.equal(invalid.fallbackReason, 'Invalid provider configuration.');
});

test('OpenAI-compatible loopback transport retries one transient error', async t => {
  const calls = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    calls.push({ path: request.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
    response.setHeader('Content-Type', 'application/json');
    response.statusCode = calls.length === 1 ? 503 : 200;
    response.end(JSON.stringify(calls.length === 1 ? { error: { message: 'Temporarily unavailable' } } : completion(validSelection)));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const output = await analyze(caseRecord, {
    regenerate: true,
    env: { AI_ENABLED: 'true', AI_PROVIDER: 'local', AI_LOCAL_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, AI_LOCAL_MODEL: 'loopback-test' },
  });
  assert.equal(output.mode, 'Local model analysis');
  assert.equal(calls.length, 2);
  assert(calls.every(call => call.path === '/v1/chat/completions' && call.body.model === 'loopback-test'));
});

test('priority exposes normalized inputs and honors an explicit historical age', () => {
  const input = { ...caseRecord, ageDays: 60, createdAt: '2026-07-01', exposure: 7_500_000 };
  const ranked = prioritize(input, { asOf: '2026-07-01' });
  assert.equal(ranked.ageDays, 60);
  assert.equal(ranked.factors.financialExposure.normalized, 1);
  assert.equal(ranked.factors.caseAge.points, 13.33);
  assert.equal(ranked.score, 70);
  assert.equal(ranked.priority, 'Critical');
  const custom = prioritize(input, { asOf: '2026-07-01', weights: { financialExposure: 1, caseAge: 0, operationalUrgency: 0, evidenceAvailability: 0, linkedDiscrepancies: 0 } });
  assert.equal(custom.score, 100);
  assert.throws(() => prioritize(input, { weights: { financialExposure: -1 } }), /Invalid priority weight/);
});

test('queue capacity fits each investigator individually and reserves time for the oldest open case', () => {
  const records = [
    { id: 'old', ageDays: 120, exposure: 200, category: 'PENDING_PAYMENT', status: 'Open' },
    { id: 'large', ageDays: 1, exposure: 7_500_000, category: 'OVERPAYMENT', status: 'Open' },
    { id: 'medium', ageDays: 1, exposure: 4_000_000, category: 'OVERPAYMENT', status: 'Open' },
    { id: 'closed', ageDays: 130, exposure: 9_000_000, category: 'OVERPAYMENT', status: 'Resolved' },
  ];
  const result = optimize(records, { hours: 0.75, investigators: 2, durationMinutes: 30 });
  assert.equal(result.budgetMinutes, 90);
  assert.equal(result.reservedMinutes, 30);
  assert.deepEqual(result.selected, ['old', 'large']);
  assert.deepEqual(result.unselected, ['medium']);
  for (const strategy of result.strategies) assert.equal(strategy.timeMinutes, 60);
  assert.deepEqual(result.strategies[2].selected, ['large', 'medium']);
  assert.deepEqual(optimize(records, { hours: 0.25, investigators: 3, durationMinutes: 30 }).selected, []);
});
