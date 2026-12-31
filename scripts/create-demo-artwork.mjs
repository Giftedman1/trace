import fs from 'node:fs';
import { chromium } from 'playwright-core';

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.TRACE_BROWSER_EXECUTABLE || (process.platform === 'win32' && fs.existsSync(edge) ? edge : undefined);
const browser = await chromium.launch({ executablePath });
const shot = process.argv[2] ?? 'docs/screenshots/overview.png';
const app = `data:image/png;base64,${fs.readFileSync(shot).toString('base64')}`;
fs.mkdirSync('docs/media', { recursive: true });
try {
  for (const { height, name, demo } of [
    { height: 720, name: 'trace-demo-thumbnail.png', demo: true },
    { height: 640, name: 'trace-social-preview.png', demo: false },
  ]) {
    const page = await browser.newPage({ viewport: { width: 1280, height }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>TRACE</title>
      <style>
      *{box-sizing:border-box}body{margin:0;background:#102b28;color:#f4fbf8;font-family:'Segoe UI',Arial,sans-serif}
      main{height:${height}px;display:grid;grid-template-columns:455px 1fr;align-items:center;gap:26px;padding:48px}
      .mark{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:11px;background:#a2e8cf;color:#104438;margin-right:13px}
      .mark i{display:block;width:20px;height:16px;border:2px solid currentColor;border-radius:4px;transform:translate(-2px,-2px)}
      .mark i:after{content:'';display:block;width:16px;height:12px;border:2px solid currentColor;border-radius:4px;transform:translate(5px,5px)}
      .brand{display:flex;align-items:center;font-weight:750;letter-spacing:.115em;font-size:27px;color:#ddf5ed}
      h1{font-size:51px;line-height:1.04;letter-spacing:-.047em;margin:28px 0 19px;max-width:425px}
      p{font-size:23px;line-height:1.38;color:#b6d9d0;max-width:375px;margin:0}
      figure{position:relative;margin:0;overflow:hidden;border:1px solid #7da999;border-radius:16px;background:#f5f7f6;box-shadow:0 22px 48px #06141688}
      img{width:100%;display:block} .cta{margin-top:28px;display:inline-flex;align-items:center;gap:12px;color:#123c31;background:#b3efd8;border-radius:9px;padding:12px 17px;font-weight:700;font-size:18px}
      .play{width:0;height:0;border-left:11px solid #123c31;border-top:7px solid transparent;border-bottom:7px solid transparent}
      footer{position:absolute;bottom:26px;right:48px;color:#b6d9d0;font-size:14px}
      </style><main><div><div class="brand"><span class="mark" aria-hidden="true"><i></i></span>TRACE</div>
      <h1>AI-assisted payment reconciliation</h1><p>Investigation decision support for humanitarian programmes.</p>
      ${demo ? '<span class="cta"><span class="play" aria-hidden="true"></span>Watch the product demo</span>' : ''}
      </div><figure><img src="${app}" alt="TRACE synthetic programme financial overview"></figure>
      </main><footer>Actual TRACE workspace · synthetic data</footer></html>`);
    await page.locator('img').evaluate(node => node.decode());
    await page.screenshot({ path: `docs/media/${name}` });
    await page.close();
  }
} finally {
  await browser.close();
}
