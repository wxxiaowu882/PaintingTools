'use strict';
/**
 * geo 3:4 主图烤图验收：预览详情生成首张 → 1440×1920 → 有非黑像素 → 不串改 1:1 缓存。
 * ?slot=qa
 */
require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.resolve(__dirname, '../runs/tb-qianniu-publish');
fs.mkdirSync(OUT, { recursive: true });
const URL =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=geo&slot=qa';

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(180000);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);
  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1500);

  const ui = await page.evaluate(() => {
    const twin = document.querySelector('#mainBakePreviewPanel .mbp-twin[data-mbp-twin34="0"]');
    return {
      twin: !!twin,
      slot34: !!document.querySelector(
        '#stage .main-bake-slot[data-main-bake-kind="main34"][data-main-bake-slot="0"]'
      ),
      live34: !!document.querySelector(
        '#stage .main-view-canvas .main-slot[data-kind="main34"][data-key="0"]:not([data-sync])'
      ),
      slot11: !!document.querySelector(
        '#stage .main-bake-slot[data-main-bake-kind="main"][data-main-bake-slot="0"]'
      )
    };
  });
  console.log('[ui]', JSON.stringify(ui));

  const report = await page.evaluate(async () => {
    const before11 = MAIN_BAKE_CACHE[mainBakeId(currentId, 0, 'main')] || null;
    await mainBakeRunOne(0, 'main34');
    const id34 = mainBakeId(currentId, 0, 'main34');
    const url = MAIN_BAKE_CACHE[id34];
    if (!url) return { ok: false, err: 'no-cache-34' };
    const after11 = MAIN_BAKE_CACHE[mainBakeId(currentId, 0, 'main')] || null;
    const im = await new Promise((res, rej) => {
      const x = new Image();
      x.onload = () => res(x);
      x.onerror = rej;
      x.src = url;
    });
    const c = document.createElement('canvas');
    c.width = 60;
    c.height = 80;
    const ctx = c.getContext('2d');
    ctx.drawImage(im, 0, 0, im.naturalWidth, im.naturalHeight, 0, 0, 60, 80);
    const d = ctx.getImageData(0, 0, 60, 80).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i] + d[i + 1] + d[i + 2]) / 3 > 28) lit += 1;
    }
    const slotReady = !!document.querySelector(
      '.main-bake-slot[data-main-bake-kind="main34"].is-ready'
    );
    return {
      ok:
        im.naturalWidth === 1440 &&
        im.naturalHeight === 1920 &&
        lit > 200 &&
        slotReady &&
        before11 === after11,
      id: id34,
      w: im.naturalWidth,
      h: im.naturalHeight,
      lit: lit,
      slotReady: slotReady,
      m1Untouched: before11 === after11
    };
  });

  fs.writeFileSync(path.join(OUT, 'main34-bake-qa.json'), JSON.stringify({ ui, report }, null, 2));
  console.log(JSON.stringify(report, null, 2));

  await page.evaluate(() => {
    const el = document.querySelector('#mainBakePreviewPanel .mbp-twin[data-mbp-twin34="0"]');
    if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'main34-bake-twin.png'), fullPage: false });
  await browser.close();
  if (!report.ok) {
    console.error('[FAIL]');
    process.exit(1);
  }
  console.log('[OK]');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
