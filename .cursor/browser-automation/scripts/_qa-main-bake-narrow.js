'use strict';
/**
 * 窄窗口下主图烤图双胞胎右列不得被裁切（应可横向滚出完整宽度）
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
  /* 故意窄于 560+560+gap，复现裁右列 */
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(4500);
  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1200);

  const report = await page.evaluate(async () => {
    const twin = document.querySelector('#mainBakePreviewPanel .mbp-twin[data-mbp-twin="0"]');
    const bake = twin && twin.querySelector('.main-bake-slot');
    const stage = document.querySelector('.stage');
    if (!twin || !bake || !stage) return { ok: false, err: 'missing' };
    twin.scrollIntoView({ block: 'start', inline: 'nearest' });
    /* 滚到最右，确认烤图右缘可进入视口 */
    stage.scrollLeft = stage.scrollWidth;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const br = bake.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const twinW = twin.getBoundingClientRect().width;
    const twinScrollW = twin.scrollWidth || twin.offsetWidth;
    const clippedRight = br.right > sr.right + 1;
    const twinTooNarrow = twinW < 1000; /* 560+560+gap ≈ 1134 */
    return {
      ok: !clippedRight && twinScrollW >= 1100 && !twinTooNarrow,
      twinW: Math.round(twinW),
      twinScrollW: Math.round(twinScrollW),
      bakeRight: Math.round(br.right),
      stageRight: Math.round(sr.right),
      stageScrollW: stage.scrollWidth,
      stageClientW: stage.clientWidth,
      clippedRight: clippedRight,
      twinTooNarrow: twinTooNarrow
    };
  });

  fs.writeFileSync(path.join(OUT, 'main-bake-narrow-qa.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await page.screenshot({ path: path.join(OUT, 'main-bake-narrow.png') });
  await browser.close();
  if (!report.ok) {
    console.error('[FAIL]');
    process.exit(1);
  }
  console.log('[PASS] narrow no clip');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
