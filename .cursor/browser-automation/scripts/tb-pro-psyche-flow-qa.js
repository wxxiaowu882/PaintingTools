/**
 * QA: Pro 学习心态流程图 · PC / 手机双端显示
 * 只用 ?slot=qa，不碰主稿。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../../..');
const RUNS = path.join(__dirname, '../runs');
const BASE = process.env.TB_CONFIRM_BASE || 'http://127.0.0.1:18080';
const PAGE =
  BASE +
  '/自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09?slot=qa';

async function shotFlow(page, label) {
  const flow = page.locator('.block.psy .psy-flow').first();
  await flow.waitFor({ state: 'visible', timeout: 20000 });
  await flow.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const out = path.join(RUNS, `pro-psyche-flow-${label}.png`);
  await flow.screenshot({ path: out });
  const box = await flow.boundingBox();
  const vis = await page.evaluate(() => {
    const fig = document.querySelector('.block.psy .psy-flow');
    if (!fig) return { ok: false };
    const pc = fig.querySelector('.psy-flow-pc');
    const ph = fig.querySelector('.psy-flow-phone');
    const cs = (el) => (el ? getComputedStyle(el).display : null);
    const phone = document.getElementById('detailFrame');
    return {
      ok: true,
      isPc: !!(phone && phone.classList.contains('is-pc')),
      pcDisplay: cs(pc),
      phoneDisplay: cs(ph),
      pcNatural: pc && pc.naturalWidth,
      phoneNatural: ph && ph.naturalWidth,
      figW: fig.getBoundingClientRect().width
    };
  });
  console.log(JSON.stringify({ label, out, box, vis }, null, 2));
  return { out, vis };
}

(async () => {
  fs.mkdirSync(RUNS, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1500);

  // 切 Pro
  const proTab = page.locator('#tabs button', { hasText: /^Pro$/ }).first();
  await proTab.click();
  await page.waitForTimeout(800);

  // 预览
  await page.locator('#btnPreviewDetail').click();
  await page.waitForTimeout(600);

  // 手机端
  await page.locator('#floatDockView [data-view="phone"]').click();
  await page.waitForTimeout(400);
  const phone = await shotFlow(page, 'phone');

  // 电脑端（加宽壳）
  await page.locator('#floatDockView [data-view="pc"]').click();
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForTimeout(300);
  const pc = await shotFlow(page, 'pc');

  const okPhone =
    phone.vis.ok &&
    !phone.vis.isPc &&
    phone.vis.phoneDisplay !== 'none' &&
    phone.vis.pcDisplay === 'none' &&
    phone.vis.phoneNatural > 0;
  const okPc =
    pc.vis.ok &&
    pc.vis.isPc &&
    pc.vis.pcDisplay !== 'none' &&
    pc.vis.phoneDisplay === 'none' &&
    pc.vis.pcNatural > 0;

  console.log(JSON.stringify({ okPhone, okPc }, null, 2));
  await browser.close();
  if (!okPhone || !okPc) process.exit(1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
