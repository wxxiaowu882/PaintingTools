const { chromium } = require('playwright');

const PAGE =
  'http://127.0.0.1:18080/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html';

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.waitForTimeout(400);

  const before = await page.locator('#collageStage').boundingBox();

  /* 先按下 Ctrl 启用外围热区，再拖 SE */
  await page.keyboard.down('Control');
  await page.waitForTimeout(50);
  const se = page.locator('[data-canvas-handle="se"]');
  await se.waitFor({ state: 'visible' });
  const seBox = await se.boundingBox();
  if (!seBox) throw new Error('no se handle');
  await page.mouse.move(seBox.x + seBox.width / 2, seBox.y + seBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(seBox.x + 90, seBox.y + 70, { steps: 14 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);

  const after = await page.locator('#collageStage').boundingBox();
  const meta = await page.evaluate(() => ({
    aw: document.getElementById('colAspectWVal')?.textContent,
    ah: document.getElementById('colAspectHVal')?.textContent,
    styleW: document.getElementById('collageStage')?.style.width,
    styleH: document.getElementById('collageStage')?.style.height
  }));
  console.log({
    before: { w: before.width, h: before.height },
    after: { w: after.width, h: after.height },
    meta
  });
  if (!(after.width > before.width + 40)) {
    console.error('FAIL width');
    process.exit(2);
  }
  if (!(after.height > before.height + 30)) {
    console.error('FAIL height');
    process.exit(3);
  }

  /* 再单独拖底边 */
  const midH = after.height;
  await page.keyboard.down('Control');
  await page.waitForTimeout(50);
  const s = page.locator('[data-canvas-handle="s"]');
  const sBox = await s.boundingBox();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + 60, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const after2 = await page.locator('#collageStage').boundingBox();
  console.log('after_s', { h: after2.height, prev: midH });
  if (!(after2.height > midH + 20)) {
    console.error('FAIL s-edge height');
    process.exit(4);
  }

  console.log('PASS canvas resize');
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
