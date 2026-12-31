import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createTraceServer } from '../backend/server.mjs';

const target = process.argv[2] && new URL(process.argv[2]);
if (target) assert.equal(target.protocol, 'https:', 'The deployed demonstration must use HTTPS.');
const frontendDir = resolve('frontend/out');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined);
const browser = await chromium.launch({ executablePath });
let server;
async function start(port = 0) {
  assert.ok(existsSync(resolve(frontendDir, 'index.html')), 'Run npm run build first.');
  server = createTraceServer({ database: ':memory:', frontendDir, publicDemo: true, demoEnabled: true, demoSize: 420, secureCookie: true });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true }).first();
const button = (page, name) => page.getByRole('button', { name, exact: true }).first();
const link = (page, name) => page.getByRole('link', { name, exact: true }).first();
const read = async (page, url) => {
  const response = await page.request.get(url, { timeout: 90_000 });
  assert.ok(response.ok(), `${url} returned HTTP ${response.status()}`);
  return response.json();
};

try {
  const base = target?.origin ?? await start();
  const desktop = await browser.newPage({ acceptDownloads: true });
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const page of [desktop, mobile]) page.setDefaultTimeout(20_000);
  assert.equal((await read(desktop, `${base}/health`)).status, 'ok');
  for (const page of [desktop, mobile]) {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    await heading(page, 'Try TRACE').waitFor();
    assert.equal(await page.getByLabel('Password').count(), 0);
    await button(page, 'Enter demo').click();
    await heading(page, 'Overview').waitFor();
    await page.getByText('Approved disbursement', { exact: true }).first().waitFor();
    const meta = await read(page, `${base}/api/meta?requireSession=1`);
    assert.equal(meta.publicDemo, true);
    assert.equal(meta.cycles.length, 6);
    const { metrics } = await read(page, `${base}/api/dashboard`);
    assert.deepEqual([metrics.beneficiaries, metrics.approved, metrics.confirmed], [420, 8396000000, 8211450000]);
    const session = (await page.context().cookies()).find(cookie => cookie.name === 'trace_session');
    assert.equal(session?.secure && session.httpOnly && session.sameSite === 'Strict', true);
    assert.ok(session.expires > Date.now() / 1000 && session.expires <= Date.now() / 1000 + 3601);
  }
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await button(mobile, 'Open navigation').click();
  await link(mobile, 'Investigations').click();
  await heading(mobile, 'Investigations').waitFor();
  assert.equal(await link(desktop, 'Data Sources').count(), 0);
  assert.equal(await link(desktop, 'Settings').count(), 0);
  assert.equal((await desktop.request.post(`${base}/api/auth/login`, { data: {} })).status(), 403);
  assert.equal((await desktop.request.post(`${base}/api/imports/preview`, { data: {} })).status(), 403);
  assert.equal((await read(desktop, `${base}/api/ai/status`)).status, 'disabled');

  await link(desktop, 'Reconciliation').click();
  await button(desktop, 'Run reconciliation').click();
  await desktop.getByRole('status').filter({ hasText: 'Reconciliation complete' }).waitFor();
  await link(desktop, 'Investigations').click();
  for (const category of ['MISSING_PAYMENT', 'POSSIBLE_DUPLICATE', 'UNDERPAYMENT']) {
    await desktop.getByLabel('Category', { exact: true }).selectOption(category);
    const { items } = await read(desktop, `${base}/api/cases?category=${category}`);
    const item = items.find(row => row.status === 'Open');
    assert.ok(item, `Expected an open ${category} case.`);
    await link(desktop, item.id).click();
    await heading(desktop, 'Calculation breakdown').waitFor();
    if (category !== 'UNDERPAYMENT') await link(desktop, 'Investigations').click();
  }
  const id = decodeURIComponent(new URL(desktop.url()).hash.split('/').at(-1));
  const caseApi = `${base}/api/cases/${encodeURIComponent(id)}`;
  assert.ok((await read(desktop, caseApi)).transactions.length > 0);
  await button(desktop, 'Generate rules summary').click();
  await desktop.getByText('Rule-based evidence summary', { exact: true }).waitFor();
  await heading(desktop, 'Verification steps').waitFor();
  const note = `Synthetic review smoke check ${Date.now()}`;
  await desktop.getByLabel('Investigator note', { exact: true }).fill(note);
  await button(desktop, 'Save note').click();
  await desktop.getByRole('status').filter({ hasText: 'Investigator note saved' }).waitFor();
  await desktop.getByLabel('Action', { exact: true }).selectOption('status');
  await desktop.getByLabel('New status').selectOption('Resolved');
  await desktop.getByLabel('Resolution or status note').fill('Synthetic settlement evidence reviewed.');
  await button(desktop, 'Update status').click();
  await desktop.getByRole('status').filter({ hasText: 'Case updated' }).waitFor();
  const current = await read(desktop, caseApi);
  const isolated = await read(mobile, caseApi);
  assert.equal(current.status, 'Resolved');
  assert.ok(current.notes.some(item => item.body === note));
  assert.equal(isolated.status, 'Open');
  assert.ok(!isolated.notes.some(item => item.body === note));

  await link(desktop, 'Audit Log').click();
  await desktop.getByText('case.note', { exact: true }).first().waitFor();
  await link(desktop, 'Reports').click();
  const download = desktop.waitForEvent('download');
  await link(desktop, 'Download CSV').click();
  assert.equal((await download).suggestedFilename(), 'trace-reconciliation-report.csv');
  await link(desktop, 'AI Evaluation').click();
  await heading(desktop, 'Recorded local Qwen examples').waitFor();
  await desktop.getByText(/Recorded example · HOLDOUT-2 · Underpayment/).click();
  await heading(desktop, 'Recorded local Qwen output').waitFor();
  await desktop.getByLabel('User profile').click();
  await button(desktop, 'End demo and discard changes').click();
  await button(desktop, 'Enter demo').click();
  await heading(desktop, 'Overview').waitFor();
  const reset = await read(desktop, caseApi);
  assert.equal(reset.status, 'Open');
  assert.ok(!reset.notes.some(item => item.body === note));
  if (server) {
    const port = server.address().port;
    await new Promise(done => server.close(done));
    await start(port);
    assert.equal((await mobile.request.get(`${base}/api/meta?requireSession=1`)).status(), 401);
    await mobile.reload();
    await button(mobile, 'Enter demo').click();
    await heading(mobile, 'Overview').waitFor();
    assert.equal((await read(mobile, `${base}/api/dashboard`)).metrics.beneficiaries, 420);
  }
  for (const page of [desktop, mobile]) await page.request.post(`${base}/api/auth/logout`);
  console.log(`Public demo smoke passed (${target ? target.origin : 'local public mode with restart'}).`);
} finally {
  await browser.close();
  if (server?.listening) await new Promise(done => server.close(done));
}
