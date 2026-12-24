'use strict';
/**
 * 进出预览后主图标题/角标字号与位置不得被改坏。
 * 只用 ?slot=qa。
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

function snap(page, name) {
  return page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);

  /* 滚到主图可见 */
  await page.evaluate(() => {
    const el = document.querySelector('#stage .main-slot:not([data-sync]) .t');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(600);

  const before = await page.evaluate(() => {
    const slot = document.querySelector('#stage .main-slot:not([data-sync])');
    const t = slot && slot.querySelector('.t');
    const b = slot && slot.querySelector('.t-badge');
    return {
      titleFs: t ? t.style.fontSize || getComputedStyle(t).fontSize : null,
      titleText: t ? (t.textContent || '').trim().slice(0, 40) : null,
      badgeFs: b ? b.style.fontSize || getComputedStyle(b).fontSize : null,
      badgeLeft: b ? b.style.left : null,
      slotW: slot ? slot.clientWidth : 0,
      copyW: slot && slot.querySelector('.copy') ? slot.querySelector('.copy').clientWidth : 0
    };
  });
  await snap(page, 'main-title-before-preview.png');

  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1500);
  const during = await page.evaluate(() => {
    const slot = document.querySelector('#stage .main-slot:not([data-sync])');
    const t = slot && slot.querySelector('.t');
    const b = slot && slot.querySelector('.t-badge');
    return {
      previewOn: document.body.classList.contains('preview-detail'),
      titleFs: t ? t.style.fontSize || getComputedStyle(t).fontSize : null,
      badgeFs: b ? b.style.fontSize || getComputedStyle(b).fontSize : null,
      badgeLeft: b ? b.style.left : null,
      slotW: slot ? slot.clientWidth : 0,
      copyW: slot && slot.querySelector('.copy') ? slot.querySelector('.copy').clientWidth : 0
    };
  });

  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const el = document.querySelector('#stage .main-slot:not([data-sync]) .t');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(400);

  const after = await page.evaluate(() => {
    const slot = document.querySelector('#stage .main-slot:not([data-sync])');
    const t = slot && slot.querySelector('.t');
    const b = slot && slot.querySelector('.t-badge');
    return {
      titleFs: t ? t.style.fontSize || getComputedStyle(t).fontSize : null,
      badgeFs: b ? b.style.fontSize || getComputedStyle(b).fontSize : null,
      badgeLeft: b ? b.style.left : null,
      slotW: slot ? slot.clientWidth : 0,
      copyW: slot && slot.querySelector('.copy') ? slot.querySelector('.copy').clientWidth : 0
    };
  });
  await snap(page, 'main-title-after-preview-exit.png');

  const parsePx = (s) => parseFloat(String(s || '').replace('px', '')) || 0;
  const beforeFs = parsePx(before.titleFs);
  const afterFs = parsePx(after.titleFs);
  const duringFs = parsePx(during.titleFs);
  const fsDelta = Math.abs(afterFs - beforeFs) / Math.max(beforeFs, 1);
  const badgeDelta = Math.abs(parsePx(after.badgeLeft) - parsePx(before.badgeLeft));

  const report = {
    before,
    during,
    after,
    fsDelta: +fsDelta.toFixed(4),
    badgeLeftDeltaPx: +badgeDelta.toFixed(1),
    /* 进预览时宽应≈0；字号不得被压成很小 */
    duringShrunk: during.slotW < 40 && duringFs > 0 && duringFs < beforeFs * 0.5,
    ok: fsDelta <= 0.08 && badgeDelta <= 24 && !(during.slotW < 40 && duringFs < beforeFs * 0.5)
  };
  fs.writeFileSync(path.join(OUT, 'main-title-preview-exit.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  await browser.close();
  if (!report.ok) {
    console.error('[FAIL] main title changed after preview exit');
    process.exit(1);
  }
  console.log('[OK] main title stable across preview');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
