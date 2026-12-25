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
  const context = await browser.newContext({
    viewport: { width: 1680, height: 1100 },
    deviceScaleFactor: 2
  });
  const page = await context.newPage();
  const url =
    'http://127.0.0.1:18080/' +
    encodeURI(
      '自用工具文件_不部署/设计方案确认/淘宝店铺装修_深色画室_高规格_2026-11-06.html'
    ) +
    '?v=gap-fix';
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: '电脑', exact: true }).first().click();
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    if (window.TbShopHomeBake && typeof window.TbShopHomeBake.refresh === 'function') {
      return window.TbShopHomeBake.refresh();
    }
    return null;
  });
  await page.waitForTimeout(1600);

  const metrics = await page.evaluate(() => {
    const desk = document.getElementById('desk');
    const col = document.getElementById('homeBakeCol');
    const hero = document.querySelector('#desk [data-home-bake-key="hero"]');
    const studio = document.querySelector('#desk [data-home-bake-key="zoneStudio"]');
    const heroSlot = document.querySelector('[data-home-bake-slot="home-p-z001"]');
    const studioSlot = document.querySelector('[data-home-bake-slot="home-p-z002"]');
    if (!desk || !col || !hero || !studio || !heroSlot || !studioSlot) {
      return {
        error: 'missing',
        desk: !!desk,
        col: !!col,
        hero: !!hero,
        studio: !!studio,
        heroSlot: !!heroSlot,
        studioSlot: !!studioSlot
      };
    }
    const hr = hero.getBoundingClientRect();
    const sr = studio.getBoundingClientRect();
    const hs = heroSlot.getBoundingClientRect();
    const ss = studioSlot.getBoundingClientRect();
    const dr = desk.getBoundingClientRect();
    const cr = col.getBoundingClientRect();
    return {
      leftGap: +(sr.top - hr.bottom).toFixed(2),
      twinGap: +(ss.top - hs.bottom).toFixed(2),
      heroH: +hr.height.toFixed(2),
      heroSlotH: +hs.height.toFixed(2),
      dyShell: +(dr.top - cr.top).toFixed(2),
      dyHero: +(hr.top - hs.top).toFixed(2)
    };
  });
  console.log(JSON.stringify(metrics, null, 2));

  const clip = await page.evaluate(() => {
    const hero = document.querySelector('#desk [data-home-bake-key="hero"]');
    const studio = document.querySelector('#desk [data-home-bake-key="zoneStudio"]');
    const desk = document.getElementById('desk');
    const twin = document.getElementById('homeBakeTwin');
    const a = desk.getBoundingClientRect();
    const b = twin.getBoundingClientRect();
    const h = hero.getBoundingClientRect();
    const s = studio.getBoundingClientRect();
    const top = h.bottom - 80;
    const bottom = s.top + 80;
    return {
      x: Math.max(0, a.left - 8),
      y: Math.max(0, top),
      width: Math.min(1600, b.right - a.left + 16),
      height: Math.max(120, bottom - top)
    };
  });
  await page.screenshot({
    path: path.join(outDir, 'pc-hero-studio-gap.png'),
    clip: clip
  });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
