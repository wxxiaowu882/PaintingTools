/**
 * Smoke: customDep（约画定金）详情切图双胞胎 + 3:4；?slot=qa（不碰主稿）
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '../runs');
fs.mkdirSync(OUT, { recursive: true });
const url =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=customDep&slot=qa';

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.setDefaultTimeout(60000);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  const probe = await page.evaluate(() => ({
    hasBakeTwin: document.body.classList.contains('has-bake-twin'),
    twinExists: !!document.getElementById('bakeTwinPhone'),
    m34Board: !!document.getElementById('mainBoardM34'),
    m34Blocks: document.querySelectorAll('#mainBoardM34 [data-m34-block]').length,
    m34Boxes: !!document.querySelector('#mainBoardM34 .main-slot[data-main-boxes="1"]'),
    statusPill: (document.querySelector('#side .status-pill') || {}).textContent || '',
    lead: (document.getElementById('leadCurrent') || {}).textContent || '',
    productCustomDep: document.body.classList.contains('product-customDep'),
  }));

  await page.evaluate(() => {
    const el = document.getElementById('mainBoardM34');
    if (el) el.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(300);
  const shotEdit = path.join(OUT, 'customDep-bake-ui-edit-m34.png');
  await page.screenshot({ path: shotEdit, fullPage: false });

  const clicked = await page.evaluate(() => {
    const btn = document.getElementById('btnPreviewDetail');
    if (!btn) return false;
    btn.click();
    return true;
  });
  let previewProbe = null;
  const shotPreview = path.join(OUT, 'customDep-bake-ui-preview.png');
  if (clicked) {
    await page.waitForTimeout(1800);
    previewProbe = await page.evaluate(() => ({
      previewDetail: document.body.classList.contains('preview-detail'),
      twinVisible: !!(
        document.getElementById('bakeTwinPhone') &&
        getComputedStyle(document.getElementById('bakeTwinPhone')).display !== 'none'
      ),
      mbp34: !!document.querySelector('.mbp-m34'),
    }));
    await page.evaluate(() => {
      const twin = document.getElementById('bakeTwinPhone');
      if (twin) twin.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: shotPreview, fullPage: false });
  }

  const { ALLOWED, sanitizePid } = require('./tb-detail-wysiwyg-bake');
  const pidCanon =
    sanitizePid('customDep') === 'customDep' &&
    sanitizePid('customdep') === 'customDep' &&
    ALLOWED.has(sanitizePid('customDep'));
  const result = {
    ok: true,
    url,
    probe,
    clicked,
    previewProbe,
    allowed: [...ALLOWED],
    pidCanon,
    shotEdit,
    shotPreview,
  };
  if (
    !probe.hasBakeTwin ||
    !probe.twinExists ||
    !probe.m34Board ||
    probe.m34Blocks < 1 ||
    !probe.m34Boxes ||
    !clicked ||
    !previewProbe ||
    !previewProbe.previewDetail ||
    !previewProbe.twinVisible ||
    !ALLOWED.has('customDep') ||
    !pidCanon
  ) {
    result.ok = false;
  }
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  process.exit(result.ok ? 0 : 2);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
