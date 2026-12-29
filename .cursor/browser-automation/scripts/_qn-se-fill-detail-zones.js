/**
 * se P3：lite 详情装品夹 se-z*.jpg（素材中心须先 upload-safe --only=detail）
 *
 * 硬规则（顺序不可错）：
 * 1) 先拉确认页 bandTop 视觉序：`_qn-list-detail-zone-order.js --product=se --slot=main`
 * 2) 本地切图备齐 + 高/宽≤2；同号有 a/b 不装裸号
 * 3) 先「清空」详情模块（禁止在旧图后尾插漏张）
 * 4) **按视觉序**逐张勾选（禁止纯文件名数字序——z021 会错到 z020 后）
 * 5) 任一 MISS → 取消选图、中止（禁止部分确定）
 * 6) 确定后校验张数 === 清单；再存草稿；**装后必须跑对序脚本**
 * 不上架。
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-list-detail-zone-order.js --product=se --slot=main
 *   node scripts/_qn-se-fill-detail-zones.js
 *   node scripts/_qn-se-verify-detail-order.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');
const zoneOrder = require('./_qn-detail-zone-order');

const PRODUCT = 'se';
const FOLDER = '04晓色';
const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/04晓色/详情'
);
const DRAFT_ID = process.env.TB_QN_DRAFT_ID || '1839052458';

async function listZones() {
  const resolved = await zoneOrder.resolveFillList({
    product: PRODUCT,
    detailDir: DETAIL_DIR,
    prefix: 'se',
    requireVisual: true
  });
  console.log('[order-source]', resolved.source, resolved.visualPath || '');
  if (resolved.differsFromFilenameSort) {
    console.log('[order-differs] YES — using bandTop visual order');
  }
  return resolved.zones;
}

/** 装图前护栏：本地高/宽>2 一律不勾，避免整批被淘宝拒。 */
async function assertLocalRatioOk(zones) {
  const bad = [];
  for (const name of zones) {
    const meta = await sharp(path.join(DETAIL_DIR, name)).metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (!w || h / w > 2) bad.push({ name, w, h, ratio: w ? +(h / w).toFixed(4) : null });
  }
  if (bad.length) {
    console.error('[ratio-guard]', bad);
    throw new Error('local-overheight:' + bad.map((b) => b.name).join(','));
  }
}

async function getSucai(page) {
  for (let i = 0; i < 60; i++) {
    const f = page.frames().find((x) => {
      try {
        return /sucai-selector/i.test(x.url());
      } catch (_e) {
        return false;
      }
    });
    if (f) return f;
    await page.waitForTimeout(250);
  }
  return null;
}

async function gotoDetail(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const hit = [...document.querySelectorAll('li, span, a, div')].find(
      (el) => (el.textContent || '').trim() === '图文描述'
    );
    if (hit) hit.click();
  });
  await page.waitForTimeout(700);
  await page.locator('.sell-component-lite-decoration-editor').first().scrollIntoViewIfNeeded();
}

async function verifyMains(page) {
  return page.evaluate(() => {
    const hosts = [...document.querySelectorAll('.sell-component-simply-images')];
    return hosts.map((h, i) => ({
      i,
      imgs: h.querySelectorAll('img').length
    }));
  });
}

async function countDetailImgs(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    if (!root) return { imgs: -1 };
    const imgs = [...root.querySelectorAll('img')].filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width > 60 && r.height > 60;
    });
    return { imgs: imgs.length };
  });
}

/** 工具条「清空」→ 确认；装前必跑，避免漏张尾插打乱顺序 */
async function clearDetailModules(page) {
  await gotoDetail(page);
  const clicked = await page.evaluate(() => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    const btn = [...(root || document).querySelectorAll('button')].find((b) =>
      /^清空$/.test((b.textContent || '').trim())
    );
    if (!btn) return false;
    btn.click();
    return true;
  });
  console.log('[clear-btn]', clicked);
  await page.waitForTimeout(600);
  if (clicked) {
    await page.evaluate(() => {
      const dlg = [...document.querySelectorAll('.next-dialog, .next-overlay-wrapper')].find((el) =>
        /清空|删除|确认|不可恢复/.test(el.innerText || '')
      );
      if (!dlg) return;
      const ok = [...dlg.querySelectorAll('button')].find((b) =>
        /确定|清空|确认|删除/.test((b.textContent || '').trim())
      );
      if (ok) ok.click();
    });
    await page.waitForTimeout(1400);
  }
  const left = await countDetailImgs(page);
  console.log('[clear-left]', left);
  await qn.shot(page, 'detail-cleared', PRODUCT);
  return left;
}

async function openPicker(page) {
  await gotoDetail(page);
  await page.evaluate(() => {
    const root = document.querySelector('.sell-component-lite-decoration-editor');
    const pic = [...(root || document).querySelectorAll('*')].find((el) => {
      const t = (el.textContent || '').trim();
      const r = el.getBoundingClientRect();
      return t === '图片' && r.width > 10 && r.height > 10;
    });
    if (pic) pic.click();
  });
  await page.waitForTimeout(2200);
  let frame = await getSucai(page);
  if (!frame) throw new Error('sucai-missing');
  for (let i = 0; i < 50; i++) {
    frame = (await getSucai(page)) || frame;
    const ok = await frame
      .evaluate(() => {
        if (!document.body) return false;
        return /全部图片|01静物|搜索图片名称|图片空间|选择图片/.test(document.body.innerText || '');
      })
      .catch(() => false);
    if (ok) break;
    await page.waitForTimeout(400);
  }
  await frame.evaluate(() => {
    const t = [...document.querySelectorAll('*')].find((el) => {
      const x = (el.textContent || '').trim();
      return x === '图片空间' && el.children.length < 4;
    });
    if (t) t.click();
  });
  await page.waitForTimeout(1200);
  return frame;
}

/** 进「02肖像写生室 / 详情」——勿点到 01 下同名「详情」 */
async function navDetailFolder(frame, page) {
  await frame.evaluate((folder) => {
    const a1 =
      [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
      [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
    if (a1) a1.click();
  }, FOLDER);
  await page.waitForTimeout(500);

  for (let attempt = 0; attempt < 4; attempt++) {
    const hasChild = await frame.evaluate((folder) => {
      const a1 =
        [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
        [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
      if (!a1) return false;
      const li = a1.closest('li') || a1.parentElement;
      return !!(li && [...li.querySelectorAll('a')].some((el) => /^详情$/.test((el.textContent || '').trim())));
    }, FOLDER);
    if (hasChild) break;
    await frame.evaluate((folder) => {
      const a1 =
        [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
        [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
      if (!a1) return;
      const swId = a1.id ? a1.id.replace(/_a$/, '_switch') : null;
      const byId = swId && document.getElementById(swId);
      if (byId) {
        byId.click();
        return;
      }
      const li = a1.closest('li') || a1.parentElement;
      const sw = li && [...li.querySelectorAll('span')].find((el) => /switch/i.test(String(el.className || '')));
      if (sw) sw.click();
      else a1.click();
    }, FOLDER);
    await page.waitForTimeout(500);
  }

  const ok = await frame.evaluate((folder) => {
    const a1 =
      [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
      [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
    if (!a1) return false;
    const li = a1.closest('li') || a1.parentElement;
    const a = li && [...li.querySelectorAll('a')].find((el) => /^详情$/.test((el.textContent || '').trim()));
    if (!a) return false;
    a.click();
    return true;
  }, FOLDER);
  await page.waitForTimeout(1200);
  const hasPort = await frame.evaluate(() => /se-z\d+/i.test((document.body && document.body.innerText) || ''));
  console.log('[nav 详情]', ok, 'hasPort', hasPort);
  return ok && hasPort;
}

async function searchAndTick(frame, page, name) {
  const stem = name.replace(/\.jpg$/i, '');
  const search = frame.locator('input[placeholder="搜索图片名称"]');
  if (!(await search.count())) throw new Error('no-search');
  for (const q of [stem, name]) {
    await search.first().click({ force: true });
    await search.first().fill('');
    await search.first().fill(q);
    await search.first().press('Enter');
    await page.waitForTimeout(1000);

    const got = await frame.evaluate((n) => {
      const stem2 = n.replace(/\.jpg$/i, '');
      const labels = [...document.querySelectorAll('*')].filter((el) => {
        if (el.children && el.children.length > 3) return false;
        const t = (el.textContent || '').trim();
        return t === n || t === stem2 || t === stem2 + '.jpg';
      });
      for (const lab of labels) {
        const card =
          lab.closest('label') ||
          lab.closest('[class*="item"]') ||
          lab.closest('li') ||
          lab.parentElement;
        if (!card) continue;
        const cb = card.querySelector('input[type=checkbox]');
        if (cb) {
          if (!cb.checked) cb.click();
          return true;
        }
        card.click();
        return true;
      }
      return false;
    }, name);
    if (got) return true;
  }
  return false;
}

async function cancelPicker(page, frame) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((el) => {
      const t = (el.textContent || '').trim();
      return t === '取消' && el.getBoundingClientRect().width > 30;
    });
    if (b) b.click();
  });
  await frame
    .evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((el) => (el.textContent || '').trim() === '取消');
      if (b) b.click();
    })
    .catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
}

async function clickConfirm(page, frame) {
  let ok = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((el) =>
      /确定\s*[（(]\s*\d+\s*[）)]/.test((el.textContent || '').replace(/\s+/g, ''))
    );
    if (b) {
      b.click();
      return (b.textContent || '').trim();
    }
    return null;
  });
  if (!ok) {
    ok = await frame.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((el) => {
        const t = (el.textContent || '').trim();
        return /^确定/.test(t) && el.getBoundingClientRect().width > 30;
      });
      if (b) {
        b.click();
        return (b.textContent || '').trim();
      }
      return null;
    });
  }
  if (!ok) {
    ok = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((el) => {
        const t = (el.textContent || '').trim();
        const r = el.getBoundingClientRect();
        return t === '确定' && r.width > 40 && r.y > 200;
      });
      if (b) {
        b.click();
        return '确定';
      }
      return null;
    });
  }
  await page.waitForTimeout(3000);
  return ok;
}

function parseConfirmCount(conf) {
  const m = String(conf || '').match(/确定\s*[（(]\s*(\d+)\s*[）)]/);
  return m ? parseInt(m[1], 10) : null;
}

async function main() {
  const skipClear = process.argv.includes('--skip-clear');
  const zones = await listZones();
  console.log('[zones]', zones.length);
  console.log('[order]', zones.join(','));
  if (!zones.length) throw new Error('no-local-zones');
  await assertLocalRatioOk(zones);

  // 落盘清单，便于人工对序
  const orderPath = path.join(qn.productRunsDir(PRODUCT), 'detail-zone-order.json');
  fs.writeFileSync(
    orderPath,
    JSON.stringify({ at: new Date().toISOString(), count: zones.length, order: zones }, null, 2),
    'utf8'
  );
  console.log('[order-file]', orderPath);

  const { page } = await qn.attach({ preferPublish: true, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  /* 会话可能停在类目/AI 选类页；有 DRAFT_ID 时直接打开草稿，勿要求当前已在 publish.htm */
  if (DRAFT_ID && !new RegExp('dbDraftId=' + DRAFT_ID).test(page.url())) {
    console.warn('[warn] opening draft', DRAFT_ID, 'from', page.url());
    await page.goto('https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + DRAFT_ID, {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await page.waitForTimeout(4000);
  }
  if (!/publish\.htm/i.test(page.url())) throw new Error('not-on-publish:' + page.url());
  if (DRAFT_ID && !new RegExp('dbDraftId=' + DRAFT_ID).test(page.url())) {
    throw new Error('draft-url-mismatch want=' + DRAFT_ID + ' got=' + page.url());
  }

  await gotoDetail(page);
  const mains = await verifyMains(page);
  console.log('[mains]', mains);

  if (!skipClear) {
    const cleared = await clearDetailModules(page);
    if (cleared.imgs > 0) {
      throw new Error('detail-not-empty-after-clear:' + cleared.imgs);
    }
  }

  const before = await countDetailImgs(page);
  console.log('[before]', before);
  if (before.imgs > 0 && !skipClear) {
    throw new Error('refuse-fill-on-nonempty:' + before.imgs);
  }

  const frame = await openPicker(page);
  await navDetailFolder(frame, page);
  await qn.shot(page, 'detail-picker-in-folder', PRODUCT);

  const missed = [];
  const ticked = [];
  for (let i = 0; i < zones.length; i++) {
    const name = zones[i];
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      ok = await searchAndTick(frame, page, name);
      if (!ok && attempt < 3) {
        console.log(`[${i + 1}/${zones.length}]`, name, 'retry', attempt);
        await page.waitForTimeout(600);
      }
    }
    console.log(`[${i + 1}/${zones.length}]`, name, ok ? 'ok' : 'MISS');
    if (!ok) {
      missed.push(name);
      // 首张 MISS 即中止：禁止继续勾选后部分确定
      console.error('[ABORT] missed before confirm — 禁止部分装入打乱顺序:', missed);
      await qn.shot(page, 'detail-abort-miss', PRODUCT);
      await cancelPicker(page, frame);
      fs.writeFileSync(
        path.join(qn.productRunsDir(PRODUCT), 'detail-fill-report.json'),
        JSON.stringify({ ok: false, reason: 'miss-before-confirm', zones: zones.length, missed, ticked }, null, 2),
        'utf8'
      );
      process.exit(3);
    }
    ticked.push(name);
  }

  await qn.shot(page, 'detail-before-confirm', PRODUCT);
  const conf = await clickConfirm(page, frame);
  console.log('[confirm]', conf);
  const confN = parseConfirmCount(conf);
  if (confN != null && confN !== zones.length) {
    console.error('[ABORT] confirm count mismatch', confN, '!=', zones.length);
    throw new Error('confirm-count-mismatch:' + confN);
  }

  const toast = await page.evaluate(() => (document.body.innerText || '').slice(0, 4000));
  if (/过长|高\/宽\s*>\s*2|添加失败/.test(toast)) {
    console.error(
      '[toast-fail]',
      toast.match(/.{0,40}过长.{0,80}|.{0,40}添加失败.{0,80}/)?.[0] || toast.slice(0, 200)
    );
    throw new Error('detail-add-rejected-overheight');
  }

  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);
  await qn.saveDraft(page);
  await page.waitForTimeout(2500);
  await qn.shot(page, 'detail-filled', PRODUCT);

  const after = await countDetailImgs(page);
  console.log('[after]', after, 'expected', zones.length);

  const report = {
    ok: after.imgs === zones.length,
    zones: zones.length,
    order: zones,
    missed: [],
    before,
    after,
    mains,
    confirm: conf,
    confirmCount: confN
  };
  fs.writeFileSync(
    path.join(qn.productRunsDir(PRODUCT), 'detail-fill-report.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );
  qn.writeCheckpoint(
    {
      stage: after.imgs === zones.length ? 'se_detail_zones_ordered' : 'se_detail_zones_count_mismatch',
      notes: [
        'zones=' + zones.length,
        'imgs=' + after.imgs,
        'order=' + zones[0] + '..' + zones[zones.length - 1]
      ]
    },
    PRODUCT
  );

  if (after.imgs !== zones.length) {
    console.error('[FAIL] count', after.imgs, '!=', zones.length);
    process.exit(2);
  }
  console.log('[OK] ordered fill', zones.length);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
