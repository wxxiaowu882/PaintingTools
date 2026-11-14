/**
 * 回归：图层 y=0 贴顶保存后，导出图顶部不得露底色白条；再开编辑仍贴顶。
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');

  /* 底色浅灰 + 左侧贴顶红图 + 右侧贴顶蓝图 */
  const injected = await page.evaluate(async () => {
    function mk(w, h, color) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      return c.toDataURL('image/png');
    }
    /* 通过隐藏 input 不好直接塞 state：把 collage 状态挂到可测路径 —
       这里触发 colBg 并直接改内存：页面未暴露 API，用 DataTransfer 插图后改 DOM 对应 state 较难。
       改为：插两张图，再在控制台无法访问闭包… 用 file input + 随后指针把 y 拖到 0。 */

    return {
      red: mk(120, 200, '#e23'),
      blue: mk(120, 200, '#28c'),
      bg: '#c4c4c4'
    };
  });

  function writeDataUrl(p, dataUrl) {
    fs.writeFileSync(p, Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  const redPath = path.join(runsDir, 'tb-flush-red.png');
  const bluePath = path.join(runsDir, 'tb-flush-blue.png');
  writeDataUrl(redPath, injected.red);
  writeDataUrl(bluePath, injected.blue);

  await page.locator('#colBg').evaluate((el, bg) => {
    el.value = bg;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, injected.bg);

  await page.locator('#collageFilePick').setInputFiles([redPath, bluePath]);
  await page.waitForTimeout(700);

  assert((await page.locator('#collageStage .collage-layer').count()) >= 2, 'need 2 layers');

  async function dragLayerBy(idx, dx, dy) {
    const layer = page.locator('#collageStage .collage-layer').nth(idx);
    const box = await layer.boundingBox();
    assert(box, 'layer box ' + idx);
    const cx = box.x + box.width / 2;
    const cy = box.y + Math.min(40, box.height / 3);
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + dx, cy + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
  }
  /* 蓝图（上层）拖到右侧，避免盖住左上采样点 */
  const stageBox = await page.locator('#collageStage').boundingBox();
  await dragLayerBy(1, Math.round((stageBox.width || 400) * 0.42), 0);

  /* 两层都拖到贴顶 */
  async function dragLayerToTop(idx) {
    for (let i = 0; i < 10; i++) {
      const st = await page.locator('#collageStage').boundingBox();
      const box = await page.locator('#collageStage .collage-layer').nth(idx).boundingBox();
      if (!st || !box) break;
      const gap = box.y - st.y;
      if (gap <= 1) break;
      await dragLayerBy(idx, 0, -gap);
    }
  }
  await dragLayerToTop(0);
  await dragLayerToTop(1);

  /* 编辑态：左层顶缝 */
  const before = await page.evaluate(() => {
    const stage = document.getElementById('collageStage').getBoundingClientRect();
    const a = document.querySelectorAll('#collageStage .collage-layer')[0].getBoundingClientRect();
    return { gap: a.y - stage.y };
  });
  console.log('editor_gap_before_save', before);
  assert(before.gap <= 2, 'editor should be flush before save', before);

  await page.screenshot({ path: path.join(runsDir, 'tb-flush-editor-before.png') });
  await page.click('#btnCollageSave');
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  await page.waitForTimeout(300);

  /* 导出图：左上角采样不得是底色灰 */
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
    /* 左列中线顶部 0..6 行 */
    const x = Math.floor(c.width * 0.18);
    const rows = [];
    for (let y = 0; y < 8; y++) {
      const d = ctx.getImageData(x, y, 1, 1).data;
      rows.push({ y, r: d[0], g: d[1], b: d[2] });
    }
    return { w: c.width, h: c.height, rows };
  });
  console.log('export_top_sample', sample);
  assert(sample && sample.rows, 'export sample');
  const top = sample.rows[0];
  /* 红图层约 #e23 → r 高；底色 #c4c4c4 三通道接近 */
  const isGray = Math.abs(top.r - top.g) < 20 && Math.abs(top.g - top.b) < 20 && top.r > 150;
  const isRedish = top.r > 160 && top.r - top.g > 40;
  assert(isRedish && !isGray, 'export top must be red content not gray gap', top);

  /* 再开编辑：仍贴顶 */
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => {
    const stage = document.getElementById('collageStage').getBoundingClientRect();
    const a = document.querySelectorAll('#collageStage .collage-layer')[0].getBoundingClientRect();
    return { gap: a.y - stage.y };
  });
  console.log('editor_gap_reopen', after);
  assert(after.gap <= 2, 'reopen editor must stay flush', after);
  await page.screenshot({ path: path.join(runsDir, 'tb-flush-editor-reopen.png') });

  if (errors.length) {
    console.error(errors);
    process.exit(2);
  }
  console.log('PASS top-flush smoke');
  await browser.close();
  try { fs.unlinkSync(redPath); fs.unlinkSync(bluePath); } catch (_e) {}
}

main().catch((e) => { console.error(e); process.exit(1); });
