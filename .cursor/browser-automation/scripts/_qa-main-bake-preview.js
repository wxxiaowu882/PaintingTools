'use strict';
/**
 * 1B：主图烤图在「预览详情」验收（?slot=qa）
 * - 编辑态无主图烤图列
 * - 预览态可见 #mainBakePreviewPanel，可生成 geo-m1-0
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

  const editUi = await page.evaluate(() => {
    const boardBake = document.querySelectorAll('.main-board:not(.main-bake-preview) .main-bake-slot').length;
    const previewPanel = document.getElementById('mainBakePreviewPanel');
    const previewVisible = !!(previewPanel && getComputedStyle(previewPanel).display !== 'none');
    return {
      boardBakeSlots: boardBake,
      previewExists: !!previewPanel,
      previewVisibleEdit: previewVisible,
      bodyPreview: document.body.classList.contains('preview-detail')
    };
  });
  console.log('[edit]', JSON.stringify(editUi));

  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1200);

  const prevUi = await page.evaluate(() => {
    const panel = document.getElementById('mainBakePreviewPanel');
    const cs = panel ? getComputedStyle(panel) : null;
    const twins = document.querySelectorAll('#mainBakePreviewPanel .mbp-twin[data-mbp-twin]');
    const src0 = document.querySelector(
      '#mainBakePreviewPanel .mbp-twin[data-mbp-twin="0"] .mbp-src .main-slot[data-kind="main"]'
    );
    return {
      bodyPreview: document.body.classList.contains('preview-detail'),
      previewDisplay: cs ? cs.display : null,
      twins: twins.length,
      slots: document.querySelectorAll('#mainBakePreviewPanel .main-bake-slot').length,
      toolbar: !!document.querySelector('#mainBakePreviewPanel #mainBakeToolbar'),
      src0HasImg: !!(src0 && src0.classList.contains('has-img')),
      src0W: src0 ? src0.clientWidth : 0,
      m34Twins: document.querySelectorAll('#mainBakePreviewPanel .mbp-twin[data-mbp-twin34]').length
    };
  });
  console.log('[preview]', JSON.stringify(prevUi));

  await page.evaluate(() => {
    const el = document.getElementById('mainBakePreviewPanel');
    if (el) el.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(400);

  const report = await page.evaluate(async () => {
    await mainBakeRunOne(0);
    const id = mainBakeId(currentId, 0);
    const url = MAIN_BAKE_CACHE[id];
    if (!url) return { ok: false, err: 'no-cache' };
    const im = await new Promise((res, rej) => {
      const x = new Image();
      x.onload = () => res(x);
      x.onerror = rej;
      x.src = url;
    });
    const c = document.createElement('canvas');
    c.width = 80;
    c.height = 80;
    const ctx = c.getContext('2d');
    ctx.drawImage(im, 0, 0, im.naturalWidth, im.naturalHeight, 0, 0, 80, 80);
    const d = ctx.getImageData(0, 0, 80, 80).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      if ((d[i] + d[i + 1] + d[i + 2]) / 3 > 28) lit += 1;
    }
    const slotReady = !!document.querySelector('#mainBakePreviewPanel .main-bake-slot.is-ready');
    return {
      ok: im.naturalWidth === 1440 && im.naturalHeight === 1440 && lit > 200 && slotReady,
      id: id,
      w: im.naturalWidth,
      h: im.naturalHeight,
      lit: lit,
      slotReady: slotReady
    };
  });
  console.log('[bake]', JSON.stringify(report));

  fs.writeFileSync(
    path.join(OUT, 'main-bake-preview-qa.json'),
    JSON.stringify({ editUi, prevUi, report }, null, 2)
  );
  await page.screenshot({ path: path.join(OUT, 'main-bake-preview.png'), fullPage: false });

  await browser.close();

  const ok =
    editUi.boardBakeSlots === 0 &&
    editUi.previewExists &&
    !editUi.previewVisibleEdit &&
    prevUi.bodyPreview &&
    prevUi.previewDisplay === 'block' &&
    prevUi.twins === 5 &&
    prevUi.slots === 5 &&
    prevUi.toolbar &&
    prevUi.src0HasImg &&
    prevUi.src0W >= 500 &&
    prevUi.m34Twins === 5 &&
    report.ok;

  if (!ok) {
    console.error('[FAIL]');
    process.exit(1);
  }
  console.log('[PASS] main-bake-preview 1B');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
