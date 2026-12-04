/**
 * 淘宝确认页拼图：真实滚轮门禁（必须同屏 Cursor 路径也过）
 * 口径：滚动只走 #tbPageScroll；window.scrollY 必须恒为 0（防 Cursor 涂黑）
 * node .cursor/browser-automation/scripts/tb-confirm-wheel-gate.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const sharp = require('sharp');

const RUN = path.join(__dirname, '../runs/tb-confirm-wheel-gate');
const URL =
  'http://localhost:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=custom&slot=qa&_v=wheelgate-' + Date.now();

async function pixMean(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let mean = 0;
  for (let i = 0; i < data.length; i += info.channels) mean += (data[i] + data[i + 1] + data[i + 2]) / 3;
  mean = Math.round(mean / (info.width * info.height));
  const rowAvg = (y) => {
    let s = 0;
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * info.channels;
      s += (data[i] + data[i + 1] + data[i + 2]) / 3;
    }
    return Math.round(s / info.width);
  };
  let firstLit = -1;
  for (let y = 0; y < info.height; y++) {
    if (rowAvg(y) > 25) {
      firstLit = y;
      break;
    }
  }
  return { mean, firstLit, black: mean < 12 };
}

(async () => {
  fs.mkdirSync(RUN, { recursive: true });
  const fails = [];
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  // 1) 普通详情滚轮：内滚应动，window 必须仍为 0
  await page.mouse.move(640, 420);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(40);
  }
  const mainScroll = await page.evaluate(() => ({
    winY: Math.round(window.scrollY),
    pageY: typeof tbScrollY === 'function' ? Math.round(tbScrollY()) : -1,
    hasRoot: !!document.getElementById('tbPageScroll')
  }));
  if (!mainScroll.hasRoot) fails.push('missing-tbPageScroll');
  if (mainScroll.winY !== 0) fails.push('window-must-stay-0-after-main-wheel:' + mainScroll.winY);
  if (mainScroll.pageY < 800) fails.push('main-inner-wheel-did-not-scroll:' + mainScroll.pageY);

  // 2) 深开拼图
  const openMeta = await page.evaluate(async () => {
    const unit = document.querySelector('.yue-spec-prop-unit:not(.is-note)[data-item]');
    unit.scrollIntoView({ block: 'center' });
    await new Promise((r) => setTimeout(r, 250));
    const yBefore = Math.round(tbScrollY());
    const winBefore = Math.round(window.scrollY);
    openYueSpecFrameCollage(unit.getAttribute('data-item'));
    await new Promise((r) => setTimeout(r, 1100));
    return {
      yBefore,
      winBefore,
      yOpen: Math.round(tbScrollY()),
      winOpen: Math.round(window.scrollY),
      bodyPos: getComputedStyle(document.body).position,
      open: document.getElementById('collageMask').classList.contains('open'),
      titleTop: Math.round(document.querySelector('.collage-h').getBoundingClientRect().top)
    };
  });
  const lockProbe = await page.evaluate(() => {
    const h = document.documentElement;
    return {
      winY: Math.round(window.scrollY),
      pageY: Math.round(tbScrollY()),
      open: document.getElementById('collageMask').classList.contains('open'),
      locked: h.classList.contains('collage-page-locked'),
      titleTop: document.querySelector('.collage-h')
        ? Math.round(document.querySelector('.collage-h').getBoundingClientRect().top)
        : null,
      bodyFixed: getComputedStyle(document.body).position === 'fixed',
      bodyTop: document.body.style.top || '',
      docScrollH: h.scrollHeight,
      docClientH: h.clientHeight
    };
  });
  const shotOpen = path.join(RUN, '01-collage-open.png');
  await page.screenshot({ path: shotOpen });
  const pixOpen = await pixMean(shotOpen);
  if (pixOpen.black) fails.push('collage-open-black:' + JSON.stringify(pixOpen));
  if (!lockProbe.open) fails.push('collage-not-open');
  if (lockProbe.bodyFixed) fails.push('must-not-use-body-fixed-in-cursor');
  if (lockProbe.winY !== 0) fails.push('window-must-stay-0-while-collage:' + lockProbe.winY);
  if (!lockProbe.locked) fails.push('must-have-collage-page-locked-class');
  if (lockProbe.docScrollH > lockProbe.docClientH + 2) {
    fails.push('doc-must-not-grow:' + lockProbe.docScrollH + '>' + lockProbe.docClientH);
  }
  if (lockProbe.titleTop == null || lockProbe.titleTop > 40) {
    fails.push('title-not-at-top:' + lockProbe.titleTop);
  }

  // 3) 拼图打开后真实滚轮（页面中心 + 舞台中心）
  await page.mouse.move(400, 400);
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(30);
  }
  const afterCenter = await page.evaluate(() => ({
    winY: Math.round(window.scrollY),
    pageY: Math.round(tbScrollY())
  }));
  if (afterCenter.winY !== 0) fails.push('wheel-center-moved-window:' + afterCenter.winY);

  await page.mouse.move(200, 350);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(30);
  }
  const afterStage = await page.evaluate(() => ({
    winY: Math.round(window.scrollY),
    pageY: Math.round(tbScrollY())
  }));
  if (afterStage.winY !== 0) fails.push('wheel-stage-moved-window:' + afterStage.winY);

  const shotWheel = path.join(RUN, '02-after-wheel.png');
  await page.screenshot({ path: shotWheel });
  const pixWheel = await pixMean(shotWheel);
  if (pixWheel.black) fails.push('after-wheel-black:' + JSON.stringify(pixWheel));

  // 4) 侧栏滚轮应能动侧栏、不动 window
  const sideScroll = await page.evaluate(async () => {
    const side = document.querySelector('.collage-side');
    if (!side) return { ok: false, reason: 'no-side' };
    const before = side.scrollTop;
    side.scrollTop = before + 140;
    return {
      ok: side.scrollTop > before,
      winY: Math.round(window.scrollY),
      pageY: Math.round(tbScrollY()),
      sideTop: side.scrollTop
    };
  });
  if (!sideScroll.ok) fails.push('side-scroll-failed');
  if (sideScroll.winY !== 0) fails.push('side-scroll-moved-window');

  // 5) 关闭恢复：window 仍 0，内滚回到打开前
  const closed = await page.evaluate(async () => {
    const expect = (typeof _collagePageScrollLock !== 'undefined' && _collagePageScrollLock)
      ? Math.round(_collagePageScrollLock.restoreY)
      : null;
    closeCollageEditor();
    await new Promise((r) => setTimeout(r, 250));
    return {
      winY: Math.round(window.scrollY),
      pageY: Math.round(tbScrollY()),
      open: document.getElementById('collageMask').classList.contains('open'),
      locked: document.documentElement.classList.contains('collage-page-locked'),
      expect
    };
  });
  if (closed.open) fails.push('still-open');
  if (closed.locked) fails.push('lock-class-stuck');
  if (closed.winY !== 0) fails.push('window-must-stay-0-after-close:' + closed.winY);
  if (closed.expect != null && Math.abs(closed.pageY - closed.expect) > 40) {
    fails.push('restore-mismatch:' + closed.pageY + '!=' + closed.expect);
  }
  if (closed.pageY < 1000) fails.push('restore-too-low:' + closed.pageY);

  const shotClosed = path.join(RUN, '03-after-close-deep.png');
  await page.screenshot({ path: shotClosed });
  const pixClosed = await pixMean(shotClosed);
  if (pixClosed.black) fails.push('after-close-deep-black:' + JSON.stringify(pixClosed));

  // 6) 关闭后再滚详情应正常（内滚）
  await page.mouse.move(640, 400);
  const yBefore = await page.evaluate(() => Math.round(tbScrollY()));
  await page.mouse.wheel(0, -800);
  await page.waitForTimeout(80);
  const yAfter = await page.evaluate(() => Math.round(tbScrollY()));
  const winAfter = await page.evaluate(() => Math.round(window.scrollY));
  if (yAfter >= yBefore) fails.push('inner-wheel-up-after-close-stuck');
  if (winAfter !== 0) fails.push('window-moved-after-close-wheel:' + winAfter);

  const report = {
    mainScroll,
    openMeta,
    lockProbe,
    pixOpen,
    pixWheel,
    pixClosed,
    sideScroll,
    closed,
    fails
  };
  fs.writeFileSync(path.join(RUN, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(fails.length ? 2 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
