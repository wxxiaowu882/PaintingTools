const { chromium } = require('playwright');

const PAGE =
  'http://127.0.0.1:18080/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html';

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.waitForTimeout(300);

  await page.evaluate(() => {
    window.__hits = [];
    const s = document.getElementById('collageStage');
    s.addEventListener('pointerdown', (e) => {
      window.__hits.push({ ctrl: e.ctrlKey, meta: e.metaKey, x: e.clientX, y: e.clientY, t: e.target && e.target.id });
    }, true);
  });

  const b = await page.locator('#collageStage').boundingBox();
  console.log('box', b);

  /* E edge */
  await page.keyboard.down('Control');
  await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 80, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(150);

  let info = await page.evaluate(() => ({
    hits: window.__hits,
    w: document.getElementById('collageStage').style.width,
    h: document.getElementById('collageStage').style.height
  }));
  console.log('after E', info);

  /* SE corner */
  windowHitsClear = await page.evaluate(() => { window.__hits = []; });
  const b2 = await page.locator('#collageStage').boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.move(b2.x + b2.width - 2, b2.y + b2.height - 2);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width + 60, b2.y + b2.height + 60, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(150);

  info = await page.evaluate(() => ({
    hits: window.__hits,
    w: document.getElementById('collageStage').style.width,
    h: document.getElementById('collageStage').style.height,
    rect: (() => {
      const r = document.getElementById('collageStage').getBoundingClientRect();
      return { w: r.width, h: r.height };
    })()
  }));
  console.log('after SE', info);

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
