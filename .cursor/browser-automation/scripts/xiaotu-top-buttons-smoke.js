/**
 * 晓图顶栏按钮：启用态 / 重置 / 对比 / 导出
 */
const path = require('path');
const { chromium } = require('@playwright/test');

const runs = path.join(__dirname, '..', 'runs');
const url =
  'http://127.0.0.1:18080/' +
  'Xiaotu';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 393, height: 852 } });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);

  const before = await page.evaluate(() => ({
    reset: document.getElementById('btnReset').disabled,
    compare: document.getElementById('btnCompare').disabled,
    export: document.getElementById('btnExport').disabled,
    open: !!document.getElementById('file')
  }));
  console.log('before image', before);
  if (!before.reset || !before.compare || !before.export) {
    throw new Error('未选图时重置/对比/导出应禁用');
  }

  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#6688aa';
    ctx.fillRect(0, 0, 640, 480);
    window.__xiaotu.loadFromDataUrl(c.toDataURL('image/png'), 'btn');
  });
  await page.waitForTimeout(400);

  const afterLoad = await page.evaluate(() => ({
    reset: document.getElementById('btnReset').disabled,
    compare: document.getElementById('btnCompare').disabled,
    export: document.getElementById('btnExport').disabled,
    hasImage: window.__xiaotu.hasImage()
  }));
  console.log('after load', afterLoad);
  if (afterLoad.reset || afterLoad.compare || afterLoad.export || !afterLoad.hasImage) {
    throw new Error('选图后按钮应启用');
  }

  // 拧曝光再点重置
  await page.evaluate(() => window.__xiaotu.setParams({ exposure: 1.25, contrast: 40 }));
  await page.waitForTimeout(100);
  let p = await page.evaluate(() => window.__xiaotu.engine().params);
  console.log('tweaked', { exposure: p.exposure, contrast: p.contrast });
  if (Math.abs(p.exposure - 1.25) > 0.01) throw new Error('setParams 曝光未生效');

  // 点到按钮内 SVG 区域（更接近真机误点子节点）
  const resetSvg = await page.locator('#btnReset svg').boundingBox();
  await page.mouse.click(resetSvg.x + resetSvg.width / 2, resetSvg.y + resetSvg.height / 2);
  await page.waitForTimeout(150);
  p = await page.evaluate(() => window.__xiaotu.engine().params);
  console.log('after reset click', { exposure: p.exposure, contrast: p.contrast });
  if (Math.abs(p.exposure) > 0.001 || Math.abs(p.contrast) > 0.001) {
    throw new Error('重置调色未清零');
  }

  // 对比：按下应变回默认，抬起恢复
  await page.evaluate(() => window.__xiaotu.setParams({ exposure: 0.8 }));
  await page.waitForTimeout(80);
  const cmp = await page.locator('#btnCompare').boundingBox();
  await page.mouse.move(cmp.x + cmp.width / 2, cmp.y + cmp.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  let mid = await page.evaluate(() => window.__xiaotu.engine().params.exposure);
  console.log('compare down exposure', mid);
  if (Math.abs(mid) > 0.001) throw new Error('按住对比未切到原图参数');
  await page.mouse.up();
  await page.waitForTimeout(80);
  let up = await page.evaluate(() => window.__xiaotu.engine().params.exposure);
  console.log('compare up exposure', up);
  if (Math.abs(up - 0.8) > 0.01) throw new Error('松开对比未恢复参数');

  // 曲线重置
  await page.click('.tab[data-tab="light"]');
  await page.evaluate(() => {
    window.__xiaotu.setParams({
      curvePoints: [
        { x: 0, y: 0 },
        { x: 0.4, y: 0.7 },
        { x: 1, y: 1 }
      ]
    });
  });
  await page.waitForTimeout(80);
  await page.click('#btnCurveReset');
  await page.waitForTimeout(80);
  const curveN = await page.evaluate(() => window.__xiaotuCurve.getPoints().length);
  const curveMid = await page.evaluate(() => window.__xiaotuCurve.evalSample(0.5));
  console.log('curve reset', curveN, curveMid);
  if (curveN !== 2 || Math.abs(curveMid - 0.5) > 0.02) {
    throw new Error('曲线重置失败');
  }

  // 导出
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.click('#btnExport')
  ]);
  console.log('export', download.suggestedFilename());
  if (!/xiaotu-export\.jpg/i.test(download.suggestedFilename())) {
    throw new Error('导出文件名异常');
  }

  // 打开图片：file input 可触发
  const openOk = await page.evaluate(() => {
    const input = document.getElementById('file');
    return !!(input && input.type === 'file' && !input.disabled);
  });
  console.log('open input', openOk);
  if (!openOk) throw new Error('打开图片 input 不可用');

  await page.screenshot({ path: path.join(runs, 'xiaotu-qa-top-buttons.png') });
  console.log('ok');
  await browser.close();
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
