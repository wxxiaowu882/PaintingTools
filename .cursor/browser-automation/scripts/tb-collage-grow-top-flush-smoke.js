/**
 * Ctrl 拉高画布 + 图层贴顶 → 保存后编辑预览须贴顶，且画布比例跟导出图一致。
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
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, w, Math.max(12, Math.floor(h * 0.18)));
    ctx.fillStyle = '#2266aa';
    ctx.fillRect(0, Math.max(12, Math.floor(h * 0.18)), w, h);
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
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');

  const png = path.join(runsDir, 'tb-grow-flush-layer.png');
  await makePng(page, 240, 240, png);
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(600);

  const box = await page.locator('#collageStage .collage-layer').first().boundingBox();
  const stageBox = await page.locator('#collageStage').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 16);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + 24 + box.width / 2, stageBox.y + 4, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(120);

  await page.keyboard.down('Control');
  const sBox = await page.locator('[data-canvas-handle="s"]').boundingBox();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + 160, { steps: 16 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);

  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  await page.waitForTimeout(700);

  const meta = await page.evaluate(() => {
    const frame = document.getElementById('previewFrame');
    const img = document.getElementById('previewImg');
    const cs = getComputedStyle(img);
    const fw = parseFloat(frame.style.width) || 0;
    const fh = parseFloat(frame.style.height) || 0;
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(fw));
    c.height = Math.max(1, Math.round(fh));
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    let firstRed = -1;
    for (let y = 0; y < Math.min(30, c.height); y++) {
      const d = ctx.getImageData(0, y, c.width, 1).data;
      let red = 0;
      for (let x = 0; x < c.width; x++) {
        if (d[x * 4] > 200 && d[x * 4 + 1] < 90 && d[x * 4 + 2] < 90) red++;
      }
      if (red / c.width > 0.12) {
        firstRed = y;
        break;
      }
    }
    return {
      fit: cs.objectFit,
      pos: cs.objectPosition,
      fw,
      fh,
      nw,
      nh,
      ratioDelta: nw > 0 ? Math.abs(fw / fh - nw / nh) : 99,
      firstRed
    };
  });
  console.log(meta);
  if (!String(meta.pos || '').includes('0%') && !String(meta.pos || '').startsWith('50% 0')) {
    /* 允许 "50% 0%" 或 "50% 0px" */
    const m = String(meta.pos || '').match(/([\d.]+)%\s+([\d.]+)%/);
    if (!(m && Number(m[2]) <= 1)) {
      console.error('FAIL object-position should top-align for collage', meta.pos);
      process.exit(2);
    }
  }
  if (meta.firstRed !== 0) {
    console.error('FAIL preview top not flush (firstRed=' + meta.firstRed + ')');
    process.exit(3);
  }
  if (!(meta.ratioDelta < 0.012)) {
    console.error('FAIL frame/export ratio mismatch', meta.ratioDelta);
    process.exit(4);
  }
  console.log('PASS grow top flush');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
