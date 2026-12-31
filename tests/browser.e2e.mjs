import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createTraceServer } from '../backend/server.mjs';

const output = resolve('frontend/out');
assert.ok(existsSync(resolve(output, 'index.html')), 'Build Trace before running the browser tests.');
const screenshots = process.argv.includes('--screenshots') ? resolve('docs/screenshots') : null;
const aiScreenshots = process.argv.includes('--ai-screenshots') ? resolve('docs/screenshots/local-ai') : null;
if (screenshots) mkdirSync(screenshots, { recursive: true });
if (aiScreenshots) mkdirSync(aiScreenshots, { recursive: true });
process.env.AI_ENABLED = 'false';

const systemEdge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE ||
  (process.platform === 'win32' && existsSync(systemEdge) ? systemEdge : undefined);
const app = createTraceServer({ database: ':memory:', frontendDir: output, demoEnabled: true, demoSize: 420 });
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const base = `http://127.0.0.1:${app.address().port}`;
const failures = [];
const sessionCheck = `${base}/api/meta?requireSession=1`;

function measure(page) {
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (entry) => {
    const initialSignIn = entry.location().url === sessionCheck && entry.text().includes('401 (Unauthorized)');
    if (entry.type() === 'error' && !initialSignIn) {
      failures.push(`${entry.text()} ${entry.location().url}`);
    }
  });
  page.on('response', (response) => {
    const initialSignIn = response.url() === sessionCheck && response.status() === 401;
    if (response.status() >= 400 && !initialSignIn) failures.push(`${response.status()} ${response.url()}`);
  });
  page.on('requestfailed', (request) => {
    const error = request.failure()?.errorText;
    if (!error?.includes('ERR_ABORTED')) failures.push(`${error} ${request.url()}`);
  });
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true }).first();
async function visit(page, name) {
  await page.getByRole('navigation').getByRole('link', { name, exact: true }).first().click();
  await heading(page, name).waitFor();
}

async function dashboard(context) {
  const response = await context.request.get(`${base}/api/dashboard`);
  assert.ok(response.ok(), 'Dashboard request should succeed in this browser session.');
  return response.json();
}

async function enter(page) {
  measure(page);
  await page.goto(base);
  await page.getByRole('button', { name: 'Enter demo', exact: true }).click();
  await heading(page, 'Overview').waitFor();
  await page.getByText('Approved disbursement', { exact: false }).first().waitFor();
}

async function upload(page, name, source) {
  await page.getByLabel('Data source type').selectOption(source);
  await page.getByLabel('Select CSV or XLSX file').setInputFiles(resolve('data/templates', name));
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await heading(page, 'Import preview').waitFor();
  await page.getByRole('button', { name: 'Confirm import', exact: true }).click();
  await page.getByRole('status').filter({ hasText: /Imported \d+ records/ }).waitFor();
}

async function snap(page, filename) {
  if (!screenshots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(screenshots, filename), animations: 'disabled' });
}

async function snapAI(page, filename) {
  if (!aiScreenshots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: resolve(aiScreenshots, filename), animations: 'disabled' });
}

async function assertNoOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'The document must fit within the viewport width.');
}

let browser;
try {
  browser = await chromium.launch({ executablePath });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await desktop.newPage();
  await enter(page);
  await assertNoOverflow(page);
  await snap(page, 'overview.png');
  const start = await dashboard(desktop);

  await visit(page, 'Data Sources');
  await upload(page, 'demo-beneficiaries.csv', 'beneficiaries');
  await upload(page, 'demo-approvals.csv', 'approvals');
  await upload(page, 'demo-transactions.csv', 'transactions');
  await visit(page, 'Reconciliation');
  const running = page.waitForResponse((response) => response.url().endsWith('/api/reconciliation/run') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Run reconciliation', exact: true }).click();
  assert.ok((await running).ok(), 'Reconciliation run should succeed.');
  const imported = await dashboard(desktop);
  await page.getByRole('status').filter({ hasText: 'Reconciliation complete' }).waitFor();
  await snap(page, 'reconciliation.png');

  await visit(page, 'Investigations');
  const caseId = 'TRC-A-TRAIN-APPROVAL-001';
  await page.getByLabel('Search cases').fill('TRAIN-APPROVAL');
  await page.getByRole('link', { name: caseId, exact: true }).click();
  await heading(page, caseId).waitFor();
  await heading(page, 'Calculation breakdown').waitFor();
  await page.locator('summary').filter({ hasText: 'TRAIN-TRANSACTION-001' }).waitFor();
  await page.getByRole('button', { name: 'Generate summary' }).click();
  await page.getByText('Rule-based evidence summary', { exact: true }).waitFor();
  await heading(page, 'AI Investigation Assistant').scrollIntoViewIfNeeded();
  await snapAI(page, 'assistant-fallback.png');
  await page.getByRole('button', { name: 'TRAIN-TRANSACTION-001', exact: true }).click();
  await page.waitForFunction(() => document.getElementById('case-evidence-TRAIN-TRANSACTION-001')?.open === true);
  await page.getByLabel('Correction or feedback note').fill('The agent should check the original settlement export.');
  await page.getByRole('button', { name: 'Save feedback' }).click();
  await page.getByText('Feedback recorded', { exact: true }).waitFor();
  await page.getByText('Feedback recorded', { exact: true }).scrollIntoViewIfNeeded();
  await snap(page, 'human-review.png');
  await heading(page, caseId).scrollIntoViewIfNeeded();
  await snap(page, 'investigation.png');

  const note = 'Checked the fictional settlement record and confirmed the underpayment difference in the training fixture.';
  await page.getByLabel('Investigator note', { exact: true }).fill(note);
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await page.getByText(note, { exact: true }).waitFor();
  await page.getByLabel('Action', { exact: true }).selectOption('status');
  await page.getByLabel('New status').selectOption('Resolved');
  await page.getByLabel('Resolution or status note').fill('Training review complete. The fictional provider evidence has been checked.');
  await page.getByRole('button', { name: 'Update status', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Case updated.' }).waitFor();
  const resolution = await dashboard(desktop);
  assert.equal(imported.metrics.approved - start.metrics.approved, 5_500_050);
  assert.equal(imported.metrics.confirmed - start.metrics.confirmed, 2_000_025);
  assert.equal(imported.metrics.exposure - resolution.metrics.exposure, 500_025);

  await visit(page, 'Overview');
  await page.getByText('Approved disbursement', { exact: false }).first().waitFor();
  await visit(page, 'Reports');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV', exact: true }).click();
  const report = await downloaded;
  assert.match(report.suggestedFilename(), /trace.*\.csv$/);
  assert.match(await readFile(await report.path(), 'utf8'), /Trace Demonstration Organisation/i);

  await visit(page, 'Audit Log');
  await page.getByText(caseId, { exact: true }).first().waitFor();
  await visit(page, 'Transactions');
  await page.getByLabel('Search transactions').fill('TRAIN-TRANSACTION-001');
  await page.getByRole('cell', { name: /^TRAIN-TRANSACTION-001/ }).waitFor();
  await visit(page, 'AI Evaluation');
  await heading(page, 'Local model evaluation').waitFor();
  await page.getByRole('cell', { name: 'Financial consistency', exact: true }).waitFor();
  await snapAI(page, 'local-evaluation.png');
  await visit(page, 'Settings');
  await page.getByRole('button', { name: 'Test Connection' }).click();
  await page.getByText('Rule-based summaries available', { exact: true }).waitFor();
  await snapAI(page, 'settings.png');
  await heading(page, 'Programme policies').waitFor();
  await visit(page, 'Investigations');
  await page.getByRole('button', { name: 'Workload planner', exact: true }).click();
  await page.getByRole('button', { name: 'Compare queues', exact: true }).click();
  await page.getByRole('cell', { name: /^optimised queue$/i }).waitFor();
  await desktop.close();
  console.log('Desktop passed: demo, import, reconciliation, evidence, summary, note, resolution, dashboard totals, report, audit, evaluation and queue planning.');

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
  });
  const phone = await mobile.newPage();
  await enter(phone);
  await assertNoOverflow(phone);
  await snap(phone, 'mobile.png');
  const menu = phone.getByRole('button', { name: 'Open navigation', exact: true });
  await menu.click();
  await visit(phone, 'Investigations');
  await phone.getByLabel('Search cases').fill('TRC-');
  await phone.getByRole('link', { name: /^TRC-/ }).first().click();
  await heading(phone, 'Calculation breakdown').waitFor();
  await assertNoOverflow(phone);
  await mobile.close();
  console.log('Mobile passed: 390 px dashboard, responsive navigation and case detail without document overflow.');

  assert.deepEqual(failures, [], 'The browser should surface no JavaScript errors or failed requests.');
} finally {
  await browser?.close();
  await new Promise((done, reject) => app.close((error) => error ? reject(error) : done()));
}
