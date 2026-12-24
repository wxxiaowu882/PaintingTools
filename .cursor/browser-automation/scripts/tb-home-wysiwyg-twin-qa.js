'use strict';

require('./_playwright-browsers-path');
const { chromium } = require('@playwright/test');
const path = require('path');
const fs = require('fs');

const outDir = path.join(__dirname, '..', 'runs', 'home-wysiwyg-qa');
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const side = process.env.HOME_BAKE_QA_SIDE === 'pc' ? 'pc' : 'phone';
  const shellSel = side === 'pc' ? '#desk' : '#phone';
  const modeLabel = side === 'pc' ? '电脑' : '手机';
  const zoneId =
    process.env.HOME_BAKE_QA_ZONE || (side === 'pc' ? 'home-p-z004' : 'home-m-z004');

  const context = await browser.newContext({
    viewport: { width: side === 'pc' ? 1680 : 1400, height: 1100 },
    deviceScaleFactor: 2
  });
  const page = await context.newPage();
  const url =
    'http://127.0.0.1:18080/' +
    encodeURI(
      '自用工具文件_不部署/设计方案确认/淘宝店铺装修_深色画室_高规格_2026-11-06.html'
    ) +
    '?v=qa-twin';
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(1200);
  const modeBtn = page.getByRole('button', { name: modeLabel, exact: true }).first();
  if (await modeBtn.count()) await modeBtn.click();
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    if (window.TbShopHomeBake && typeof window.TbShopHomeBake.refresh === 'function') {
      return window.TbShopHomeBake.refresh();
    }
    return null;
  });
  await page.waitForTimeout(1800);

  await page.evaluate(
    ({ shell, zid }) => {
      const z = document.querySelector(shell + ' [data-home-bake-id="' + zid + '"]');
      if (z) z.scrollIntoView({ block: 'center' });
      const s = document.querySelector('[data-home-bake-slot="' + zid + '"]');
      if (s) s.scrollIntoView({ block: 'center' });
    },
    { shell: shellSel, zid: zoneId }
  );
  await page.waitForTimeout(400);

  const leftZ = page.locator(shellSel + ' [data-home-bake-id="' + zoneId + '"]');
  const rightZ = page.locator('[data-home-bake-slot="' + zoneId + '"]');
  if (await leftZ.count()) {
    await leftZ.screenshot({ path: path.join(outDir, 'left-' + zoneId + '.png') });
  }
  if (await rightZ.count()) {
    await rightZ.screenshot({ path: path.join(outDir, 'right-' + zoneId + '.png') });
  }

  const pair = await page.evaluate(
    ({ shell, zid }) => {
      const L = document.querySelector(shell + ' [data-home-bake-id="' + zid + '"]');
      const R = document.querySelector('[data-home-bake-slot="' + zid + '"]');
      if (!L || !R) return null;
      const a = L.getBoundingClientRect();
      const b = R.getBoundingClientRect();
      const left = Math.min(a.left, b.left) - 8;
      const top = Math.min(a.top, b.top) - 8;
      const right = Math.max(a.right, b.right) + 8;
      const bottom = Math.max(a.bottom, b.bottom) + 8;
      return {
        x: Math.max(0, left),
        y: Math.max(0, top),
        width: right - left,
        height: bottom - top
      };
    },
    { shell: shellSel, zid: zoneId }
  );
  if (pair && pair.width > 20 && pair.height > 20) {
    await page.screenshot({
      path: path.join(outDir, 'pair-' + zoneId + '.png'),
      clip: pair
    });
  }

  const status = await page.locator('#homeBakeStatus').textContent().catch(() => '');
  const ready = await page.locator('.home-bake-slot.is-ready').count();
  console.log(JSON.stringify({ status, ready, zoneId, pair: !!pair, outDir }));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
