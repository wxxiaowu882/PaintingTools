/**
 * 淘宝确认页 · 编辑拼图冒烟
 * - 未保存关闭不改父槽 src
 * - 保存拼图写入 draft.src + collage
 * - 再开可续编图层
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  process.env.TB_CONFIRM_URL ||
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;

const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function tinyPngDataUrl(r, g, b) {
  /* 1x1 PNG via canvas in page; here just marker for evaluate */
  return { r, g, b };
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
  await page.waitForTimeout(800);

  if (errors.length) {
    console.error('PAGE_ERRORS_ON_LOAD', errors);
    process.exit(2);
  }

  /* 打开第一张「编辑贴图」 */
  const editHit = page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first();
  await editHit.click({ force: true });

  await page.waitForSelector('#modalMask.open', { timeout: 8000 }).catch(() => null);
  const modalOpen = await page.evaluate(() => document.getElementById('modalMask')?.classList.contains('open'));
  if (!modalOpen) {
    console.error('FAIL: edit modal not open');
    await page.screenshot({ path: path.join(runsDir, 'tb-collage-fail-no-modal.png'), fullPage: true });
    await browser.close();
    process.exit(3);
  }

  const srcBefore = await page.evaluate(() => (window.__draftSrc = null, (typeof draft !== 'undefined' && draft) ? draft.src : ''));
  /* draft 在脚本闭包内不可见；读预览图 */
  const previewSrcBefore = await page.evaluate(() => {
    const img = document.querySelector('#previewFrame img, #previewImg, .preview-frame img');
    return img ? (img.getAttribute('src') || '') : '';
  });

  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open', { timeout: 5000 });
  const zOk = await page.evaluate(() => {
    const m = document.getElementById('collageMask');
    return m && getComputedStyle(m).zIndex !== 'auto' && Number(getComputedStyle(m).zIndex) >= 1100;
  });
  if (!zOk) console.warn('WARN: collage z-index may be low');

  /* 关闭不保存 */
  await page.locator('#btnCollageClose').click({ force: true });
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'));
  const previewSrcAfterClose = await page.evaluate(() => {
    const img = document.querySelector('#previewFrame img, #previewImg, .preview-frame img');
    return img ? (img.getAttribute('src') || '') : '';
  });
  if (previewSrcAfterClose !== previewSrcBefore) {
    console.error('FAIL: close without save changed preview src');
    console.error({ previewSrcBefore: previewSrcBefore.slice(0, 80), previewSrcAfterClose: previewSrcAfterClose.slice(0, 80) });
    await browser.close();
    process.exit(4);
  }

  /* 再开，用钩子注入图层并保存——若页面无钩子，在 evaluate 里模拟 File 读入路径：
     直接改：把 collageState 暴露到 window 供测试（仅当 ?collageTest=1）
  */
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');

  /* Playwright 写真实临时 PNG，走 collageFilePick */
  function writeTinyPng(filePath, r, g, b) {
    /* 最小合法 1×1 PNG */
    const raw = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6aAAAAAElFTkSuQmCC',
      'base64'
    );
    fs.writeFileSync(filePath, raw);
    void r; void g; void b;
  }
  const pngA = path.join(runsDir, 'tb-collage-a.png');
  const pngB = path.join(runsDir, 'tb-collage-b.png');
  writeTinyPng(pngA, 200, 40, 40);
  writeTinyPng(pngB, 40, 80, 180);
  await page.locator('#collageFilePick').setInputFiles([pngA, pngB]);
  await page.waitForTimeout(600);
  const layersBeforeSave = await page.locator('#collageStage .collage-layer').count();
  await page.locator('#btnCollageSave').click();
  await page.waitForFunction(() => !document.getElementById('collageMask')?.classList.contains('open'), null, { timeout: 8000 });
  const srcAfter = await page.evaluate(() => {
    const preview = document.querySelector('#previewFrame img, #previewImg, .preview-frame img');
    return preview ? preview.getAttribute('src') || '' : '';
  });
  const saveOk = {
    ok: layersBeforeSave >= 2 && srcAfter.indexOf('data:image') === 0,
    layers: layersBeforeSave,
    stillOpen: false,
    srcHead: srcAfter.slice(0, 40)
  };
  console.log('save_result', saveOk);
  if (!saveOk.ok) {
    await page.screenshot({ path: path.join(runsDir, 'tb-collage-fail-save.png') });
    await browser.close();
    process.exit(5);
  }

  /* 再开应有图层 */
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  const layerCount = await page.locator('#collageStage .collage-layer').count();
  console.log('reopen_layers', layerCount);
  await page.screenshot({ path: path.join(runsDir, 'tb-collage-reopen.png') });
  await page.locator('#btnCollageClose').click({ force: true });

  if (layerCount < 2) {
    console.error('FAIL: reopen lost layers');
    await browser.close();
    process.exit(6);
  }

  if (errors.length) {
    console.error('PAGE_ERRORS', errors);
    await browser.close();
    process.exit(7);
  }

  console.log('PASS collage smoke');
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
