/**
 * Smoke: vb 3:4 主图文本框可见 / 可加 / 写入 mainCopy34（?slot=qa）
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '../runs');
fs.mkdirSync(OUT, { recursive: true });
const url =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=vb&slot=qa&_v=m34box-' +
  Date.now();

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.setDefaultTimeout(60000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  const before = await page.evaluate(() => {
    const board = document.getElementById('mainBoardM34');
    if (board) board.scrollIntoView({ block: 'start' });
    const slots = Array.from(
      document.querySelectorAll('#mainBoardM34 .main-slot[data-kind="main34"][data-main-boxes="1"]')
    );
    const boxCounts = slots.map((s) => s.querySelectorAll('.mb-box').length);
    const addBtns = document.querySelectorAll('#mainBoardM34 [data-mb-add="1"]').length;
    const syncBoxesBtn = !!document.querySelector('[data-m34-sync-boxes="1"]');
    return {
      slotCount: slots.length,
      boxCounts,
      addBtns,
      syncBoxesBtn,
      hasLayer: slots.some((s) => !!s.querySelector('.mb-layer')),
    };
  });

  const shot1 = path.join(OUT, 'vb-m34-boxes-edit.png');
  await page.screenshot({ path: shot1, fullPage: false });

  const added = await page.evaluate(() => {
    const slot = document.querySelector(
      '#mainBoardM34 .main-slot[data-kind="main34"][data-key="2"][data-main-boxes="1"]'
    );
    if (!slot) return { ok: false, reason: 'no-slot-2' };
    const add = slot.querySelector('[data-mb-add="1"]');
    if (!add) return { ok: false, reason: 'no-add' };
    add.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    return { ok: true };
  });
  await page.waitForTimeout(800);

  const after = await page.evaluate(() => {
    const slot = document.querySelector(
      '#mainBoardM34 .main-slot[data-kind="main34"][data-key="2"]'
    );
    const boxes34 = ((productBag('vb').mainCopy34 || {})['2'] || {}).boxes || [];
    const boxes11 = ((productBag('vb').mainCopy || {})['2'] || {}).boxes || [];
    return {
      domBoxes: slot ? slot.querySelectorAll('.mb-box').length : 0,
      store34: boxes34.length,
      store11: boxes11.length,
      texts34: boxes34.map((b) => b && b.text),
    };
  });

  const shot2 = path.join(OUT, 'vb-m34-boxes-after-add.png');
  await page.evaluate(() => {
    const el = document.querySelector('#mainBoardM34 [data-m34-block="2"]');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(200);
  await page.screenshot({ path: shot2, fullPage: false });

  const result = {
    ok: true,
    before,
    added,
    after,
    shot1,
    shot2,
  };
  if (
    !before.slotCount ||
    before.addBtns < 1 ||
    !before.syncBoxesBtn ||
    !before.hasLayer ||
    !added.ok ||
    after.domBoxes < 1 ||
    after.store34 < 1
  ) {
    result.ok = false;
  }
  /* 加在 3:4 不应污染 1:1 的同槽 boxes 数量（允许原本就有） */
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  process.exit(result.ok ? 0 : 2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
