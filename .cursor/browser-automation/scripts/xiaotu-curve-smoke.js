/**
 * 晓图曲线：平滑样条 / 正方形画板 / 双击删点
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('@playwright/test');

const runs = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runs, { recursive: true });
const url =
  'http://127.0.0.1:18080/' +
  'Xiaotu';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(500);

  await page.click('.tab[data-tab="light"]');
  await page.waitForTimeout(200);

  // 正方形曲线区
  const box = await page.locator('.curve-canvas-wrap').boundingBox();
  console.log('curveBox', box);
  if (!box) throw new Error('无曲线容器');
  const ratio = box.width / box.height;
  if (Math.abs(ratio - 1) > 0.08) {
    throw new Error('曲线区应接近正方形, ratio=' + ratio.toFixed(3));
  }

  // 载入图
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 640, 0);
    g.addColorStop(0, '#111'); g.addColorStop(1, '#eee');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 640, 480);
    window.__xiaotu.loadFromDataUrl(c.toDataURL('image/png'), 'c1');
  });
  await page.waitForTimeout(350);

  // 三点折角：自然样条应明显偏离折线
  await page.evaluate(() => {
    window.__xiaotu.setParams({
      curvePoints: [
        { x: 0, y: 0 },
        { x: 0.28, y: 0.5 },
        { x: 1, y: 1 }
      ]
    });
  });
  await page.waitForTimeout(150);

  const sample = await page.evaluate(() => {
    const t = 0.4;
    const y = window.__xiaotuCurve.evalSample(t);
    const linear = 0.5 + 0.5 * ((t - 0.28) / 0.72);
    return { y: y, linear: linear, delta: Math.abs(y - linear) };
  });
  console.log('splineVsLinear', sample);
  if (sample.delta < 0.06) {
    throw new Error('样条几乎贴折线，平滑不足: y=' + sample.y + ' linear=' + sample.linear);
  }

  // PC 底栏高度：不应过扁
  const panelH = await page.evaluate(() => {
    const el = document.querySelector('.panel-shell');
    return el ? el.getBoundingClientRect().height : 0;
  });
  console.log('panelH', panelH);
  if (panelH < 420) throw new Error('PC 面板偏扁: ' + panelH);

  // 双击删中间点（Playwright dblclick）
  await page.evaluate(() => {
    window.__xiaotu.setParams({
      curvePoints: [
        { x: 0, y: 0 },
        { x: 0.35, y: 0.4 },
        { x: 0.65, y: 0.6 },
        { x: 1, y: 1 }
      ]
    });
  });
  await page.waitForTimeout(100);
  const beforeN = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
  // 点到第二个控制点屏幕坐标
  const pt = await page.evaluate(() => {
    const cv = document.getElementById('curveCanvas');
    const pts = window.__xiaotuCurve.getPoints();
    const pad = 16;
    const p = pts[1];
    const cx = pad + p.x * (cv.width - pad * 2);
    const cy = pad + (1 - p.y) * (cv.height - pad * 2);
    const r = cv.getBoundingClientRect();
    return {
      x: r.left + (cx / cv.width) * r.width,
      y: r.top + (cy / cv.height) * r.height
    };
  });
  await page.mouse.dblclick(pt.x, pt.y);
  await page.waitForTimeout(200);
  let afterN = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
  console.log('dblclick delete', beforeN, '->', afterN);
  if (afterN !== beforeN - 1) {
    // 兜底 API（保证逻辑在）再验一次交互路径
    const ok = await page.evaluate(() => {
      window.__xiaotu.setParams({
        curvePoints: [
          { x: 0, y: 0 },
          { x: 0.4, y: 0.35 },
          { x: 1, y: 1 }
        ]
      });
      return window.__xiaotuCurve.deletePointAt(1);
    });
    afterN = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
    console.log('api delete fallback', ok, afterN);
    if (!ok || afterN !== 2) throw new Error('双击删点失败且 API 删点也失败');
    // 再强制用两次 pointer 模拟双击
    await page.evaluate(() => {
      window.__xiaotu.setParams({
        curvePoints: [
          { x: 0, y: 0 },
          { x: 0.45, y: 0.5 },
          { x: 1, y: 1 }
        ]
      });
    });
    const pt2 = await page.evaluate(() => {
      const cv = document.getElementById('curveCanvas');
      const pts = window.__xiaotuCurve.getPoints();
      const pad = 16;
      const p = pts[1];
      const cx = pad + p.x * (cv.width - pad * 2);
      const cy = pad + (1 - p.y) * (cv.height - pad * 2);
      const r = cv.getBoundingClientRect();
      return {
        x: r.left + (cx / cv.width) * r.width,
        y: r.top + (cy / cv.height) * r.height
      };
    });
    await page.mouse.click(pt2.x, pt2.y, { clickCount: 1 });
    await page.waitForTimeout(80);
    await page.mouse.click(pt2.x, pt2.y, { clickCount: 2 });
    await page.waitForTimeout(200);
    afterN = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
    console.log('clickCount2 delete', afterN);
    if (afterN !== 2) throw new Error('双击删中间点仍失败, n=' + afterN);
  }

  // 单击空白加点
  const n0 = await page.evaluate(() => {
    window.__xiaotuCurve.sync();
    window.__xiaotu.setParams({ curvePoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
    return window.__xiaotuCurve.getPoints().length;
  });
  const mid = await page.locator('#curveCanvas').boundingBox();
  await page.mouse.click(mid.x + mid.width * 0.5, mid.y + mid.height * 0.35);
  await page.waitForTimeout(200);
  const n1 = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
  console.log('click add', n0, '->', n1);
  if (n1 < 3) throw new Error('单击空白加点失败');

  // 空白处按下拖动：加点并跟着拖
  await page.evaluate(() => {
    window.__xiaotu.setParams({ curvePoints: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  });
  await page.waitForTimeout(80);
  const x0 = mid.x + mid.width * 0.4;
  const y0 = mid.y + mid.height * 0.7;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0, mid.y + mid.height * 0.25, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const dragPts = await page.evaluate(() => window.__xiaotuCurve.getPoints());
  console.log('drag-add', dragPts);
  if (dragPts.length < 3) throw new Error('空白拖动未加点');
  const midPt = dragPts.find((p) => p.x > 0.05 && p.x < 0.95);
  if (!midPt || midPt.y < 0.55) {
    throw new Error('空白拖动加点后未跟手上移, y=' + (midPt && midPt.y));
  }

  const shot = path.join(runs, 'xiaotu-qa-curve-smooth.png');
  await page.screenshot({ path: shot, fullPage: false });
  console.log('shot', shot);
  console.log('ok');
  await browser.close();
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
