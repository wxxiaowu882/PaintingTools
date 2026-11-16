/**
 * 拼图层投影：选中可切无/轻/标准/重；舞台 CSS 有影；导出像素在图层下沿外侧应明显变暗。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PAGE =
  'http://127.0.0.1:18080/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?_colsh=' +
  Date.now();
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');

  await page.locator('#colBg').evaluate((el) => {
    el.value = '#f0ebe3';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 220;
    c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, 220, 160);
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = path.join(runsDir, 'tb-shadow-tmp.png');
  fs.writeFileSync(png, Buffer.from(b64, 'base64'));
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(500);
  await page.locator('#collageStage .collage-layer').first().click({ force: true });

  await page.locator('#colShadowBtns [data-col-shadow="deep"]').click();
  await page.waitForTimeout(80);
  const afterUi = await page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer');
    const layer = typeof selectedCollageLayer === 'function' ? selectedCollageLayer() : null;
    const on = document.querySelector('#colShadowBtns [data-col-shadow="deep"].is-on');
    return {
      attr: el && el.getAttribute('data-col-shadow'),
      boxShadow: el ? getComputedStyle(el).boxShadow : '',
      layerShadow: layer && layer.shadow,
      deepOn: !!on
    };
  });
  assert(afterUi.attr === 'deep', '舞台 data-col-shadow=deep', afterUi);
  assert(afterUi.layerShadow === 'deep', '图层字段 shadow=deep', afterUi);
  assert(afterUi.deepOn, '重按钮高亮', afterUi);
  assert(afterUi.boxShadow && afterUi.boxShadow !== 'none', 'CSS 有投影', afterUi);

  await page.screenshot({
    path: path.join(runsDir, 'tb-collage-shadow-deep-ui.png'),
    fullPage: false
  });

  const px = await page.evaluate(async () => {
    const st = collageState;
    if (!st || !st.layers[0]) return null;
    st.bg = '#f0ebe3';
    st.layers[0].x = 22;
    st.layers[0].y = 18;
    st.layers[0].w = 48;
    st.layers[0].radius = 6;

    async function sampleUrl(shadow) {
      st.layers[0].shadow = shadow;
      const url = await exportCollageDataUrl(normalizeCollageState(st));
      const im = new Image();
      await new Promise((res, rej) => {
        im.onload = res;
        im.onerror = rej;
        im.src = url;
      });
      const c = document.createElement('canvas');
      c.width = im.naturalWidth;
      c.height = im.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(im, 0, 0);
      /* 按导出后几何：flush 可能贴顶，扫描整图找「比底色明显更暗」的最小亮度作对照 */
      let minLum = 999;
      let minAt = null;
      const step = 4;
      for (let y = 0; y < c.height; y += step) {
        for (let x = 0; x < c.width; x += step) {
          const d = ctx.getImageData(x, y, 1, 1).data;
          const lum = (d[0] + d[1] + d[2]) / 3;
          if (lum < minLum) {
            minLum = lum;
            minAt = { x, y, rgb: [d[0], d[1], d[2]] };
          }
        }
      }
      /* 另采：图层矩形下沿外 12px（用 normalize 后的百分比估算，贴顶后 y≈0） */
      const L = normalizeCollageLayer(st.layers[0]);
      const dw = (L.w / 100) * c.width;
      const dh = dw * (160 / 220);
      const dx = (L.x / 100) * c.width;
      let dy = (L.y / 100) * c.height;
      /* flushCollageLayersToTop 在 export 内会改 y；用扫描到的白块底边更稳 */
      const cx = Math.floor(dx + dw * 0.5);
      let whiteBottom = 0;
      for (let y = 0; y < c.height; y++) {
        const d = ctx.getImageData(cx, y, 1, 1).data;
        if (d[0] > 250 && d[1] > 250 && d[2] > 250) whiteBottom = y;
      }
      const belowY = Math.min(c.height - 2, whiteBottom + 14);
      const b = ctx.getImageData(cx, belowY, 1, 1).data;
      return {
        minLum,
        minAt,
        whiteBottom,
        belowY,
        below: [b[0], b[1], b[2]],
        lumBelow: (b[0] + b[1] + b[2]) / 3,
        size: [c.width, c.height],
        dy
      };
    }

    const off = await sampleUrl('off');
    const deep = await sampleUrl('deep');
    return { off, deep };
  });

  assert(px && px.off && px.deep, '导出采样', px);
  assert(px.deep.minLum < 200, '重影导出应有明显暗区', px.deep);
  assert(px.deep.lumBelow < px.off.lumBelow - 12, '图层下沿外侧重影应比无影更暗', px);
  assert(px.off.minLum > 220, '无影时不应有很暗的投影区', px.off);

  await browser.close();
  try {
    fs.unlinkSync(png);
  } catch (_e) {}
  console.log('PASS collage shadow', {
    ui: afterUi.attr,
    offBelow: px.off.lumBelow,
    deepBelow: px.deep.lumBelow,
    deepMin: px.deep.minLum
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
