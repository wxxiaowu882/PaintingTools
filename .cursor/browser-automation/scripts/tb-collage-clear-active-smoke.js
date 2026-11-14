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

  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 60;
    c.height = 60;
    c.getContext('2d').fillRect(0, 0, 60, 60);
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = path.join(runsDir, 'tb-clear-tmp.png');
  fs.writeFileSync(png, Buffer.from(b64, 'base64'));
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(400);
  await page.locator('#collageStage .collage-layer').first().click({ force: true });
  let on = await page.evaluate(() => ({
    sel: !!document.querySelector('.collage-layer.is-sel'),
    guides: !!document.getElementById('collageGuides')?.classList.contains('is-on')
  }));
  console.log('after_select', on);
  if (!on.sel) throw new Error('not selected');

  const wrap = await page.locator('.collage-stage-wrap').boundingBox();
  await page.mouse.click(wrap.x + 8, wrap.y + 8);
  await page.waitForTimeout(120);
  on = await page.evaluate(() => ({
    sel: !!document.querySelector('.collage-layer.is-sel'),
    guides: !!document.getElementById('collageGuides')?.classList.contains('is-on'),
    mask: !!document.getElementById('collageMask')?.classList.contains('open')
  }));
  console.log('after_blank', on);
  if (on.sel || on.guides) {
    console.error('FAIL still active');
    process.exit(2);
  }
  if (!on.mask) {
    console.error('FAIL closed editor');
    process.exit(3);
  }
  console.log('PASS clear active');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
