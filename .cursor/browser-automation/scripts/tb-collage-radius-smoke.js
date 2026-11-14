const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PAGE =
  'http://127.0.0.1:18080/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html';
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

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

  await page.locator('#colBg').evaluate((el) => {
    el.value = '#00ff00';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 200;
    const x = c.getContext('2d');
    x.fillStyle = '#ff0000';
    x.fillRect(0, 0, 200, 200);
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = path.join(runsDir, 'tb-radius-tmp.png');
  fs.writeFileSync(png, Buffer.from(b64, 'base64'));
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(500);
  await page.locator('#collageStage .collage-layer').first().click({ force: true });

  await page.locator('#colRadius').fill('50');
  await page.waitForTimeout(80);
  const cssR = await page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer');
    return el ? getComputedStyle(el).borderRadius : '';
  });
  console.log('cssRadius', cssR);
  if (!cssR || cssR === '0px') {
    console.error('FAIL no border-radius in editor');
    process.exit(2);
  }

  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  await page.waitForTimeout(200);

  const sample = await page.evaluate(async () => {
    const img = document.getElementById('previewImg');
    const src = img && img.getAttribute('src');
    if (!src) return null;
    const im = new Image();
    await new Promise((res, rej) => { im.onload = res; im.onerror = rej; im.src = src; });
    const c = document.createElement('canvas');
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(im, 0, 0);
    const corner = ctx.getImageData(2, 2, 1, 1).data;
    const mid = ctx.getImageData(Math.floor(c.width * 0.25), Math.floor(c.height * 0.25), 1, 1).data;
    return {
      corner: [corner[0], corner[1], corner[2]],
      mid: [mid[0], mid[1], mid[2]]
    };
  });
  console.log('sample', sample);
  /* 角应为绿底，中心偏红 */
  const cornerGreen = sample.corner[1] > 180 && sample.corner[0] < 80;
  const midRed = sample.mid[0] > 180 && sample.mid[1] < 80;
  if (!cornerGreen || !midRed) {
    console.error('FAIL export radius clip', sample);
    process.exit(3);
  }
  console.log('PASS radius smoke');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
