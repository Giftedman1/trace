import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createTraceServer } from '../backend/server.mjs';
import { providerStatus } from '../intelligence/index.mjs';

const env = { ...process.env, AI_ENABLED: 'true', AI_PROVIDER: 'ollama', AI_ALLOW_CLOUD: 'false' };
const model = await providerStatus(env);
assert.equal(model.status, 'ready', 'This test requires a genuine local Ollama model.');
const frontendDir = resolve('frontend/out');
assert.ok(existsSync(resolve(frontendDir, 'index.html')), 'Build Trace before the browser test.');
const app = createTraceServer({ database: ':memory:', frontendDir, demoEnabled: true, demoSize: 420, aiEnv: env });
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE || (process.platform === 'win32' && existsSync(edge) ? edge : undefined);
const screenshotDir = resolve('docs/screenshots/local-ai');
let browser;
try {
  browser = await chromium.launch({ executablePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const url = `http://127.0.0.1:${app.address().port}`;
  await page.goto(url);
  await page.getByRole('button', { name: 'Enter demo', exact: true }).click();
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
  const response = await page.request.get(`${url}/api/cases?category=UNDERPAYMENT`);
  assert.ok(response.ok());
  const { items } = await response.json();
  assert.ok(items.length, 'The synthetic seed needs an underpayment case.');
  await page.goto(`${url}/#/investigations/${encodeURIComponent(items[0].id)}`);
  const assistant = page.getByRole('heading', { name: 'AI Investigation Assistant', exact: true });
  await assistant.waitFor();
  const inference = page.waitForResponse(request => request.url().endsWith('/analysis') && request.request().method() === 'POST',
    { timeout: 2 * model.timeoutMs + 15_000 });
  await page.getByRole('button', { name: 'Generate summary', exact: true }).click();
  const completed = await inference;
  assert.ok(completed.ok());
  const { analysis } = await completed.json();
  assert.equal(analysis.modelValidated, true, analysis.fallbackReason ?? 'The analysis must pass validation.');
  assert.equal(analysis.modelDigest, model.digest);
  assert.equal(analysis.cacheHit, false);
  await page.getByText(`Local AI · ${model.model}`, { exact: true }).waitFor();
  await assistant.scrollIntoViewIfNeeded();
  if (process.argv.includes('--screenshots')) {
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'assistant-live.png'), animations: 'disabled' });
  }
  console.log(`Genuine local browser generation accepted in ${analysis.latencyMs} ms using ${model.model}.`);
} finally {
  await browser?.close();
  await new Promise((done, reject) => app.close(error => error ? reject(error) : done()));
}
