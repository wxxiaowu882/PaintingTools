/**
 * 硬验收：源图顶白边在拼图里顶出画布/顶裁遮住后，保存到贴图预览不得再露白。
 * 覆盖：负 y 溢出、顶边虚拟剪裁、Ctrl 拉高后再保存。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

async function makeWhiteTopPng(page, filePath) {
  const b64 = await page.evaluate(() => {
    const w = 400;
    const h = 500;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    /* 顶部 22% 纯白 = 要遮住的白边；下方蓝色内容 */
    const band = Math.floor(h * 0.22);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, band);
    ctx.fillStyle = '#1a6fbf';
    ctx.fillRect(0, band, w, h - band);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, band, w, 6);
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
}

async function openCollage(page) {
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.waitForTimeout(200);
}

async function insertPng(page, filePath) {
  await page.locator('#collageFilePick').setInputFiles([filePath]);
  await page.waitForTimeout(700);
  await page.waitForSelector('#collageStage .collage-layer');
}

async function saveAndReadPreviewTop(page) {
  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const img = document.getElementById('previewImg');
    const frame = document.getElementById('previewFrame');
    const cs = getComputedStyle(img);
    return new Promise((resolve) => {
      const probe = new Image();
      probe.onload = () => {
        const fw = Math.round(parseFloat(frame.style.width) || frame.getBoundingClientRect().width);
        const fh = Math.round(parseFloat(frame.style.height) || frame.getBoundingClientRect().height);
        const c = document.createElement('canvas');
        c.width = Math.max(8, fw);
        c.height = Math.max(8, fh);
        const ctx = c.getContext('2d');
        ctx.drawImage(probe, 0, 0, c.width, c.height);
        const sampleRows = Math.min(12, c.height);
        let whiteRows = 0;
        let blueHits = 0;
        for (let y = 0; y < sampleRows; y++) {
          const d = ctx.getImageData(0, y, c.width, 1).data;
          let white = 0;
          let blue = 0;
          for (let x = 0; x < c.width; x++) {
            const r = d[x * 4];
            const g = d[x * 4 + 1];
            const b = d[x * 4 + 2];
            if (r > 235 && g > 235 && b > 235) white++;
            if (b > 140 && r < 80 && g < 140) blue++;
          }
          if (white / c.width > 0.55) whiteRows++;
          if (blue / c.width > 0.2) blueHits++;
        }
        /* 导出原图像素顶行 */
        const c2 = document.createElement('canvas');
        c2.width = probe.naturalWidth;
        c2.height = 8;
        const ctx2 = c2.getContext('2d');
        ctx2.drawImage(probe, 0, 0);
        const top = ctx2.getImageData(0, 0, c2.width, 1).data;
        let exportWhite = 0;
        let exportBlue = 0;
        for (let x = 0; x < c2.width; x++) {
          const r = top[x * 4];
          const g = top[x * 4 + 1];
          const b = top[x * 4 + 2];
          if (r > 235 && g > 235 && b > 235) exportWhite++;
          if (b > 140 && r < 80 && g < 140) exportBlue++;
        }
        resolve({
          fit: cs.objectFit,
          pos: cs.objectPosition,
          fw,
          fh,
          natW: probe.naturalWidth,
          natH: probe.naturalHeight,
          previewWhiteRows: whiteRows,
          previewBlueHits: blueHits,
          exportTopWhiteFrac: exportWhite / c2.width,
          exportTopBlueFrac: exportBlue / c2.width
        });
      };
      probe.onerror = () => resolve({ err: 'load' });
      probe.src = img.getAttribute('src') || '';
    });
  });
}

async function assertEditorNoLeak(page, label) {
  const leak = await page.evaluate(() => {
    const stage = document.getElementById('collageStage');
    const clip = document.getElementById('collageStageClip');
    const wrap = document.querySelector('.collage-stage-wrap');
    if (!stage || !clip || !wrap) return { err: 'no stage/clip/wrap' };
    const sr = stage.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const hits = [];
    for (const frac of [0.2, 0.5, 0.8]) {
      const x = sr.left + sr.width * frac;
      const aboveY = sr.top - 6;
      if (aboveY < wr.top) {
        hits.push(false);
        continue;
      }
      const above = document.elementFromPoint(x, aboveY);
      hits.push(!!(above && above.closest && above.closest('.collage-layer')));
    }
    return {
      hasClip: true,
      align: getComputedStyle(wrap).alignItems,
      stageAboveWrap: sr.top < wr.top - 0.5,
      clipPath: getComputedStyle(clip).clipPath,
      anyLeak: hits.some(Boolean),
      hits
    };
  });
  assert(!leak.err, label + ' stage/clip missing', leak);
  assert(leak.align === 'flex-start', label + ' wrap must flex-start (avoid center overflow)', leak);
  assert(!leak.stageAboveWrap, label + ' stage must not stick above wrap', leak);
  assert(!leak.anyLeak, label + ' collage editor must clip overflow (no hit above stage)', leak);
}

async function caseNegativeY(page, png) {
  console.log('--- case A: negative y hide white ---');
  await openCollage(page);
  await insertPng(page, png);
  const ok = await page.evaluate(() => {
    const api = window.__TB_COLLAGE__;
    if (!api) return false;
    /* 铺满宽，大幅上移，把顶白边顶出画布 */
    return api.patchSelected({ x: 0, w: 100, y: -28 });
  });
  assert(ok, 'patchSelected negative y');
  const st = await page.evaluate(() => window.__TB_COLLAGE__.getState());
  assert(st && st.layers[0].y <= -20, 'layer y still negative', st && st.layers[0]);
  await assertEditorNoLeak(page, 'A');
  await page.screenshot({ path: path.join(runsDir, 'tb-overflow-neg-y-collage.png') });
  const meta = await saveAndReadPreviewTop(page);
  console.log('A', meta);
  assert(!meta.err, 'preview load', meta);
  assert(meta.exportTopWhiteFrac < 0.15, 'export top must not be white', meta);
  assert(meta.previewWhiteRows <= 1, 'preview top rows must not be white band', meta);
  assert(meta.exportTopBlueFrac > 0.15 || meta.previewBlueHits > 0, 'content blue should show at top', meta);
}

async function caseTopCrop(page, png) {
  console.log('--- case B: top crop hide white ---');
  await openCollage(page);
  await insertPng(page, png);
  const ok = await page.evaluate(() => {
    const api = window.__TB_COLLAGE__;
    if (!api) return false;
    return api.patchSelected({
      x: 0,
      y: 0,
      w: 100,
      crop: { L: 0, T: 0.22, R: 1, B: 1 }
    });
  });
  assert(ok, 'patchSelected top crop');
  await page.screenshot({ path: path.join(runsDir, 'tb-overflow-crop-collage.png') });
  const meta = await saveAndReadPreviewTop(page);
  console.log('B', meta);
  assert(meta.exportTopWhiteFrac < 0.15, 'crop export top not white', meta);
  assert(meta.previewWhiteRows <= 1, 'crop preview top not white', meta);
}

async function casePositiveYFlush(page, png) {
  console.log('--- case D: positive y top blank must flush on save ---');
  await openCollage(page);
  await insertPng(page, png);
  const ok = await page.evaluate(() => {
    const api = window.__TB_COLLAGE__;
    if (!api) return false;
    /* 模拟「看着贴顶、实际 y>0 留底色空带」 */
    return api.patchSelected({ x: 0, w: 100, y: 8, crop: { L: 0, T: 0.22, R: 1, B: 1 } });
  });
  assert(ok, 'patchSelected positive y');
  const meta = await saveAndReadPreviewTop(page);
  console.log('D', meta);
  assert(meta.exportTopWhiteFrac < 0.15, 'D export not white', meta);
  assert(meta.previewWhiteRows <= 1, 'D preview not white', meta);
  /* 顶行应有内容（蓝），不能整行暗底 */
  const top = await page.evaluate(() => {
    const img = document.getElementById('previewImg');
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth;
        c.height = 1;
        const ctx = c.getContext('2d');
        ctx.drawImage(im, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, 1).data;
        let dark = 0;
        let other = 0;
        for (let x = 0; x < c.width; x++) {
          const r = d[x * 4];
          const g = d[x * 4 + 1];
          const b = d[x * 4 + 2];
          if (r < 45 && g < 40 && b < 40) dark++;
          else other++;
        }
        resolve({ darkFrac: dark / c.width, otherFrac: other / c.width });
      };
      im.src = img.src;
    });
  });
  console.log('D_top', top);
  assert(top.otherFrac > 0.2, 'D top row must be content not empty bg', top);
}

async function caseGrowThenNegativeY(page, png) {
  console.log('--- case C: Ctrl grow height + negative y ---');
  await openCollage(page);
  await insertPng(page, png);
  await page.keyboard.down('Control');
  const sBox = await page.locator('[data-canvas-handle="s"]').boundingBox();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + 150, { steps: 14 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const ok = await page.evaluate(() => window.__TB_COLLAGE__.patchSelected({ x: 0, w: 100, y: -32 }));
  assert(ok, 'patch after grow');
  const st = await page.evaluate(() => window.__TB_COLLAGE__.getState());
  assert(st.stageH > 720 || st.aspectH > st.aspectW, 'canvas grew', st);
  await assertEditorNoLeak(page, 'C');
  await page.screenshot({ path: path.join(runsDir, 'tb-overflow-grow-collage.png') });
  const meta = await saveAndReadPreviewTop(page);
  console.log('C', meta);
  assert(meta.exportTopWhiteFrac < 0.15, 'grow+neg export top not white', meta);
  assert(meta.previewWhiteRows <= 1, 'grow+neg preview top not white', meta);
  assert(meta.fh > meta.fw * 1.05, 'preview should stay taller after grow', meta);
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1400, height: 1000 });
  const png = path.join(runsDir, 'tb-overflow-white-top.png');
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await makeWhiteTopPng(page, png);

  await caseNegativeY(page, png);
  await caseTopCrop(page, png);
  await caseGrowThenNegativeY(page, png);
  await casePositiveYFlush(page, png);

  console.log('PASS overflow clip smoke (A/B/C/D)');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
