/**
 * 回归：竖图层贴顶后仍可继续上移（y < -30），下方画面能跟上来。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, d) {
  if (!cond) {
    console.error('FAIL', msg, d || '');
    process.exit(1);
  }
}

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

  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 100;
    c.height = 220;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c33';
    ctx.fillRect(0, 0, 100, 220);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 180, 100, 40); /* 底部白条，上移后应进入画布 */
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = path.join(runsDir, 'tb-drag-up.png');
  fs.writeFileSync(png, Buffer.from(b64, 'base64'));
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(600);

  const layer = page.locator('#collageStage .collage-layer').first();
  await layer.click({ force: true });

  /* 先贴顶 */
  for (let i = 0; i < 8; i++) {
    const st = await page.locator('#collageStage').boundingBox();
    const box = await layer.boundingBox();
    if (!st || !box) break;
    const gap = box.y - st.y;
    if (gap <= 1) break;
    const cx = box.x + box.width / 2;
    const cy = box.y + Math.min(50, box.height * 0.35);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - gap, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(60);
  }

  const atTop = await layer.boundingBox();
  const stage = await page.locator('#collageStage').boundingBox();
  assert(atTop && stage && atTop.y - stage.y <= 2, 'should reach top first');

  /* 再猛上拖（超过旧 -30% 限制） */
  const cx = atTop.x + atTop.width / 2;
  const cy = atTop.y + Math.min(50, atTop.height * 0.35);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy - Math.round(stage.height * 0.55), { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(120);

  const after = await layer.boundingBox();
  const movedUp = stage.y - after.y; /* 图层顶超出画布顶的像素 */
  console.log({ movedUp, layerTop: after.y, stageTop: stage.y, layerH: after.height });
  assert(movedUp > stage.height * 0.35, 'must move well past old -30% clamp', { movedUp, need: stage.height * 0.35 });

  await page.screenshot({ path: path.join(runsDir, 'tb-drag-up-ok.png') });
  console.log('PASS drag-up smoke');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => { console.error(e); process.exit(1); });
