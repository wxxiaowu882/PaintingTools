/**
 * 验收：进课后左上角顶栏带编号，长课名可换行
 * PORT=18080 PLAYWRIGHT_CHANNEL=msedge node scripts/qa-solid-top-title-wrap.js
 */
require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = process.env.PORT || '18080';
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const outDir = path.join(__dirname, '..', 'runs', 'qa-solid-top-title-wrap');

async function waitList(page) {
  await page.waitForFunction(() => {
    const loader = document.getElementById('scene-loader');
    const modal = document.getElementById('scene-grid-modal');
    const loaderGone = !loader || loader.style.display === 'none' || getComputedStyle(loader).display === 'none';
    const modalOn = modal && (modal.style.display === 'flex' || getComputedStyle(modal).display === 'flex');
    return loaderGone && modalOn && document.querySelectorAll('#scene-grid-container .scene-item').length > 0;
  }, null, { timeout: 120000 });
}

async function waitInScene(page) {
  await page.waitForFunction(() => {
    const loader = document.getElementById('scene-loader');
    const modal = document.getElementById('scene-grid-modal');
    const modalOff = !modal || modal.style.display === 'none';
    const loaderGone = !loader || loader.style.display === 'none' || Number(loader.style.opacity || '1') < 0.08;
    return modalOff && Number(window.currentSceneIndex) >= 0 && !window.isLoadingScene && loaderGone;
  }, null, { timeout: 240000 });
  await page.waitForTimeout(800);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  // 窄屏更容易逼出换行
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(120000);
  const out = { ok: false };

  await page.goto(`${BASE}/Solid?sandbox=geometry`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitList(page);
  const idx = await page.evaluate(() => {
    const scenes = window.customScenes || [];
    return scenes.findIndex((s) => s && /冷暖光平衡/.test(String(s.name || '')));
  });
  if (idx < 0) throw new Error('scene not found');
  await page.evaluate((i) => { if (typeof window.switchScene === 'function') window.switchScene(i); }, idx);
  await waitInScene(page);

  out.metrics = await page.evaluate(() => {
    const el = document.getElementById('scene-trigger-top');
    const btn = document.getElementById('top-left-scene-btn');
    const cs = el ? getComputedStyle(el) : null;
    const text = el ? String(el.innerText || '') : '';
    const sc = (window.customScenes || [])[window.currentSceneIndex] || window.currentSceneData;
    return {
      text,
      hasDot: text.includes('·'),
      startsWithDigit: /^\d/.test(text.trim()),
      whiteSpace: cs ? cs.whiteSpace : null,
      btnHeight: btn ? btn.getBoundingClientRect().height : null,
      lineCount: el ? Math.round(el.getBoundingClientRect().height / (parseFloat(cs.lineHeight) || 16)) : null,
      uid: sc && sc.uid,
      name: sc && sc.name
    };
  });

  const shot = path.join(outDir, '01-top-title.png');
  await page.screenshot({ path: shot, fullPage: false });
  out.shot = shot;
  out.ok = !!(out.metrics.startsWithDigit || out.metrics.hasDot) && out.metrics.whiteSpace === 'normal';

  await browser.close();
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
