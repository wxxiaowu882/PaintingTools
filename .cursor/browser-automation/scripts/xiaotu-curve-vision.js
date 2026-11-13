const path = require('path');
const { chromium } = require('@playwright/test');

const runs = path.join(__dirname, '..', 'runs');
const url =
  'http://127.0.0.1:18080/' +
  'Xiaotu';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => sessionStorage.removeItem('xiaotu-panel-h'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await page.click('.tab[data-tab="light"]');
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 640, 0);
    g.addColorStop(0, '#222');
    g.addColorStop(1, '#ddd');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 640, 480);
    window.__xiaotu.loadFromDataUrl(c.toDataURL('image/png'), 'vis');
  });
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    window.__xiaotu.setParams({
      curvePoints: [
        { x: 0, y: 0 },
        { x: 0.28, y: 0.12 },
        { x: 0.72, y: 0.88 },
        { x: 1, y: 1 }
      ]
    });
  });
  await page.waitForTimeout(200);

  const info = await page.evaluate(() => {
    const pts = window.__xiaotuCurve.getPoints();
    const samples = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      samples.push({ t: t, y: window.__xiaotuCurve.evalSample(t) });
    }
    const wrap = document.querySelector('.curve-canvas-wrap').getBoundingClientRect();
    return { pts: pts, samples: samples, wrap: { w: wrap.width, h: wrap.height } };
  });
  console.log(JSON.stringify(info, null, 2));

  await page.locator('.curve-canvas-wrap').screenshot({
    path: path.join(runs, 'xiaotu-qa-curve-only.png')
  });
  await page.locator('.curve-block').screenshot({
    path: path.join(runs, 'xiaotu-qa-curve-vision.png')
  });
  await page.screenshot({
    path: path.join(runs, 'xiaotu-qa-curve-panel.png'),
    fullPage: false
  });
  console.log('ok');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
