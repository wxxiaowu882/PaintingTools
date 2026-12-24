'use strict';
/**
 * 全量切图验收：抬高度 → 全部重生成 → 比例/覆盖率/规模无裁切
 * 只用 ?slot=qa，不碰主稿。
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(180000);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);

  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(2500);
  await page.click('#floatDockView [data-view="pc"]');
  await page.waitForTimeout(3500);

  const before = await page.evaluate(async () => {
    await bakeRefresh('geo');
    await new Promise((r) => setTimeout(r, 800));
    const longs = [...document.querySelectorAll('#detailFrame .detail img')]
      .filter((im) => im.naturalHeight > 2000)
      .map((im) => {
        const ir = im.getBoundingClientRect();
        const coverScale = Math.max(ir.width / im.naturalWidth, ir.height / im.naturalHeight);
        const scaledH = im.naturalHeight * coverScale;
        const cropLoss = Math.max(0, scaledH - ir.height);
        return {
          nh: im.naturalHeight,
          dispH: Math.round(ir.height),
          cropLossPx: Math.round(cropLoss),
          cropLossPct: +(cropLoss / scaledH * 100).toFixed(1)
        };
      });
    return {
      zoneN: (_bakeZonesCache || []).length,
      longs,
      status: (document.getElementById('bakeTwinStatus') || {}).textContent || ''
    };
  });

  console.log('[before]', JSON.stringify(before, null, 2));

  const run = await page.evaluate(async () => {
    const t0 = Date.now();
    await bakeRunAll();
    const zones = _bakeZonesCache || [];
    const reports = [];
    let ready = 0;
    let ratioFail = 0;
    let whiteFail = 0;
    for (const z of zones) {
      const url = BAKE_PREVIEW_CACHE[z.id];
      const slot = document.querySelector('[data-bake-slot="' + z.id + '"]');
      const img = slot && slot.querySelector('img');
      if (!url || !img || !img.naturalWidth) {
        reports.push({ id: z.id, issue: 'missing' });
        continue;
      }
      ready += 1;
      const sr = slot.getBoundingClientRect();
      const imgRatio = img.naturalWidth / img.naturalHeight;
      const slotRatio = sr.width / Math.max(1, sr.height);
      const ratioErr = Math.abs(imgRatio - slotRatio) / Math.max(slotRatio, 0.01);
      if (ratioErr > 0.04) {
        ratioFail += 1;
        reports.push({ id: z.id, issue: 'ratio', ratioErr: +ratioErr.toFixed(3) });
      }
      /* 抽样亮度 */
      const c = document.createElement('canvas');
      const tw = Math.min(160, img.naturalWidth);
      const th = Math.min(200, img.naturalHeight);
      c.width = tw;
      c.height = th;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, 0, 0, tw, th);
      const data = ctx.getImageData(0, 0, tw, th).data;
      let white = 0;
      const n = tw * th;
      for (let p = 0; p < data.length; p += 4) {
        if (data[p] > 245 && data[p + 1] > 245 && data[p + 2] > 245) white += 1;
      }
      const whiteRatio = white / n;
      if (whiteRatio > 0.45) {
        whiteFail += 1;
        reports.push({ id: z.id, issue: 'white', whiteRatio: +whiteRatio.toFixed(3) });
      }
    }

    const longs = [...document.querySelectorAll('#detailFrame .detail img')]
      .filter((im) => im.naturalHeight > 2000)
      .map((im) => {
        const ir = im.getBoundingClientRect();
        const coverScale = Math.max(ir.width / im.naturalWidth, ir.height / im.naturalHeight);
        const scaledH = im.naturalHeight * coverScale;
        const cropLoss = Math.max(0, scaledH - ir.height);
        return {
          nh: im.naturalHeight,
          dispH: Math.round(ir.height),
          cropLossPx: Math.round(cropLoss),
          cropLossPct: +(cropLoss / scaledH * 100).toFixed(1)
        };
      });

    return {
      ms: Date.now() - t0,
      zoneN: zones.length,
      ready,
      ratioFail,
      whiteFail,
      reports: reports.slice(0, 30),
      longs,
      status: (document.getElementById('bakeTwinStatus') || {}).textContent || '',
      splitN: zones.filter((z) => z.splitBase).length
    };
  });

  console.log('[after-run]', JSON.stringify(run, null, 2));

  /* 滚到规模切带截图 */
  await page.evaluate(() => {
    const z = (_bakeZonesCache || []).find((x) => String(x.id).indexOf('z038') >= 0) ||
      (_bakeZonesCache || []).find((x) => String(x.key).indexOf('scale') >= 0);
    const stage = document.querySelector('.stage');
    if (z && stage) stage.scrollTop = Math.max(0, z.bandTop - 40);
  });
  await page.waitForTimeout(500);
  await page.locator('.stage').screenshot({ path: path.join(OUT, 'qa-bake-full-scale.png') });

  /* 再点一次全部重新生成（详情未改也应稳定） */
  const rerun = await page.evaluate(async () => {
    const n0 = (_bakeZonesCache || []).length;
    await bakeRunAll();
    const n1 = (_bakeZonesCache || []).length;
    const ready = (_bakeZonesCache || []).filter((z) => BAKE_PREVIEW_CACHE[z.id]).length;
    return { n0, n1, ready, status: (document.getElementById('bakeTwinStatus') || {}).textContent || '' };
  });
  console.log('[rerun]', JSON.stringify(rerun, null, 2));

  const summary = {
    ok:
      run.ready === run.zoneN &&
      run.ratioFail === 0 &&
      (run.longs[0] ? run.longs[0].cropLossPct < 2 : true) &&
      rerun.ready === rerun.n1,
    before,
    run,
    rerun
  };
  fs.writeFileSync(path.join(OUT, 'qa-bake-full-regen.json'), JSON.stringify(summary, null, 2));
  console.log('[summary.ok]', summary.ok);
  await browser.close();
  if (!summary.ok) process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
