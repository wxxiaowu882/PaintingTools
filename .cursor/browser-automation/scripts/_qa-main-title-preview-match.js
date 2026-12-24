'use strict';
/**
 * 预览左列叠字须与编辑态大图同字号/角标位（?slot=qa）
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
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(4500);

  const before = await page.evaluate(() => {
    try { fitAllMainTitles(); } catch (_e) {}
    const large = document.querySelector(
      '.main-board:not(.main-board-m34) .main-slot[data-kind="main"][data-key="0"]:not([data-sync])'
    );
    const t = large && large.querySelector('.t');
    const b = large && large.querySelector('.t-badge');
    return {
      fs: t ? t.style.fontSize : '',
      badgeFs: b ? b.style.fontSize : '',
      badgeLeft: b ? b.style.left : ''
    };
  });

  await page.click('#btnPreviewDetail');
  await page.waitForTimeout(1500);

  const after = await page.evaluate(() => {
    const large = document.querySelector(
      '.main-board:not(.main-board-m34) .main-slot[data-kind="main"][data-key="0"]:not([data-sync])'
    );
    const peer = document.querySelector(
      '#mainBakePreviewPanel .mbp-src .main-slot[data-kind="main"][data-key="0"][data-sync="1"]'
    );
    const lt = large && large.querySelector('.t');
    const pt = peer && peer.querySelector('.t');
    const lb = large && large.querySelector('.t-badge');
    const pb = peer && peer.querySelector('.t-badge');
    return {
      largeFs: lt ? lt.style.fontSize : '',
      peerFs: pt ? pt.style.fontSize : '',
      largeBadgeFs: lb ? lb.style.fontSize : '',
      peerBadgeFs: pb ? pb.style.fontSize : '',
      largeBadgeLeft: lb ? lb.style.left : '',
      peerBadgeLeft: pb ? pb.style.left : '',
      peerHasImg: !!(peer && peer.classList.contains('has-img'))
    };
  });

  const ok =
    !!before.fs &&
    after.largeFs === after.peerFs &&
    after.peerFs === before.fs &&
    after.largeBadgeFs === after.peerBadgeFs &&
    after.peerHasImg &&
    Math.abs(parseFloat(after.largeBadgeLeft) - parseFloat(after.peerBadgeLeft)) < 2;

  fs.writeFileSync(
    path.join(OUT, 'main-title-preview-match.json'),
    JSON.stringify({ ok, before, after }, null, 2)
  );
  console.log(JSON.stringify({ ok, before, after }, null, 2));

  await page.evaluate(() => {
    const el = document.querySelector('#mainBakePreviewPanel .mbp-twin[data-mbp-twin="0"]');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, 'main-title-preview-match.png') });

  await browser.close();
  if (!ok) {
    console.error('[FAIL]');
    process.exit(1);
  }
  console.log('[PASS] title match');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
