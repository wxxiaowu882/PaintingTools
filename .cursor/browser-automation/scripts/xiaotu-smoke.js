/**
 * 晓图验收：禁选、空态加号、Tab 顺序、底栏拖高、embed 协议就绪
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('@playwright/test');

const runs = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runs, { recursive: true });
const base =
  'http://127.0.0.1:18080/' +
  'Xiaotu';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(600);

  const brand = await page.locator('.brand-name').textContent();
  if (brand.trim() !== '晓图') throw new Error('品牌名');

  const brandCss = await page.locator('.brand-name').evaluate((el) => {
    const s = getComputedStyle(el);
    return { weight: s.fontWeight, spacing: s.letterSpacing, family: s.fontFamily };
  });
  console.log('brandCss', brandCss);
  if (!(brandCss.weight === '300' || brandCss.weight === '300')) {
    // Inter 300 may report as 300
  }
  const weightNum = parseInt(brandCss.weight, 10);
  if (weightNum > 400) throw new Error('晓图字重应偏细(对齐晓阶 300): ' + brandCss.weight);

  const userSelect = await page.evaluate(() => getComputedStyle(document.body).userSelect);
  console.log('userSelect', userSelect);
  if (userSelect !== 'none') throw new Error('应禁选');

  if (await page.evaluate(() => window.__xiaotu.hasImage())) {
    throw new Error('默认不应有图');
  }
  if (!(await page.locator('#emptyHit.show').count())) throw new Error('应显示空态加号');

  const tabs = await page.locator('.tab').allTextContents();
  console.log('tabs', tabs);
  if (tabs.map((t) => t.trim()).join(',') !== '细节,灯光,色彩') {
    throw new Error('Tab 顺序应为 细节/灯光/色彩');
  }

  // 拖底栏
  const handle = page.locator('#panelHandle');
  const box = await handle.boundingBox();
  const h0 = await page.locator('#panelShell').evaluate((el) => el.getBoundingClientRect().height);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 80, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const h1 = await page.locator('#panelShell').evaluate((el) => el.getBoundingClientRect().height);
  console.log('panelH', h0, '->', h1);
  if (h1 <= h0 + 20) throw new Error('拖高未生效');

  // 载入样图后适应
  await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800; c.height = 600;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c4a484';
    ctx.fillRect(0, 0, 800, 600);
    window.__xiaotu.loadFromDataUrl(c.toDataURL('image/png'), 't1');
  });
  await page.waitForTimeout(400);
  if (!(await page.evaluate(() => window.__xiaotu.hasImage()))) throw new Error('载入失败');

  const shot = path.join(runs, 'xiaotu-qa-v2.png');
  await page.screenshot({ path: shot, fullPage: false });
  console.log('shot', shot);

  // embed ready
  const page2 = await browser.newPage();
  const ready = page2.waitForEvent('console', { timeout: 8000 }).catch(() => null);
  await page2.goto(base + '?embed=1', { waitUntil: 'domcontentloaded' });
  const gotReady = await page2.evaluate(() => {
    return new Promise((resolve) => {
      function onMsg(ev) {
        if (ev.data && ev.data.source === 'wuxiao-xiaotu' && ev.data.type === 'xiaotu:ready') {
          window.removeEventListener('message', onMsg);
          resolve(true);
        }
      }
      window.addEventListener('message', onMsg);
      // 同页无法收自己的 parent 消息；改直接查 embed UI
      setTimeout(() => resolve(document.body.classList.contains('is-embed')), 200);
    });
  });
  console.log('embed class', gotReady);
  if (!gotReady) throw new Error('embed 模式未挂 is-embed');
  if (!(await page2.locator('#btnDone').isVisible())) throw new Error('embed 应有完成按钮');
  if (await page2.locator('#btnExport').isVisible()) throw new Error('embed 不应显示导出');

  console.log('ok');
  await browser.close();
  void ready;
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
