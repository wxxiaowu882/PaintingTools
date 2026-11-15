/**
 * 保存拼图后：编辑贴图画布比例须跟拼图（如 3:4）一致，不得仍按方框 fill 压扁。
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
    ctx.fillStyle = '#3a6ea5';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9a86c';
    ctx.fillRect(8, 8, Math.max(4, w - 16), Math.max(4, h - 16));
    return c.toDataURL('image/png').split(',')[1];
  }, { w, h });
  fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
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
  await page.waitForTimeout(300);

  const before = await page.locator('#previewFrame').boundingBox();
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.click('[data-col-ratio="3:4"]');
  await page.waitForTimeout(120);

  const png = path.join(runsDir, 'tb-preview-aspect-sync.png');
  await makePng(page, 120, 160, png);
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(600);

  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  await page.waitForTimeout(400);

  const after = await page.locator('#previewFrame').boundingBox();
  const meta = await page.evaluate(() => {
    const f = document.getElementById('previewFrame');
    const img = document.getElementById('previewImg');
    return {
      fw: f?.style.width,
      fh: f?.style.height,
      fit: img?.style.objectFit || '',
      srcOk: !!(img && img.getAttribute('src'))
    };
  });
  const ratio = after.height / Math.max(1, after.width);
  console.log({ before: { w: before.width, h: before.height }, after: { w: after.width, h: after.height }, ratio, meta });

  if (!meta.srcOk) {
    console.error('FAIL no preview src after save');
    process.exit(2);
  }
  if (!(ratio > 1.2 && ratio < 1.45)) {
    console.error('FAIL preview frame not ~3:4 after collage save');
    process.exit(3);
  }
  if (!(after.height > before.height * 1.12)) {
    console.error('FAIL preview should grow taller vs square source');
    process.exit(4);
  }

  console.log('PASS collage preview aspect sync');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
