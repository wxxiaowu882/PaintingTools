/**
 * Ctrl 拖画布边框：画布变大，图层相对画布的像素位置/尺寸应保持（剪裁语义，不跟着伸缩）。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

async function makePng(page, w, h, filePath) {
  const b64 = await page.evaluate(({ w, h }) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#cc3344';
    ctx.fillRect(0, 0, w, h);
    return c.toDataURL('image/png').split(',')[1];
  }, { w, h });
  fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
}

async function layerBoxInStage(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer');
    const st = document.getElementById('collageStage');
    if (!el || !st) return null;
    const er = el.getBoundingClientRect();
    const sr = st.getBoundingClientRect();
    return {
      left: er.left - sr.left,
      top: er.top - sr.top,
      width: er.width,
      height: er.height
    };
  });
}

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
  await page.waitForTimeout(200);

  const png = path.join(runsDir, 'tb-canvas-resize-layer.png');
  await makePng(page, 180, 120, png);
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(500);

  /* 挪到非贴顶位置，才能暴露「百分比未重算 → 跟着画布漂移」 */
  const box = await page.locator('#collageStage .collage-layer').first().boundingBox();
  const stageBox0 = await page.locator('#collageStage').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(stageBox0.x + stageBox0.width * 0.28, stageBox0.y + stageBox0.height * 0.32, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(120);

  const before = await page.locator('#collageStage').boundingBox();
  const layerBefore = await layerBoxInStage(page);
  if (!layerBefore) throw new Error('no layer before resize');

  /* Ctrl + SE 扩大 */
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
  const layerAfterSe = await layerBoxInStage(page);
  console.log({
    before: { w: before.width, h: before.height },
    after: { w: after.width, h: after.height },
    layerBefore,
    layerAfterSe
  });
  if (!(after.width > before.width + 40)) {
    console.error('FAIL width');
    process.exit(2);
  }
  if (!(after.height > before.height + 30)) {
    console.error('FAIL height');
    process.exit(3);
  }
  if (!layerAfterSe) {
    console.error('FAIL missing layer after SE');
    process.exit(6);
  }
  if (Math.abs(layerAfterSe.left - layerBefore.left) > 2.5) {
    console.error('FAIL layer left drifted on SE grow', layerBefore.left, layerAfterSe.left);
    process.exit(7);
  }
  if (Math.abs(layerAfterSe.top - layerBefore.top) > 2.5) {
    console.error('FAIL layer top drifted on SE grow', layerBefore.top, layerAfterSe.top);
    process.exit(8);
  }
  if (Math.abs(layerAfterSe.width - layerBefore.width) > 2.5) {
    console.error('FAIL layer width scaled on SE grow', layerBefore.width, layerAfterSe.width);
    process.exit(9);
  }

  /* 再单独拖底边 */
  const midH = after.height;
  const layerMid = layerAfterSe;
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
  const layerAfterS = await layerBoxInStage(page);
  console.log('after_s', { h: after2.height, prev: midH, layerAfterS });
  if (!(after2.height > midH + 20)) {
    console.error('FAIL s-edge height');
    process.exit(4);
  }
  if (Math.abs(layerAfterS.top - layerMid.top) > 2.5) {
    console.error('FAIL layer top drifted on S grow', layerMid.top, layerAfterS.top);
    process.exit(10);
  }
  if (Math.abs(layerAfterS.width - layerMid.width) > 2.5) {
    console.error('FAIL layer width scaled on S grow', layerMid.width, layerAfterS.width);
    process.exit(11);
  }

  console.log('PASS canvas resize');
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
