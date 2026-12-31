import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import XLSX from 'xlsx';
import { createTraceServer } from '../backend/server.mjs';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined);
const profile = resolve(process.env.TRACE_AI_BROWSER_PROFILE || 'data/runtime/browser-ai-verification');
const context = await chromium.launchPersistentContext(profile, { executablePath, headless: true });
const page = context.pages()[0];
let server;
try {
  let base = process.argv[2];
  if (!base) {
    server = createTraceServer({ frontendDir: resolve('frontend/out'), publicDemo: true, demoEnabled: true });
    server.listen(Number(process.env.TRACE_AI_TEST_PORT || 0), '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }
  const origin = new URL(base).origin;
  const diagnostics = new Set();
  const hosts = new Set();
  context.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== origin && url.protocol === 'https:') {
      hosts.add(url.host);
      assert.equal(request.method(), 'GET');
      assert.equal(request.postData(), null);
    }
  });
  context.on('requestfailed', request => diagnostics.add(`${new URL(request.url()).host} ${request.failure()?.errorText}`));
  page.on('console', message => {
    if (message.type() === 'error') diagnostics.add(message.text().slice(0, 300));
  });
  await page.goto(origin);
  const gpu = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    return { available: Boolean(adapter?.features.has('shader-f16')), vendor: adapter?.info.vendor,
      architecture: adapter?.info.architecture, software: adapter?.info.isFallbackAdapter };
  });
  console.log(JSON.stringify({ browser: context.browser()?.version(), gpu }));
  assert.ok(gpu.available && !gpu.software, 'Compatible hardware-backed WebGPU was not available.');
  await page.getByRole('button', { name: 'Test with your own files' }).click();
  await page.getByRole('heading', { name: 'Data Sources' }).waitFor();
  async function importSource(kind, filename, bytes, replace = false) {
    const preview = await page.request.post(`${origin}/api/imports/preview`, { data: { kind, filename, content: bytes.toString('base64'), replace } });
    assert.equal(preview.status(), 201, JSON.stringify(await preview.json()));
    const batch = await preview.json();
    assert.equal((await page.request.post(`${origin}/api/imports/${batch.id}/commit`)).status(), 201);
  }
  for (const [kind, filename] of [['beneficiaries', 'beneficiaries.csv'], ['approvals', 'approved-payments.csv'], ['transactions', 'provider-transactions.xlsx']]) {
    const download = await page.request.get(`${origin}/samples/${filename}`);
    assert.ok(download.ok());
    await importSource(kind, filename, await download.body());
  }
  assert.equal((await page.request.post(`${origin}/api/reconciliation/run`)).status(), 201);
  const caseURL = `${origin}/api/cases/TRC-A-SAMPLE-A2`;
  assert.equal((await (await page.request.get(caseURL)).json()).difference, 1_500_000);
  const transactions = await (await page.request.get(`${origin}/samples/provider-transactions.xlsx`)).body();
  const workbook = XLSX.read(transactions, { type: 'buffer' });
  const name = workbook.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1 });
  const amount = rows[0].indexOf('transaction_amount');
  const record = rows.find(row => row[0] === 'SAMPLE-T2A');
  assert.equal(record[amount], 35_000);
  record[amount] = 45_000;
  workbook.Sheets[name] = XLSX.utils.aoa_to_sheet(rows);
  await importSource('transactions', 'provider-transactions-edited.xlsx', XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer', compression: true }), true);
  assert.equal((await page.request.post(`${origin}/api/reconciliation/run`)).status(), 201);
  assert.equal((await (await page.request.get(caseURL)).json()).difference, 500_000);

  await page.goto(`${origin}/#/investigations/TRC-A-SAMPLE-A2`);
  await page.getByRole('button', { name: 'Generate AI investigation' }).click();
  assert.equal(hosts.size, 0, 'The model host was contacted before consent.');
  const start = performance.now();
  await page.getByRole('button', { name: 'Download model and generate' }).click();
  const status = page.getByRole('status').filter({ hasText: /generating investigation guidance|showing rules-based guidance|browser ai investigation ready/i });
  const updates = setInterval(async () => {
    try {
      const current = await page.getByRole('status').allTextContents();
      if (current.length) console.log(JSON.stringify({ current, hosts: [...hosts], diagnostics: [...diagnostics] }));
    } catch { /* The browser may be closing. */ }
  }, 45_000).unref();
  try { await status.waitFor({ timeout: 615_000 }); }
  finally { clearInterval(updates); }
  assert.doesNotMatch((await page.getByRole('status').allTextContents()).join('\n'), /showing rules-based guidance/i,
    `Model did not finish initializing. Observed asset hosts: ${[...hosts].join(', ')}.`);
  const generation = performance.now();
  try {
    await page.getByText('Browser AI · Qwen2.5 1.5B', { exact: true }).waitFor({ timeout: 150_000 });
  } catch (error) {
    console.error(JSON.stringify({ status: await page.getByRole('status').allTextContents(), diagnostics: [...diagnostics], hosts: [...hosts] }));
    throw error;
  }
  await page.getByText(/The reconciled difference was ₦5,000\.00/).first().waitFor();
  console.log(JSON.stringify({ result: 'Validated browser investigation on edited uploaded data', initializationSeconds: (generation - start) / 1000,
    generationSeconds: (performance.now() - generation) / 1000, hosts: [...hosts] }));
  await page.request.post(`${origin}/api/auth/logout`);
} finally {
  await context.close();
  if (server?.listening) await new Promise(done => server.close(done));
}
