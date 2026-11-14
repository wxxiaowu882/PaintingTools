/**
 * 拼图：大画布边/角控件 + Delete + 上浮下沉冒烟
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;

const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);

  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');

  /* 旧剪裁按钮必须不存在 */
  for (const id of ['btnColCrop', 'btnColCropReset', 'btnColCropDone', 'btnColFront', 'btnColDel', 'collageCropPanel']) {
    if ((await page.locator('#' + id).count()) > 0) {
      console.error('FAIL leftover', id);
      process.exit(2);
    }
  }
  if ((await page.locator('#btnColUp').count()) !== 1 || (await page.locator('#btnColDown').count()) !== 1) {
    console.error('FAIL missing up/down');
    process.exit(3);
  }

  const pngA = path.join(runsDir, 'tb-col-a.png');
  const pngB = path.join(runsDir, 'tb-col-b.png');
  const raw = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6aAAAAAElFTkSuQmCC',
    'base64'
  );
  fs.writeFileSync(pngA, raw);
  fs.writeFileSync(pngB, raw);
  await page.locator('#collageFilePick').setInputFiles([pngA, pngB]);
  await page.waitForTimeout(500);

  const chrome = await page.evaluate(() => {
    const sel = document.querySelector('#collageStage .collage-layer.is-sel') || document.querySelector('#collageStage .collage-layer');
    if (!sel) return { ok: false };
    sel.classList.add('is-sel');
    return {
      ok: true,
      edges: sel.querySelectorAll('[data-col-edge]').length,
      corners: sel.querySelectorAll('[data-col-handle]').length,
      layers: document.querySelectorAll('#collageStage .collage-layer').length
    };
  });
  console.log('chrome', chrome);
  if (!chrome.ok || chrome.edges !== 4 || chrome.corners !== 4 || chrome.layers < 2) {
    await page.screenshot({ path: path.join(runsDir, 'tb-collage-inline-fail.png') });
    process.exit(4);
  }

  /* 裁左边：拖 edge-w */
  const box = await page.locator('#collageStage .collage-layer.is-sel').boundingBox();
  const edge = await page.locator('#collageStage .collage-layer.is-sel [data-col-edge="w"]').boundingBox();
  if (box && edge) {
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + box.width * 0.25, edge.y + edge.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(200);

  const afterCrop = await page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer.is-sel');
    return el ? { w: el.style.width, left: el.style.left } : null;
  });
  console.log('afterCrop', afterCrop);

  /* 角缩放 */
  const se = await page.locator('#collageStage .collage-layer.is-sel [data-col-handle="se"]').boundingBox();
  if (se) {
    await page.mouse.move(se.x + 4, se.y + 4);
    await page.mouse.down();
    await page.mouse.move(se.x + 40, se.y + 20, { steps: 6 });
    await page.mouse.up();
  }

  await page.click('#btnColDown');
  await page.click('#btnColUp');

  const beforeDel = await page.locator('#collageStage .collage-layer').count();
  await page.keyboard.press('Delete');
  const afterDel = await page.locator('#collageStage .collage-layer').count();
  console.log('del', { beforeDel, afterDel });
  if (!(afterDel === beforeDel - 1)) {
    console.error('FAIL delete');
    process.exit(5);
  }

  await page.screenshot({ path: path.join(runsDir, 'tb-collage-inline-ok.png') });
  await page.locator('#btnCollageClose').click({ force: true });

  if (errors.length) {
    console.error('PAGE_ERRORS', errors);
    process.exit(6);
  }
  console.log('PASS inline crop smoke');
  await browser.close();
  try { fs.unlinkSync(pngA); fs.unlinkSync(pngB); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
