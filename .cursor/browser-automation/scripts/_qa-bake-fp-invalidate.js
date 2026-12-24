'use strict';
require('./_playwright-browsers-path');
const { chromium } = require('playwright');
const URL =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=geo&slot=qa';

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(4000);
  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(2000);
  await page.click('#floatDockView [data-view="pc"]');
  await page.waitForTimeout(2500);

  const r = await page.evaluate(async () => {
    await bakeRefresh('geo');
    const z = (_bakeZonesCache || [])[0];
    if (z) await bakeCaptureZone(z);
    const before = Object.keys(BAKE_PREVIEW_CACHE).length;
    const fp0 = _bakeContentFp;
    const slot = document.querySelector('[data-region-block="scale"] .pic-slot');
    if (slot) {
      slot.style.height = parseInt(slot.style.height || '100', 10) + 40 + 'px';
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    bakeRemeasureBands('geo');
    bakeMaybeInvalidateByContent('geo');
    const after = Object.keys(BAKE_PREVIEW_CACHE).length;
    return {
      before,
      after,
      fpChanged: fp0 !== _bakeContentFp,
      cleared: after < before
    };
  });
  console.log(JSON.stringify(r, null, 2));
  await browser.close();
  if (!r.cleared && !r.fpChanged) process.exit(2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
