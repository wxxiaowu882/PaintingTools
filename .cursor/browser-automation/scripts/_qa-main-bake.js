'use strict';
/**
 * 主图 1:1 烤图验收：生成首张 → 尺寸 1440 → 有非黑像素 → 截对照。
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.setDefaultTimeout(180000);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);

  await page.evaluate(() => {
    const el = document.querySelector('#stage .main-bake');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(500);

  const ui = await page.evaluate(() => ({
    toolbar: !!document.getElementById('mainBakeToolbar'),
    slots: document.querySelectorAll('#stage .main-bake-slot').length,
    view: !!document.querySelector('#stage .main-view-canvas .main-slot:not([data-sync])')
  }));
  console.log('[ui]', JSON.stringify(ui));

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
    return {
      ok: im.naturalWidth === 1440 && im.naturalHeight === 1440 && lit > 200,
      id: id,
      w: im.naturalWidth,
      h: im.naturalHeight,
      lit: lit,
      slotReady: !!document.querySelector('.main-bake-slot.is-ready')
    };
  });

  fs.writeFileSync(path.join(OUT, 'main-bake-qa.json'), JSON.stringify({ ui, report }, null, 2));
  console.log(JSON.stringify(report, null, 2));

  await page.screenshot({ path: path.join(OUT, 'main-bake-twin.png'), fullPage: false });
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
