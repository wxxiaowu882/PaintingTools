/**
 * 晓图：PC 左右 / 手机上下 布局冒烟
 */
const path = require('path');
const { chromium } = require('@playwright/test');

const runs = path.join(__dirname, '..', 'runs');
const url =
  'http://127.0.0.1:18080/' +
  'Xiaotu';

async function shotAt(page, viewport, name) {
  await page.setViewportSize(viewport);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    sessionStorage.removeItem('xiaotu-panel-h');
    sessionStorage.removeItem('xiaotu-panel-w');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(350);
  await page.click('.tab[data-tab="light"]');
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 800, 0);
    g.addColorStop(0, '#222');
    g.addColorStop(1, '#eee');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 800, 600);
    window.__xiaotu.loadFromDataUrl(c.toDataURL('image/png'), 'lay');
  });
  await page.waitForTimeout(400);

  const geo = await page.evaluate(() => {
    const main = document.querySelector('.main').getBoundingClientRect();
    const stage = document.querySelector('.stage-wrap').getBoundingClientRect();
    const panel = document.querySelector('.panel-shell').getBoundingClientRect();
    return {
      main: { w: main.width, h: main.height },
      stage: { x: stage.x, y: stage.y, w: stage.width, h: stage.height },
      panel: { x: panel.x, y: panel.y, w: panel.width, h: panel.height }
    };
  });

  const shot = path.join(runs, name);
  await page.screenshot({ path: shot, fullPage: false });
  return { geo: geo, shot: shot };
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage();

  const pc = await shotAt(page, { width: 1280, height: 800 }, 'xiaotu-qa-layout-pc.png');
  console.log('PC', JSON.stringify(pc.geo));
  // 左右：侧栏在画布右侧，大致同高
  if (pc.geo.panel.x < pc.geo.stage.x + pc.geo.stage.w * 0.5) {
    throw new Error('PC 侧栏应在画布右侧');
  }
  if (Math.abs(pc.geo.panel.y - pc.geo.stage.y) > 40) {
    throw new Error('PC 画布与侧栏应大致顶对齐');
  }
  if (pc.geo.panel.w < 260 || pc.geo.panel.w > 540) {
    throw new Error('PC 侧栏宽度异常: ' + pc.geo.panel.w);
  }
  if (pc.geo.panel.h < pc.geo.stage.h * 0.85) {
    throw new Error('PC 侧栏应接近画布高度');
  }

  const mob = await shotAt(page, { width: 390, height: 844 }, 'xiaotu-qa-layout-mobile.png');
  console.log('Mobile', JSON.stringify(mob.geo));
  // 上下：面板在画布下方
  if (mob.geo.panel.y < mob.geo.stage.y + mob.geo.stage.h * 0.5) {
    throw new Error('手机面板应在画布下方');
  }

  console.log('pcShot', pc.shot);
  console.log('mobShot', mob.shot);
  console.log('ok');
  await browser.close();
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
