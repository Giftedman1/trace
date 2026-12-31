import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { analyze } from '../../intelligence/index.mjs';
import { createTraceServer } from '../server.mjs';
import { hashPassword } from '../security.mjs';
import { readWorkbook, writeWorkbook } from '../workbook.mjs';

async function serve(t, options = {}) {
  const server = createTraceServer({ database: ':memory:', demoSize: 30, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const close = () => server.listening ? new Promise(resolve => server.close(resolve)) : Promise.resolve();
  t.after(close);
  const url = `http://127.0.0.1:${server.address().port}`;
  function browser(initialCookie) {
    let cookie = initialCookie;
    return async function request(path, { method = 'GET', input, headers = {} } = {}) {
      const response = await fetch(`${url}${path}`, { method, headers: { ...(cookie && { cookie }), ...(input !== undefined && { 'content-type': 'application/json' }), ...headers }, body: input === undefined ? undefined : JSON.stringify(input) });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const result = response.headers.get('content-type')?.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer());
      return { code: response.status, result, cookie };
    };
  }
  return Object.assign(browser, { close });
}

const post = (request, path, input = {}) => request(path, { method: 'POST', input });

async function preview(request, kind, filename, buffer, mapping) {
  return post(request, '/api/imports/preview', { kind, filename, mapping, content: Buffer.from(buffer).toString('base64') });
}

async function importRows(request, kind, filename, contents) {
  const staged = await preview(request, kind, filename, contents);
  assert.equal(staged.code, 201);
  assert.ok(staged.result.acceptedCount > 0);
  const imported = await post(request, `/api/imports/${staged.result.id}/commit`);
  assert.equal(imported.code, 201);
  return staged.result;
}

const userPassword = 'test fixture password';
const login = (request, username) => post(request, '/api/auth/login', { username, password: userPassword });

test('public file sandbox imports mapped CSV and XLSX, replaces sources and isolates records and analysis', async t => {
  const open = await serve(t, { publicDemo: true, demoEnabled: true });
  const visitor = open(), stranger = open();
  const entry = await post(visitor, '/api/auth/demo', { mode: 'sandbox' });
  assert.equal(entry.code, 200);
  assert.equal((await visitor('/api/meta')).result.sandbox, true);
  assert.equal((await visitor('/api/beneficiaries')).result.total, 0);
  await post(stranger, '/api/auth/demo', { mode: 'sandbox' });
  const samples = new URL('../../frontend/public/samples/', import.meta.url);
  await importRows(visitor, 'beneficiaries', 'beneficiaries.xlsx', readFileSync(new URL('beneficiaries.xlsx', samples)));
  assert.equal((await stranger('/api/beneficiaries')).result.total, 0);
  const mapping = { approval_id: 'Approval Ref', beneficiary_id: 'Recipient', payment_cycle: 'Month', approved_amount: 'Approved Amount', approval_date: 'Date', currency: 'Currency' };
  const csv = 'Approval Ref,Recipient,Month,Approved Amount,Date,Currency\nSAMPLE-UPLOAD,SAMPLE-B2,2026-06,50000.01,2026-06-01,NGN\n';
  const missing = await preview(visitor, 'approvals', 'custom.csv', csv);
  assert.ok(missing.result.missing.includes('approval_id'));
  const mapped = await preview(visitor, 'approvals', 'custom.csv', csv, mapping);
  assert.equal(mapped.result.acceptedCount, 1);
  assert.equal((await post(stranger, `/api/imports/${mapped.result.id}/commit`)).code, 404);
  assert.equal((await post(visitor, `/api/imports/${mapped.result.id}/commit`)).code, 201);
  const workbook = amount => writeWorkbook([
    ['transaction_id', 'approval_reference', 'beneficiary_id', 'transaction_amount', 'provider', 'transaction_date', 'transaction_status', 'currency'],
    ['MY-TEST-REF', 'SAMPLE-UPLOAD', 'SAMPLE-B2', amount, 'Private test provider', '2026-06-04', 'successful', 'NGN'],
  ]);
  await importRows(visitor, 'transactions', 'provider.xlsx', workbook(35000));
  assert.equal((await post(visitor, '/api/reconciliation/run')).code, 201);
  const path = '/api/cases/TRC-A-SAMPLE-UPLOAD';
  assert.equal((await visitor(path)).result.difference, 1500001);
  assert.equal((await stranger(path)).code, 404);
  const before = await visitor(`${path}/browser-analysis`);
  assert.equal(before.code, 200);
  assert.doesNotMatch(JSON.stringify(before.result.data), /MY-TEST-REF|SAMPLE-B2|Private test provider|SAMPLE-UPLOAD/);
  const replacement = await post(visitor, '/api/imports/preview', {
    kind: 'transactions', filename: 'provider.xlsx', content: workbook(45000).toString('base64'), replace: true,
  });
  assert.equal(replacement.result.acceptedCount, 1);
  assert.equal((await post(visitor, `/api/imports/${replacement.result.id}/commit`)).code, 201);
  assert.equal((await post(visitor, '/api/reconciliation/run')).code, 201);
  assert.equal((await visitor(path)).result.difference, 500001);
  const { data, fingerprint } = (await visitor(`${path}/browser-analysis`)).result;
  const selection = { focus: data.category, observations: ['ledger', 'transaction_1'], explanations: [data.category], missing: Object.keys(data.missing), verification: ['compare_records'], humanReviewRequired: true };
  assert.equal((await post(visitor, `${path}/browser-analysis`, { fingerprint: before.result.fingerprint, selection })).code, 409);
  assert.equal((await post(visitor, `${path}/browser-analysis`, { fingerprint, selection: { ...selection, observations: ['forged'] } })).code, 422);
  const rendered = await post(visitor, `${path}/browser-analysis`, { fingerprint, selection });
  assert.match(rendered.result.analysis.summary, /₦5,000\.01/);
  assert.equal((await post(visitor, `${path}/analysis`)).result.analysis.mode, 'Rule-based evidence summary');
  assert.match((await visitor(`${path}/export?format=csv`)).result.toString(), /5000\.01/);
  assert.equal((await post(visitor, '/api/imports/source/transactions/delete')).code, 200);
  assert.equal((await visitor('/api/transactions')).result.total, 0);
  assert.equal((await post(visitor, '/api/auth/logout')).code, 200);
  assert.equal((await open(entry.cookie)('/api/beneficiaries')).code, 401);
  assert.equal((await post(visitor, '/api/auth/demo', { mode: 'sample' })).code, 200);
  assert.equal((await visitor('/api/meta')).result.sandbox, false);
});

test('expired file sandbox cookies cannot retrieve or commit uploads', async t => {
  const service = await serve(t, { publicDemo: true });
  const visitor = service();
  const time = Date.now();
  const clock = t.mock.method(Date, 'now', () => time);
  const entered = await post(visitor, '/api/auth/demo', { mode: 'sandbox' });
  const staged = await preview(visitor, 'beneficiaries', 'demo.csv', 'beneficiary_id,state\nEXPIRE-1,Kwara\n');
  assert.equal(staged.code, 201);
  clock.mock.mockImplementation(() => time + 3_600_001);
  assert.equal((await post(visitor, `/api/imports/${staged.result.id}/commit`)).code, 401);
  assert.equal((await visitor('/api/beneficiaries')).code, 401);
  assert.equal((await post(visitor, '/api/auth/demo', { mode: 'sandbox' })).code, 200);
  assert.equal((await visitor('/api/beneficiaries')).result.total, 0);
  assert.equal((await service(entered.cookie)('/api/imports')).code, 401);
});

test('demo opens with calculated metrics, uses private browser sessions, and blocks cross-site mutations', async t => {
  const open = await serve(t);
  const browser = open(), neighbour = open();
  assert.equal((await browser('/api/dashboard')).code, 401);
  assert.equal((await browser('/health')).result.database, 'sqlite');
  const app = await browser('/api/meta');
  assert.equal(app.code, 200);
  assert.equal(app.result.demo, true);
  const dashboard = (await browser('/api/dashboard')).result;
  assert.equal(dashboard.metrics.processed, 180);
  assert.equal(dashboard.metrics.beneficiaries, 30);
  assert.equal(dashboard.charts.timeline.reduce((total, row) => total + row.approved, 0), dashboard.metrics.approved);
  const restricted = await browser('/api/reconciliation/run', { method: 'POST', input: {}, headers: { origin: 'https://example.test' } });
  assert.equal(restricted.code, 403);
  const importResult = await importRows(browser, 'beneficiaries', 'isolated.csv', 'beneficiary_id,state\nPRIVATE-ID,Lagos\n');
  assert.equal(importResult.acceptedCount, 1);
  assert.equal((await neighbour('/api/meta')).code, 200);
  assert.equal((await neighbour('/api/beneficiaries?q=PRIVATE-ID')).result.total, 0);
  assert.equal((await browser('/api/beneficiaries?q=PRIVATE-ID')).result.total, 1);
});

test('explicit demo entry and mixed-source provenance constrain policy grounding and external analysis', async t => {
  const external = [];
  const open = await serve(t, { analyze: (item, options) => {
    external.push(options.allowExternal);
    return analyze(item, { ...options, env: {} });
  } });
  const browser = open();
  const landing = await browser('/api/meta?requireSession=1');
  assert.deepEqual([landing.code, landing.result.demoEnabled], [401, true]);
  assert.equal((await post(browser, '/api/auth/demo')).code, 200);
  assert.equal((await browser('/api/meta?requireSession=1')).result.mixed, false);
  const list = (await browser('/api/cases')).result.items;
  const selected = list.find(item => item.approvalId && item.status === 'Open');
  const path = `/api/cases/${encodeURIComponent(selected.id)}`;
  const initial = (await browser(path)).result;
  assert.deepEqual([initial.synthetic, initial.provenance], [true, 'synthetic']);
  assert.equal((await post(browser, `${path}/analysis`)).code, 201);
  await importRows(browser, 'beneficiaries', 'custom.csv', 'beneficiary_id,state\nCUSTOM-BEN,Lagos\n');
  assert.equal((await browser('/api/meta')).result.mixed, true);
  assert.equal((await browser(path)).result.synthetic, true);
  assert.equal((await post(browser, `${path}/analysis`)).code, 201);
  const header = 'transaction_id,approval_reference,beneficiary_id,provider,transaction_amount,transaction_date,transaction_status,currency,payment_cycle';
  const row = ['MIXED-TX', initial.approvalId, initial.beneficiaryId, 'Demo Provider', '10.01', initial.approval.approval_date, 'pending', 'NGN', initial.cycle].join(',');
  await importRows(browser, 'transactions', 'custom-payment.csv', `${header}\n${row}\n`);
  assert.equal((await post(browser, '/api/reconciliation/run')).code, 201);
  const mixed = (await browser(path)).result;
  assert.deepEqual([mixed.synthetic, mixed.provenance], [false, 'mixed']);
  assert.equal(mixed.transactions.find(transaction => transaction.transaction_id === 'MIXED-TX').source_row, 2);
  assert.deepEqual((await post(browser, `${path}/analysis`)).result.analysis.policies, []);
  assert.deepEqual(external, [true, false, false]);
});

test('a browser session, a case note and its audit event survive a database reopen', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'trace-db-test-'));
  const database = join(directory, 'trace.sqlite');
  let server;
  try {
    server = await serve(t, { database, demoEnabled: true });
    const browser = server();
    const entry = await post(browser, '/api/auth/demo');
    const listed = await browser('/api/cases');
    const caseId = listed.result.items[0].id;
    const path = `/api/cases/${encodeURIComponent(caseId)}`;
    const body = 'This training observation must survive server restart.';
    assert.equal((await post(browser, `${path}/actions`, { action: 'note', body })).code, 200);
    const analysis = (await post(browser, `${path}/analysis`)).result.analysis;
    assert.equal(analysis.humanReviewRequired, true);
    const correction = 'Confirm the independent settlement status.';
    assert.equal((await post(browser, `${path}/actions`, {
      action: 'feedback', body: 'missing_evidence', note: correction, analysisId: analysis.id,
    })).code, 200);
    await server.close();

    server = await serve(t, { database, demoEnabled: true });
    const session = server(entry.cookie);
    const record = await session(path);
    assert.equal(record.code, 200);
    assert.ok(record.result.notes.some(note => note.body === body));
    assert.ok(record.result.analyses.some(item => item.id === analysis.id && item.evidenceFingerprint && !item.stale));
    assert.equal(record.result.analysisFeedback[0].note, correction);
    const events = await session('/api/audit?action=case.note');
    assert.ok(events.result.items.some(event => event.entityId === caseId));
  } finally {
    await server?.close();
    await Promise.all(['', '-shm', '-wal'].map(suffix => rm(database + suffix, { force: true })));
    await rmdir(directory);
  }
});

test('public demonstration isolates and discards its workspaces while restricting private access and inference', async t => {
  const origin = 'https://trace.example';
  const open = await serve(t, { publicDemo: true, demoEnabled: true, secureCookie: true, trustedOrigin: origin });
  const browser = open(), second = open();
  assert.equal((await browser('/api/meta')).code, 401);
  assert.equal((await login(browser, 'owner')).code, 403);
  assert.equal((await browser('/api/auth/demo', { method: 'POST', headers: { origin: 'https://other.example' } })).code, 403);
  const entry = await browser('/api/auth/demo', { method: 'POST', headers: { origin } });
  assert.equal(entry.code, 200);
  assert.equal((await post(second, '/api/auth/demo')).code, 200);
  assert.equal((await browser('/api/meta')).result.publicDemo, true);
  assert.equal((await preview(browser, 'beneficiaries', 'private.csv', 'beneficiary_id,state\nPRIVATE,Lagos\n')).code, 403);
  assert.equal((await post(browser, '/api/imports/example/commit')).code, 403);
  const status = (await browser('/api/ai/status')).result;
  assert.equal(status.status, 'disabled');
  assert.equal(status.cloudAllowed, false);
  const id = (await browser('/api/cases')).result.items[0].id;
  const path = `/api/cases/${encodeURIComponent(id)}`;
  const note = 'Synthetic observation specific to the first browser.';
  assert.equal((await post(browser, `${path}/actions`, { action: 'note', body: note })).code, 200);
  const analysis = (await post(browser, `${path}/analysis`)).result.analysis;
  assert.equal(analysis.mode, 'Rule-based evidence summary');
  assert.equal(analysis.modelValidated, false);
  assert.ok((await browser(path)).result.notes.some(item => item.body === note));
  assert.ok(!(await second(path)).result.notes.some(item => item.body === note));
  assert.equal((await post(browser, '/api/auth/logout')).code, 200);
  assert.equal((await open(entry.cookie)(path)).code, 401);
  assert.equal((await second(path)).code, 200);
  assert.equal((await post(browser, '/api/auth/demo')).code, 200);
  assert.ok(!(await browser(path)).result.notes.some(item => item.body === note));
});

test('CSV and XLSX imports preserve amounts, reject malformed and duplicate rows, and reconcile end-to-end', async t => {
  const open = await serve(t, { demoEnabled: false, accounts: [ { username: 'owner', role: 'administrator', passwordHash: hashPassword(userPassword) } ] });
  const browser = open();
  assert.equal((await browser('/api/meta')).code, 401);
  assert.equal((await login(browser, 'owner')).code, 200);
  await importRows(browser, 'beneficiaries', 'beneficiaries.csv', 'beneficiary_id,state,synthetic_display_name\nBEN-X,Lagos,"Fictional, Person"\n');
  const staged = await preview(browser, 'approvals', 'schedules.xlsx', writeWorkbook([
    ['id', 'beneficiary_id','payment_cycle','expected','approval_date','currency'],
    ['APR/1','BEN-X','2026-02','100.11','2026-02-01','NGN'],
    ['APR-2','BEN-X','2026-03','50.09','2026-03-01','NGN'],
    ['APR-3','BEN-X','2026-03','150.11','2026-03-01','USD'],
    ['APR-4','BEN-X','2026-03','oops','2026-03-01','NGN'],
    ['APR-5','MISSING','2026-03','100','2026-03-01','NGN'],
  ]), { approval_id: 'id', approved_amount: 'expected' });
  assert.equal(staged.code, 201);
  assert.equal(staged.result.acceptedCount, 2);
  assert.equal(staged.result.rejectedCount, 3);
  assert.equal(staged.result.types.expected, 'text');
  const rejected = await browser(`/api/imports/${staged.result.id}/rejected`);
  assert.match(rejected.result.toString(), /currency must be NGN/);
  const commit = `/api/imports/${staged.result.id}/commit`;
  assert.equal((await post(browser, commit)).result.acceptedCount, 2);
  assert.equal((await post(browser, commit)).result.alreadyCommitted, true);
  const transactions = 'transaction_id,approval_reference,beneficiary_id,provider,transaction_amount,transaction_date,transaction_status,currency\nTX1,APR/1,BEN-X,Example,90.01,2026-02-04,success,NGN\nTX1,APR/1,BEN-X,Example,90.01,2026-02-04,success,NGN\n??,APR/1,BEN-X,Example,90.01,2026-02-04,success,NGN\n';
  const tx = await importRows(browser, 'transactions', 'payments.csv', transactions);
  assert.deepEqual([tx.acceptedCount, tx.rejectedCount], [1, 2]);
  const repeat = await preview(browser, 'transactions', 'repeat.csv', transactions);
  assert.equal(repeat.result.duplicate, true);
  assert.equal((await post(browser, `/api/imports/${repeat.result.id}/commit`)).code, 409);
  assert.equal((await post(browser, '/api/reconciliation/run', { asOf: '2026-04-01' })).code, 201);
  const february = (await browser('/api/dashboard?cycle=2026-02')).result;
  assert.deepEqual([february.metrics.approved, february.metrics.confirmed, february.metrics.exposure], [10_011, 9_001, 1_010]);
  const march = (await browser('/api/dashboard?cycle=2026-03')).result;
  assert.deepEqual([march.metrics.approved, march.metrics.confirmed, march.metrics.exposure], [5_009, 0, 5_009]);
  const found = await browser('/api/cases?category=UNDERPAYMENT');
  const id = encodeURIComponent(found.result.items[0].id);
  const detail = await browser(`/api/cases/${id}`);
  assert.equal(detail.code, 200);
  assert.equal(detail.result.transactions[0].transaction_id, 'TX1');
  const generated = await post(browser, `/api/cases/${id}/analysis`);
  assert.equal(generated.code, 201);
  assert.equal(generated.result.analysis.mode, 'Rule-based evidence summary');
  assert.equal(generated.result.analysis.humanReviewRequired, true);
  assert.ok(generated.result.analysis.evidenceRefs.includes('TX1'));
  assert.deepEqual(generated.result.analysis.policies, []);
  const action = (input) => post(browser, `/api/cases/${id}/actions`, input);
  assert.equal((await action({ action: 'note', body: 'Provider file checked by investigator.' })).result.notes.length, 1);
  assert.equal((await action({ action: 'status', status: 'Resolved', body: 'ok' })).code, 422);
  assert.equal((await action({ action: 'recovery', amount: 500, body: 'Verified against an authorised recovery reference.' })).code, 200);
  assert.equal((await action({ action: 'status', status: 'Resolved', body: 'Confirmed review evidence recorded.' })).result.status, 'Resolved');
  assert.equal((await browser('/api/dashboard?cycle=2026-02')).result.metrics.open, 0);
  assert.equal((await action({ action: 'status', status: 'Reopened', body: 'Additional settlement evidence received.' })).result.status, 'Reopened');
  assert.equal((await post(browser, '/api/reconciliation/run', { asOf: '2026-04-01' })).code, 201);
  const retained = (await browser(`/api/cases/${id}`)).result;
  assert.equal(retained.status, 'Reopened');
  assert.equal(retained.notes.length, 1);
  assert.equal(retained.analyses.length, 1);
  const report = (await browser('/api/reports?cycle=2026-02&format=csv')).result.toString();
  assert.match(report, /Approved disbursement \(NGN\),100\.11/);
  assert.match(report, /Confirmed disbursement \(NGN\),90\.01/);
  assert.match(report, /Verified recoveries \(NGN\),5\.00/);
  assert.match(report, /Unresolved exposure \(NGN\),5\.10/);
  const spreadsheet = readWorkbook((await browser('/api/reports?cycle=2026-02&format=xlsx')).result, 200);
  assert.ok(spreadsheet.some(row => row[0] === 'Unresolved exposure (NGN)' && row[1] === '5.10'));
  const audit = await browser('/api/audit?action=case.status');
  assert.equal(audit.result.total, 2);
  assert.equal(audit.result.items[0].newValue.status, 'Reopened');
});

test('a suggested approval link is applied only after a supported human review and rerun', async t => {
  const accounts = [{ username: 'owner', role: 'administrator', passwordHash: hashPassword(userPassword) }];
  const open = await serve(t, { demoEnabled: false, accounts });
  const browser = open();
  assert.equal((await login(browser, 'owner')).code, 200);
  await importRows(browser, 'beneficiaries', 'beneficiaries.csv', 'beneficiary_id,state\nBNF-LINK,Lagos\n');
  await importRows(browser, 'approvals', 'approvals.csv',
    'approval_id,beneficiary_id,payment_cycle,approved_amount,approval_date,currency\nAPR-LINK,BNF-LINK,2026-03,125.50,2026-03-01,NGN\n');
  await importRows(browser, 'transactions', 'transactions.csv',
    'transaction_id,approval_reference,beneficiary_id,provider,transaction_amount,transaction_date,transaction_status,currency\nTX-LINK,UNRECOGNISED,BNF-LINK,Example,125.50,2026-03-03,success,NGN\n');
  assert.equal((await post(browser, '/api/reconciliation/run')).code, 201);
  const path = '/api/cases/TRC-T-TX-LINK';
  const suggested = (await browser(path)).result;
  assert.equal(suggested.category, 'AMBIGUOUS_MATCH');
  assert.equal(suggested.candidates[0].approval_id, 'APR-LINK');
  const action = { action: 'link', approvalId: 'NO-SUCH-APPROVAL', body: 'Checked the source provider and schedule references.' };
  assert.equal((await post(browser, `${path}/actions`, action)).code, 422);
  assert.equal((await post(browser, `${path}/actions`, { ...action, approvalId: 'APR-LINK' })).code, 200);
  assert.equal((await browser('/api/dashboard')).result.metrics.matched, 0);
  assert.equal((await post(browser, '/api/reconciliation/run')).code, 201);
  assert.equal((await browser('/api/dashboard')).result.metrics.matched, 1);
  const retained = (await browser(path)).result;
  assert.equal(retained.active, false);
  assert.ok(retained.history.some(event => event.kind === 'link'));
});

test('private investigator and viewer permissions are enforced by the API', async t => {
  const passwordHash = hashPassword(userPassword);
  const accounts = [ ['account-a','administrator'], ['account-i','investigator'], ['account-v','viewer'] ].map(([username, role]) => ({ username, role, passwordHash }));
  const open = await serve(t, { demoEnabled: false, accounts });
  const admin = open(), investigator = open(), viewer = open();
  assert.equal((await login(admin, 'account-a')).code, 200);
  assert.equal((await login(investigator, 'account-i')).code, 200);
  assert.equal((await login(viewer, 'account-v')).code, 200);
  await importRows(admin, 'beneficiaries', 'beneficiaries.csv', 'beneficiary_id,state\nBD-ID,Lagos\n');
  await importRows(admin, 'approvals', 'approved.csv', 'approval_id,beneficiary_id,payment_cycle,approved_amount,approval_date,currency\nAPR-A,BD-ID,2026-03,100,2026-03-01,NGN\n');
  assert.equal((await post(investigator, '/api/reconciliation/run')).code, 403);
  assert.equal((await post(admin, '/api/reconciliation/run')).code, 201);
  assert.equal((await investigator('/api/cases')).result.total, 0);
  assert.equal((await investigator('/api/cases/TRC-A-APR-A')).code, 404);
  assert.equal((await viewer('/api/cases/TRC-A-APR-A')).code, 403);
  const id = '/api/cases/TRC-A-APR-A/actions';
  assert.equal((await post(admin, id, { action: 'assign', assignee: 'account-i' })).code, 200);
  assert.equal((await investigator('/api/cases')).result.total, 1);
  assert.equal((await post(investigator, id, { action: 'note', body: 'Reviewed the original schedule.' })).code, 200);
  assert.equal((await post(investigator, id, { action: 'assign', assignee: '' })).code, 403);
  assert.equal((await viewer('/api/dashboard')).code, 200);
  assert.equal((await viewer('/api/reports?format=csv')).code, 200);
  assert.equal((await viewer('/api/audit')).code, 403);
  assert.equal((await post(admin, '/api/auth/logout')).code, 200);
  assert.equal((await admin('/api/meta')).code, 401);
});
