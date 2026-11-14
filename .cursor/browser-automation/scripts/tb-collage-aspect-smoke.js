/**
 * 拼图剪裁比例冒烟：非方图不得显示成正方形；剪边后比例跟真实像素走。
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
    console.error('FAIL:', msg, detail || '');
    process.exit(1);
  }
}
function near(a, b, tol) {
  return Math.abs(a - b) <= tol;
}

async function openCollage(page) {
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
}

async function makePng(page, w, h, filePath) {
  const b64 = await page.evaluate(({ w, h }) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#a33';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2a6';
    ctx.fillRect(0, 0, Math.floor(w / 2), Math.floor(h / 2));
    ctx.fillStyle = '#fff';
    ctx.font = '20px sans-serif';
    ctx.fillText(w + 'x' + h, 8, 28);
    return c.toDataURL('image/png').split(',')[1];
  }, { w, h });
  fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
}

async function layerMetrics(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer.is-sel')
      || document.querySelector('#collageStage .collage-layer');
    if (!el) return null;
    el.classList.add('is-sel');
    const r = el.getBoundingClientRect();
    const img = el.querySelector('img');
    return {
      boxW: r.width,
      boxH: r.height,
      ratio: r.width / Math.max(1, r.height),
      natW: img ? img.naturalWidth : 0,
      natH: img ? img.naturalHeight : 0
    };
  });
}

async function cropEdge(page, side, deltaPx) {
  const edge = page.locator('#collageStage .collage-layer.is-sel [data-col-edge="' + side + '"]');
  const box = await edge.boundingBox();
  assert(box, 'edge missing ' + side);
  const x0 = box.x + box.width / 2;
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  if (side === 'w' || side === 'e') await page.mouse.move(x0 + deltaPx, y0, { steps: 10 });
  else await page.mouse.move(x0, y0 + deltaPx, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await openCollage(page);

  /* —— 1) 横向 240×120：插入后必须约 2:1，不得方 —— */
  const wide = path.join(runsDir, 'tb-aspect-wide.png');
  await makePng(page, 240, 120, wide);
  await page.locator('#collageFilePick').setInputFiles([wide]);
  await page.waitForTimeout(700);
  let m = await layerMetrics(page);
  console.log('wide_full', m);
  assert(m && m.natW === 240 && m.natH === 120, 'nat size wide', m);
  assert(near(m.ratio, 2, 0.18), 'wide full must ~2:1 not square', m);
  await page.screenshot({ path: path.join(runsDir, 'tb-aspect-wide-full.png') });

  /* 剪左边约一半显示宽：240×120 的左半剪完应接近方 */
  const boxBefore = await page.locator('#collageStage .collage-layer.is-sel').boundingBox();
  await cropEdge(page, 'w', Math.round((boxBefore.width || 200) * 0.45));
  m = await layerMetrics(page);
  console.log('wide_crop_w', m);
  assert(near(m.ratio, 1, 0.25), 'half-width crop of 2:1 should ~square', m);

  /* 重置：再插一张竖图测（删后重插） */
  await page.keyboard.press('Delete');
  await page.waitForTimeout(100);

  const tall = path.join(runsDir, 'tb-aspect-tall.png');
  await makePng(page, 100, 200, tall);
  await page.locator('#collageFilePick').setInputFiles([tall]);
  await page.waitForTimeout(700);
  m = await layerMetrics(page);
  console.log('tall_full', m);
  assert(m && m.natW === 100 && m.natH === 200, 'nat size tall', m);
  assert(near(m.ratio, 0.5, 0.12), 'tall full must ~1:2 not square', m);
  await page.screenshot({ path: path.join(runsDir, 'tb-aspect-tall-full.png') });

  /* 剪顶边：高度变短 → 比例应变宽（ratio 变大），但不得被锁死成 1 */
  const tallBox = await page.locator('#collageStage .collage-layer.is-sel').boundingBox();
  await cropEdge(page, 'n', Math.round((tallBox.height || 200) * 0.35));
  m = await layerMetrics(page);
  console.log('tall_crop_n', m);
  assert(m.ratio > 0.55 && m.ratio < 0.95, 'top crop of portrait should widen but stay non-square', m);

  /* 角缩放：比例应保持 */
  const beforeScale = m.ratio;
  const se = await page.locator('#collageStage .collage-layer.is-sel [data-col-handle="se"]').boundingBox();
  assert(se, 'se handle');
  await page.mouse.move(se.x + 4, se.y + 4);
  await page.mouse.down();
  await page.mouse.move(se.x + 50, se.y + 50, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  m = await layerMetrics(page);
  console.log('after_scale', m);
  assert(near(m.ratio, beforeScale, 0.12), 'corner scale must keep aspect', { beforeScale, m });

  /* 保存导出后预览也不是被错误压方（抽查 dataURL 解码尺寸比） */
  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  const exportRatio = await page.evaluate(() => new Promise((resolve) => {
    const img = document.querySelector('#previewFrame img, #previewImg, .preview-frame img');
    const src = img ? img.getAttribute('src') : '';
    if (!src) return resolve(null);
    const im = new Image();
    im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight, ratio: im.naturalWidth / im.naturalHeight });
    im.onerror = () => resolve(null);
    im.src = src;
  }));
  console.log('export_canvas', exportRatio);
  assert(exportRatio && exportRatio.w > 0, 'export preview exists', exportRatio);
  /* 画布本身可能是 1:1；图层是竖图剪裁，不要求整画布非方，只要求无 pageerror */

  if (errors.length) {
    console.error('PAGE_ERRORS', errors);
    process.exit(2);
  }
  console.log('PASS aspect smoke');
  await browser.close();
  try {
    fs.unlinkSync(wide);
    fs.unlinkSync(tall);
  } catch (_e) {}
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
