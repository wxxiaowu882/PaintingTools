/**
 * 核对领悟·人像（vp）草稿详情序 === 确认页 bandTop 视觉序
 * lite 编辑器里常是 320 高缩略图 → 用宽高比指纹对齐本地区（同尺寸再按期望位消歧）。
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-vp-verify-detail-order.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');
const zoneOrder = require('./_qn-detail-zone-order');

const PRODUCT = 'vp';
const DRAFT_ID = process.env.TB_QN_DRAFT_ID || '1838274897';
const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/07视觉领悟·人像/详情'
);

function ratio(w, h) {
  if (!w || !h) return null;
  return Math.round((w / h) * 1000) / 1000;
}

async function main() {
  const resolved = await zoneOrder.resolveFillList({
    product: PRODUCT,
    detailDir: DETAIL_DIR,
    prefix: 'vp',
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
  // 已在目标草稿则勿再 goto（同 URL 常 ERR_ABORTED）
  if (!DRAFT_ID) throw new Error('missing-TB_QN_DRAFT_ID');
  if (!new RegExp('dbDraftId=' + DRAFT_ID).test(page.url())) {
    console.warn('[warn] reopen draft', DRAFT_ID, 'from', page.url());
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await page.goto('https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + DRAFT_ID, {
          waitUntil: 'domcontentloaded',
          timeout: 90000
        });
        break;
      } catch (e) {
        console.warn('[goto-retry]', attempt, e.message);
        if (attempt === 3) throw e;
        await page.waitForTimeout(1500);
      }
    }
    await page.waitForTimeout(4000);
  } else {
    console.log('[reuse] already on draft', DRAFT_ID);
    await page.waitForTimeout(800);
  }
  await page.evaluate(() => {
    const hit = [...document.querySelectorAll('li, span, a, div')].find(
      (el) => (el.textContent || '').trim() === '图文描述'
    );
    if (hit) hit.click();
  });
  await page.waitForTimeout(1500);

  // 懒加载：把 lite 详情区滚到底再滚回，逼出 naturalWidth（否则后半截全是 88x88 占位）
  await page.evaluate(async () => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    if (!root) return;
    const sc =
      root.querySelector('[class*="scroll"]') ||
      root.querySelector('.next-overlay-wrapper') ||
      root;
    const max = Math.max(sc.scrollHeight || 0, root.scrollHeight || 0, 8000);
    for (let y = 0; y <= max; y += 600) {
      if (typeof sc.scrollTo === 'function') sc.scrollTo(0, y);
      else sc.scrollTop = y;
      root.scrollTop = y;
      await new Promise((r) => setTimeout(r, 120));
    }
    if (typeof sc.scrollTo === 'function') sc.scrollTo(0, 0);
    else sc.scrollTop = 0;
  });
  await page.waitForTimeout(800);

  const thumbs = await page.evaluate(() => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    if (!root) return [];
    return [...root.querySelectorAll('img')]
      .filter((img) => {
        const r = img.getBoundingClientRect();
        const nw = img.naturalWidth || 0;
        const nh = img.naturalHeight || 0;
        // 丢掉未加载占位 / 小图标；详情缩略至少一边 > 120
        if (r.width < 60 || r.height < 60) return false;
        if (nw > 0 && nh > 0 && nw <= 96 && nh <= 96) return false;
        return true;
      })
      .map((img, i) => ({
        i,
        w: img.naturalWidth || Math.round(img.getBoundingClientRect().width),
        h: img.naturalHeight || Math.round(img.getBoundingClientRect().height),
        src: (img.currentSrc || img.src || '').slice(0, 120)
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
    // 矮条缩略（如 320×80）与原图 1440×362 比约差 0.022，0.02 会漏认
    const cands = local.filter((L) => !used.has(L.f) && Math.abs(L.r - tr) <= 0.03);
    let hit = null;
    if (cands.length === 1) hit = cands[0].f;
    else if (cands.length > 1) {
      // 同比例：优先本位置期望；再按 |ratio差|
      if (cands.some((c) => c.f === expected[i])) hit = expected[i];
      else {
        cands.sort((a, b) => Math.abs(a.r - tr) - Math.abs(b.r - tr));
        hit = cands[0].f;
      }
    } else if (!used.has(expected[i])) {
      const exp = local.find((L) => L.f === expected[i]);
      if (exp && Math.abs(exp.r - tr) <= 0.05) hit = expected[i];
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
