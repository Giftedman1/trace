import assert from 'node:assert/strict';
import fs from 'node:fs';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createTraceServer } from '../backend/server.mjs';
import { providerStatus } from '../intelligence/index.mjs';

const out = resolve(process.argv[2] ?? 'data/runtime/trace-demo');
const screens = resolve('docs/screenshots');
const ffmpeg = process.env.TRACE_FFMPEG || 'ffmpeg';
const settings = { ...process.env, AI_ENABLED: 'true', AI_PROVIDER: 'ollama', AI_ALLOW_CLOUD: 'false' };
const width = 1920;
const height = 1080;
const scale = { width, height };
fs.mkdirSync(out, { recursive: true });
const framesDir = fs.mkdtempSync(resolve(out, 'capture-'));
const model = await providerStatus(settings);
assert.equal(model.status, 'ready', 'Start the local Ollama model before recording.');
assert.equal(model.model, 'qwen2.5:1.5b');
assert.ok(fs.existsSync('frontend/out/index.html'), 'Run npm run build first.');
const results = JSON.parse(fs.readFileSync('evaluation/human-review/results.json'));
const percent = score => (100 * score / results.maximumPerSystem).toFixed(2);
const server = createTraceServer({ database: ':memory:', demoSize: 420, demoEnabled: true, frontendDir: resolve('frontend/out'), aiEnv: settings });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE || (process.platform === 'win32' && fs.existsSync(edge) ? edge : undefined);
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: scale, deviceScaleFactor: 1, reducedMotion: 'reduce' });
page.setDefaultTimeout(20_000);
let started;
let lastFrame = -100;
const frames = [];
const captions = [];
let inferenceRecord;

const heading = name => page.getByRole('heading', { name, exact: true }).first();
const button = name => page.getByRole('button', { name, exact: true }).first();
const clock = () => performance.now() - started;

async function click(locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 });
  await delay(160);
  await locator.click();
}

async function go(name) {
  await click(page.getByRole('navigation').getByRole('link', { name, exact: true }).first());
  await heading(name).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function focus(locator, offset = 140) {
  await locator.evaluate((node, y) => window.scrollBy({ top: node.getBoundingClientRect().top - y, behavior: 'smooth' }), offset);
  await delay(550);
}

async function caption(chapter, text) {
  captions.push({ start: clock(), chapter, text });
  await page.evaluate(({ chapter, text }) => {
    document.getElementById('film-chapter').textContent = chapter;
    document.getElementById('film-caption').textContent = text;
  }, { chapter, text });
}

async function fillCard(html) {
  await page.evaluate(html => {
    const card = document.getElementById('film-card');
    card.innerHTML = html;
    card.hidden = !html;
  }, html);
}

async function section(targetSeconds, action) {
  const mark = clock();
  await action();
  await delay(Math.max(0, 1000 * targetSeconds - (clock() - mark)));
}

async function camera(enabled) {
  await page.evaluate(show => {
    document.documentElement.classList.toggle('film-overlays-off', !show);
  }, enabled);
}

async function screenshot(name) {
  await camera(false);
  await page.screenshot({ path: resolve(screens, name), animations: 'disabled' });
  await camera(true);
}

async function upload(kind, file) {
  await page.getByLabel('Data source type').selectOption(kind);
  await page.getByLabel('Select CSV or XLSX file').setInputFiles(resolve('data/templates', file));
  await click(button('Preview import'));
  await heading('Import preview').waitFor();
  await click(button('Confirm import'));
  await page.getByRole('status').filter({ hasText: /Imported \d+ records/ }).waitFor();
}

function srtTime(ms) {
  const value = Math.max(0, Math.round(ms));
  const p = (n, width = 2) => String(n).padStart(width, '0');
  return `${p(Math.floor(value / 3600000))}:${p(Math.floor(value / 60000) % 60)}:${p(Math.floor(value / 1000) % 60)},${p(value % 1000, 3)}`;
}

try {
  await page.goto(base);
  await button('Enter demo').click();
  await heading('Overview').waitFor();
  await page.getByText('Approved disbursement', { exact: false }).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: `
    .film { font-family: 'Segoe UI', Arial, sans-serif; position:fixed; z-index:2147483645; pointer-events:none; }
    #film-card { inset:0; display:grid; align-content:center; padding:145px 155px; box-sizing:border-box; background:linear-gradient(105deg,#091f20 8%,#0b2729f5 47%,#0b2729d0); color:#f4fbf9; }
    #film-card[hidden],.film-overlays-off .film { display:none !important; }
    #film-card small,#film-chapter { color:#8fe1c5; font-weight:700; font-size:23px; letter-spacing:.15em; text-transform:uppercase; }
    #film-card h1 { color:#f4fbf9; font-size:81px; line-height:1.04; letter-spacing:-.045em; max-width:1430px; margin:17px 0 25px; font-weight:720; }
    #film-card p { font-size:35px; line-height:1.43; margin:8px 0; color:#c9e4df; max-width:1300px; }
    #film-card strong { color:white; }
    #film-card .results { display:grid; grid-template-columns: 1fr 1fr; gap:55px; width:1200px; margin:20px 0; }
    #film-card .results div { border:1px solid #7ad5b373; border-radius:15px; padding:24px; }
    #film-card .results strong { display:block; font-size:60px; line-height:1.2; }
    #film-card .results span { font-size:26px; color:#c9e4df; }
    #film-lower { bottom:32px; left:285px; max-width:1190px; padding:15px 26px 19px; background:#102c2bee; color:white; border:1px solid #4e8274; border-radius:13px; box-shadow:0 9px 30px #05191333; z-index:2147483646; }
    #film-chapter { font-size:16px; display:block; margin-bottom:5px; }
    #film-caption { font-size:26px; line-height:1.24; }
    #film-pointer { width:20px; height:20px; border-radius:50%; background:#064c40; border:3px solid #a3f3d2; box-shadow:0 0 0 2px #163b3677; transform:translate(-50%,-50%); z-index:2147483647; }
    html { zoom:1.15; }
  ` });
  await page.evaluate(() => {
    const add = (id, content) => {
      const element = document.createElement('div');
      element.id = id; element.className = 'film'; element.setAttribute('aria-hidden', 'true');
      element.innerHTML = content; document.body.append(element); return element;
    };
    add('film-card', '').hidden = true;
    add('film-lower', '<b id="film-chapter"></b><span id="film-caption"></span>');
    const pointer = add('film-pointer', '');
    pointer.hidden = true;
    document.addEventListener('mousemove', event => {
      pointer.hidden = false;
      pointer.style.left = `${event.clientX}px`;
      pointer.style.top = `${event.clientY}px`;
    });
  });
  await fillCard('<small>TRACE · PRODUCT DEMONSTRATION</small><h1>AI-assisted payment reconciliation<br>for humanitarian programmes</h1><p>Connect payment approvals, provider records and investigation evidence in one auditable workspace.</p>');
  started = performance.now();
  await page.screencast.start({ quality: 92, fps: 30, size: scale, onFrame: ({ data }) => {
    const t = clock();
    if (t - lastFrame < 31) return;
    const name = `frame-${String(frames.length).padStart(5, '0')}.jpg`;
    fs.writeFileSync(resolve(framesDir, name), data);
    frames.push({ name, t });
    lastFrame = t;
  } });

  await section(12, async () => {
    await caption('01 · The problem', 'A provider export and an approved payment list can disagree. TRACE helps investigators trace the difference.');
  });
  await section(20, async () => {
    await fillCard('');
    await caption('02 · Financial overview', 'Synthetic programme · Compare approved and confirmed disbursements, reconciliation rate and unresolved exposure.');
    await camera(false);
    await page.screenshot({ path: resolve(out, 'dashboard.png'), animations: 'disabled' });
    await camera(true);
    await delay(10500);
    await caption('02 · Financial overview', 'Prioritise open cases by exposure and available evidence. A difference calls for review before any conclusion about loss.');
    await focus(heading('Highest-priority investigations'), 390);
  });
  await section(22, async () => {
    await go('Data Sources');
    await caption('03 · Ingest and reconcile', 'Preview a synthetic CSV, validate its rows and confirm the import separately.');
    await page.getByLabel('Data source type').selectOption('beneficiaries');
    await page.getByLabel('Select CSV or XLSX file').setInputFiles(resolve('data/templates/demo-beneficiaries.csv'));
    await click(button('Preview import'));
    await heading('Import preview').waitFor();
    await focus(heading('Import preview'), 185);
    await delay(3000);
    await click(button('Confirm import'));
    await page.getByRole('status').filter({ hasText: /Imported \d+ records/ }).waitFor();
    await upload('approvals', 'demo-approvals.csv');
    await upload('transactions', 'demo-transactions.csv');
    await go('Reconciliation');
    await caption('03 · Ingest and reconcile', 'Run the reconciliation engine to refresh match counts and create investigation cases for exceptions.');
    await click(button('Run reconciliation'));
    await page.getByRole('status').filter({ hasText: 'Reconciliation complete' }).waitFor();
  });
  await section(22, async () => {
    await go('Investigations');
    await caption('04 · Investigate a discrepancy', 'Filter the queue to underpayments, then open a seeded synthetic case to inspect the calculation and evidence.');
    await page.getByLabel('Category', { exact: true }).selectOption('UNDERPAYMENT');
    const response = await page.request.get(`${base}/api/cases?category=UNDERPAYMENT`);
    const { items } = await response.json();
    const record = items.find(item => !item.id.includes('TRAIN-') && item.status === 'Open');
    assert.ok(record);
    const link = page.getByRole('link', { name: record.id, exact: true });
    await link.waitFor();
    await screenshot('investigation-queue.png');
    await delay(2400);
    await click(link);
    await heading(record.id).waitFor();
    await heading('Calculation breakdown').waitFor();
    await caption('04 · Investigate a discrepancy', 'The case separates approved, confirmed and outstanding amounts and links them to source records.');
    const provider = page.locator('.evidence-group').filter({ has: page.getByRole('heading', { name: /^Provider transactions/ }) }).locator('summary').first();
    await click(provider);
    await delay(2500);
    await focus(heading('AI Investigation Assistant'), 160);
  });
  await section(34, async () => {
    await caption('05 · Local Qwen inference', 'Generate guidance with locally running Qwen2.5 through Ollama. The model selects observations and verification steps from the case evidence.');
    const received = page.waitForResponse(r => r.url().endsWith('/analysis') && r.request().method() === 'POST', { timeout: 255000 });
    await click(button('Generate summary'));
    const { analysis } = await (await received).json();
    assert.ok(analysis.modelValidated && !analysis.cacheHit, 'The recording requires genuine validated live inference.');
    assert.equal(analysis.modelDigest, model.digest);
    await page.getByText(`Local AI · ${model.model}`, { exact: true }).waitFor();
    inferenceRecord = { model: model.model, digest: model.digest, latencyMs: analysis.latencyMs, mode: analysis.mode, validated: true, cached: false };
    await focus(heading('AI Investigation Assistant'), 125);
    await caption('05 · Local Qwen inference', `Validated local response · ${(analysis.latencyMs / 1000).toFixed(1)} seconds. TRACE renders the financial facts from verified records.`);
    await delay(3800);
    await focus(heading('Verification steps'), 225);
    const policy = page.locator('.assessment details').first();
    if (await policy.count()) await click(policy.locator('summary'));
    await caption('05 · Local Qwen inference', 'Read the cited policy and verification steps. An investigator reviews the available evidence and decides what to do next.');
  });
  await section(24, async () => {
    await caption('06 · Record the human decision', 'Record what was verified and a case outcome. TRACE preserves the note and the action in the audit history.');
    const note = page.getByLabel('Investigator note', { exact: true });
    await focus(note, 315);
    await note.fill('Checked the synthetic provider export and approval. Request the settlement confirmation before closing.');
    await click(button('Save note'));
    await page.getByRole('status').filter({ hasText: 'Investigator note saved.' }).waitFor();
    await page.getByLabel('Action', { exact: true }).selectOption('status');
    await page.getByLabel('New status').selectOption({ label: 'Awaiting evidence' });
    await page.getByLabel('Resolution or status note').fill('Waiting for the synthetic provider settlement confirmation.');
    await click(button('Update status'));
    await page.getByRole('status').filter({ hasText: 'Case updated.' }).waitFor();
    await go('Audit Log');
    await page.getByText('case.status', { exact: true }).first().waitFor();
    await delay(3600);
    await go('Reports');
    await page.getByRole('link', { name: 'Download CSV' }).waitFor();
    await screenshot('reporting.png');
    await caption('06 · Record the human decision', 'Export the filtered reconciliation report as CSV, XLSX or print-ready HTML.');
  });
  await section(23, async () => {
    await go('AI Evaluation');
    await heading('Local model evaluation').waitFor();
    await caption('07 · What the evaluation found', 'AI-assisted, human-reviewed comparison on synthetic cases. Preference and numerical ratings were recorded separately.');
    await fillCard(`<small>TRACE · BLINDED INVESTIGATION REVIEW</small><h1>${results.cases} synthetic cases · ${results.responses} responses</h1><p>${results.criterionScores} criterion ratings</p><div class="results"><div><span>Deterministic rules</span><strong>${percent(results.overall.A)}%</strong></div><div><span>Local Qwen system</span><strong>${percent(results.overall.C)}%</strong></div></div><p><strong>${results.preferences.C}/${results.cases}</strong> preferences for the local system. Rules scored higher in actionability and completeness.</p>`);
    await delay(12500);
    await caption('07 · What the evaluation found', 'The comparison measured these two configured systems on synthetic cases. Field performance remains untested.');
  });
  await section(15, async () => {
    await fillCard('');
    await go('Overview');
    await caption('08 · TRACE', 'Evidence-based payment reconciliation. AI-assisted investigation. Human-controlled decisions.');
    await delay(4100);
    await fillCard('<small>TRACE · EXPLORE THE PROJECT</small><h1>Evidence for each payment decision</h1><p>Reconcile records. Inspect discrepancies. Document the investigation.</p><p><strong>github.com/Giftedman1/trace</strong></p>');
  });
  const end = clock();
  await page.screencast.stop();
  assert.ok(frames.length > 40 && inferenceRecord, 'The capture must contain real application activity and a validated local response.');
  const begin = frames[0].t;
  const concat = frames.flatMap((frame, i) => [
    `file '${frame.name}'`,
    `duration ${(Math.max(30, (frames[i + 1]?.t ?? end) - frame.t) / 1000).toFixed(4)}`,
  ]);
  concat.push(`file '${frames.at(-1).name}'`);
  fs.writeFileSync(resolve(framesDir, 'frames.ffconcat'), `ffconcat version 1.0\n${concat.join('\n')}\n`);
  const subs = captions.map((item, i) =>
    `${i + 1}\n${srtTime(item.start - begin)} --> ${srtTime((captions[i + 1]?.start ?? end) - begin)}\n${item.text}\n`);
  fs.writeFileSync(resolve(out, 'trace-demo.srt'), subs.join('\n'));
  fs.writeFileSync(resolve(out, 'capture.json'), JSON.stringify({ ...inferenceRecord, frames: frames.length }, null, 2));
  const mp4 = resolve(out, 'trace-demo.mp4');
  const encoded = spawnSync(ffmpeg, ['-nostdin', '-y', '-hide_banner', '-loglevel', 'warning', '-f', 'concat', '-safe', '0',
    '-i', 'frames.ffconcat', '-an', '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p',
    '-c:v', 'libx264', '-threads', '4', '-preset', 'fast', '-crf', '19', '-movflags', '+faststart', mp4],
  { cwd: framesDir, stdio: 'inherit', windowsHide: true });
  assert.equal(encoded.status, 0, encoded.error?.message ?? 'MP4 encoding failed.');
  console.log(`Recorded ${frames.length} frames and wrote ${mp4}`);
} finally {
  await browser.close();
  await new Promise((done, reject) => server.close(error => error ? reject(error) : done()));
}
