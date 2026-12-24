'use strict';
/**
 * B2：geo 3:4 主图编辑区验收（?slot=qa）
 * - 出现 #mainBoardM34 与 5 个 data-kind=main34
 * - 逻辑画布 1440×1920；显示壳宽≈560、高≈746
 * - 缺槽可从 1:1 种出贴图；改 3:4 叠字不改 1:1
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.setDefaultTimeout(180000);
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(6000);

  await page.evaluate(() => {
    const el = document.getElementById('mainBoardM34');
    if (el) el.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(800);

  const report = await page.evaluate(() => {
    const board = document.getElementById('mainBoardM34');
    const slots = Array.from(document.querySelectorAll('#stage .main-slot[data-kind="main34"]:not([data-sync])'));
    const view = document.querySelector('#stage .main-view.is-m34');
    const canvas = document.querySelector('#stage .main-view-canvas.is-m34');
    const bag = typeof productBag === 'function' ? productBag('geo') : null;
    const m1Title0 = bag && bag.mainCopy && bag.mainCopy['0'] ? String(bag.mainCopy['0'].title || '') : '';
    const m34Title0Before =
      bag && bag.mainCopy34 && bag.mainCopy34['0'] ? String(bag.mainCopy34['0'].title || '') : '';

    /* 改 3:4 标题，确认不串 1:1 */
    if (bag) {
      if (!bag.mainCopy34) bag.mainCopy34 = {};
      if (!bag.mainCopy34['0']) bag.mainCopy34['0'] = {};
      bag.mainCopy34['0'].title = '__QA_M34_TITLE__';
    }
    const m1After = bag && bag.mainCopy && bag.mainCopy['0'] ? String(bag.mainCopy['0'].title || '') : '';
    const m34After =
      bag && bag.mainCopy34 && bag.mainCopy34['0'] ? String(bag.mainCopy34['0'].title || '') : '';
    /* 还原，避免脏 qa 稿 */
    if (bag && bag.mainCopy34 && bag.mainCopy34['0']) {
      if (m34Title0Before) bag.mainCopy34['0'].title = m34Title0Before;
      else delete bag.mainCopy34['0'].title;
    }

    const srcCount = slots.filter((el) => el.classList.contains('has-img')).length;
    const logicW = canvas ? canvas.offsetWidth : 0;
    const logicH = canvas ? canvas.offsetHeight : 0;
    const viewW = view ? view.clientWidth : 0;
    const viewH = view ? view.clientHeight : 0;

    return {
      board: !!board,
      slots: slots.length,
      srcCount: srcCount,
      logicW: logicW,
      logicH: logicH,
      viewW: viewW,
      viewH: viewH,
      m1TitleUnchanged: m1After === m1Title0,
      m34TitleWrote: m34After === '__QA_M34_TITLE__',
      syncAllBtn: !!document.querySelector('[data-m34-sync-all]'),
      syncOneBtns: document.querySelectorAll('[data-m34-sync]').length
    };
  });

  const ok =
    report.board &&
    report.slots === 5 &&
    report.logicW === 1440 &&
    report.logicH === 1920 &&
    report.viewW >= 540 &&
    report.viewW <= 580 &&
    report.viewH >= 700 &&
    report.viewH <= 780 &&
    report.m1TitleUnchanged &&
    report.m34TitleWrote &&
    report.syncAllBtn &&
    report.syncOneBtns === 5;

  fs.writeFileSync(path.join(OUT, 'main34-qa.json'), JSON.stringify({ ok, report }, null, 2));
  console.log(JSON.stringify({ ok, report }, null, 2));

  await page.screenshot({ path: path.join(OUT, 'main34-board.png'), fullPage: false });

  /* 再截第一张 3:4 槽特写 */
  const box = await page.evaluate(() => {
    const el = document.querySelector('#stage .main-view.is-m34');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  if (box && box.width > 40) {
    await page.screenshot({
      path: path.join(OUT, 'main34-slot0.png'),
      clip: {
        x: Math.max(0, box.x - 8),
        y: Math.max(0, box.y - 8),
        width: Math.min(900, box.width + 160),
        height: Math.min(1000, box.height + 16)
      }
    });
  }

  await browser.close();
  if (!ok) {
    console.error('[FAIL]');
    process.exit(1);
  }
  console.log('[PASS] main34');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
