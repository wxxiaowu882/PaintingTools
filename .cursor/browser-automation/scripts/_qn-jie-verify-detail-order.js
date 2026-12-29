/**
 * 核对晓阶草稿详情序 === 确认页 bandTop 视觉序
 * lite 编辑器里常是 320 高缩略图 → 用宽高比指纹对齐本地区（同尺寸再按期望位消歧）。
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-jie-verify-detail-order.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');
const zoneOrder = require('./_qn-detail-zone-order');

const PRODUCT = 'jie';
const DRAFT_ID = process.env.TB_QN_DRAFT_ID || '1839344447';
const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/03晓阶/详情'
);

function ratio(w, h) {
  if (!w || !h) return null;
  return Math.round((w / h) * 1000) / 1000;
}

async function main() {
  const resolved = await zoneOrder.resolveFillList({
    product: PRODUCT,
    detailDir: DETAIL_DIR,
    prefix: 'jie',
    requireVisual: true
  });
  const expected = resolved.zones;
  const local = [];
  for (const f of expected) {
    const m = await sharp(path.join(DETAIL_DIR, f)).metadata();
    local.push({ f, w: m.width, h: m.height, r: ratio(m.width, m.height) });
  }

  const { page } = await qn.attach({ preferPublish: false, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  if (!new RegExp('dbDraftId=' + DRAFT_ID).test(page.url())) {
    await page.goto('https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + DRAFT_ID, {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await page.waitForTimeout(3500);
  }
  await page.evaluate(() => {
    const hit = [...document.querySelectorAll('li, span, a, div')].find(
      (el) => (el.textContent || '').trim() === '图文描述'
    );
    if (hit) hit.click();
  });
  await page.waitForTimeout(1000);

  const thumbs = await page.evaluate(() => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    if (!root) return [];
    return [...root.querySelectorAll('img')]
      .filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width > 60 && r.height > 60;
      })
      .map((img, i) => ({
        i,
        w: img.naturalWidth || Math.round(img.getBoundingClientRect().width),
        h: img.naturalHeight || Math.round(img.getBoundingClientRect().height)
      }));
  });

  if (thumbs.length !== expected.length) {
    console.error('[FAIL] count', thumbs.length, '!=', expected.length);
    process.exit(2);
  }

  const used = new Set();
  const actual = [];
  const detail = [];
  for (let i = 0; i < thumbs.length; i++) {
    const t = thumbs[i];
    const tr = ratio(t.w, t.h);
    const cands = local.filter((L) => !used.has(L.f) && Math.abs(L.r - tr) <= 0.02);
    let hit = null;
    if (cands.length === 1) hit = cands[0].f;
    else if (cands.length > 1) {
      // 同比例：优先本位置期望；再按 |ratio差|
      if (cands.some((c) => c.f === expected[i])) hit = expected[i];
      else {
        cands.sort((a, b) => Math.abs(a.r - tr) - Math.abs(b.r - tr));
        hit = cands[0].f;
      }
    }
    if (hit) used.add(hit);
    actual.push(hit);
    detail.push({ i, thumb: t.w + 'x' + t.h, r: tr, hit, expected: expected[i] });
    console.log(`[${i + 1}/${thumbs.length}]`, hit || 'UNMATCHED', 'thumb', t.w + 'x' + t.h, 'exp', expected[i]);
  }

  const mismatches = [];
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] !== actual[i]) mismatches.push({ i, expected: expected[i], actual: actual[i] });
  }

  const report = {
    ok: mismatches.length === 0,
    source: resolved.source,
    expected,
    actual,
    mismatches,
    detail,
    tailExpected: expected.slice(-5),
    tailActual: actual.slice(-5)
  };
  const out = path.join(qn.productRunsDir(PRODUCT), 'detail-order-verify.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8');
  console.log('[tail]', report.tailActual.join(' → '));
  console.log('[ok]', report.ok, 'mismatches', mismatches.length);
  console.log('[report]', out);
  process.exit(report.ok ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
