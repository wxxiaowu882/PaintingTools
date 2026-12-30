/**
 * 约画主品 P3：lite 详情装品夹 custom-z*.jpg（素材中心须先 upload-safe --only=detail）
 *
 * 硬规则（顺序不可错）：
 * 1) 先拉确认页 bandTop 视觉序：`_qn-list-detail-zone-order.js --product=custom --slot=main`
 * 2) 本地切图备齐 + 高/宽≤2；同号有 a/b 不装裸号
 * 3) 先「清空」详情模块（禁止在旧图后尾插漏张）
 * 4) **按视觉序**逐张勾选（禁止纯文件名数字序——z021 会错到 z020 后）
 * 5) 任一 MISS → 取消选图、中止（禁止部分确定）
 * 6) 确定后校验张数 === 清单；再存草稿；**装后必须跑对序脚本**
 * 不上架。
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-list-detail-zone-order.js --product=custom --slot=main
 *   node scripts/_qn-custom-fill-detail-zones.js
 *   node scripts/_qn-custom-verify-detail-order.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');
const zoneOrder = require('./_qn-detail-zone-order');

const PRODUCT = 'custom';
const FOLDER = '09约画';
const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/09约画/详情'
);
const DRAFT_ID = process.env.TB_QN_DRAFT_ID || '';

async function listZones() {
  const resolved = await zoneOrder.resolveFillList({
    product: PRODUCT,
    detailDir: DETAIL_DIR,
    prefix: 'custom',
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

/**
 * 进「09约画 / 详情」
 * 素材中心已换 next-tree：子夹是 level=2 **兄弟节点**（非嵌套 ul），勿再用 a.level1。
 * 多品同名「详情」时，只点本品夹后面的那一个。
 */
async function navDetailFolder(frame, page) {
  const findFolderLi = () =>
    frame.evaluate((folder) => {
      const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')].find(
        (el) => (el.textContent || '').trim() === folder
      );
      if (!label) {
        const tree = document.querySelector('.next-tree, .ztree, [class*=tree]');
        if (tree) tree.scrollTop = Math.min((tree.scrollTop || 0) + 180, tree.scrollHeight || 9999);
        return {
          ok: false,
          seen: [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')]
            .map((el) => (el.textContent || '').trim())
            .filter((t) => t && t.length < 40)
            .slice(0, 40)
        };
      }
      const li = label.closest('li.next-tree-node') || label.closest('li') || label;
      label.scrollIntoView({ block: 'center' });
      label.click();
      return { ok: true };
    }, FOLDER);

  let found = { ok: false };
  for (let scrollTry = 0; scrollTry < 10; scrollTry++) {
    found = await findFolderLi();
    console.log('[nav-folder]', found);
    if (found.ok) break;
    await page.waitForTimeout(350);
  }
  if (!found.ok) {
    throw new Error('nav-folder-miss:' + FOLDER + ' seen=' + JSON.stringify(found.seen || []));
  }
  await page.waitForTimeout(400);

  // 展开：点 switcher，直到后面出现 level=2 的「详情」
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await frame.evaluate((folder) => {
      const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')].find(
        (el) => (el.textContent || '').trim() === folder
      );
      const li = label && (label.closest('li.next-tree-node') || label.closest('li'));
      if (!li) return { hasDetailSibling: false };
      let n = li.nextElementSibling;
      const kids = [];
      while (n && String(n.getAttribute('level') || '') === '2') {
        kids.push((n.innerText || '').trim().split(/\n/)[0]);
        n = n.nextElementSibling;
      }
      const hasDetailSibling = kids.includes('详情');
      if (!hasDetailSibling) {
        const sw = li.querySelector('.next-tree-switcher, [class*=switcher], span[id$=_switch]');
        if (sw) sw.click();
        else label && label.click();
      }
      return { hasDetailSibling, kids };
    }, FOLDER);
    console.log('[nav-expand]', state);
    if (state.hasDetailSibling) break;
    await page.waitForTimeout(500);
  }

  const clicked = await frame.evaluate((folder) => {
    // 旧 ztree：本品 li 内 a
    const a1 = [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder);
    if (a1) {
      const li = a1.closest('li') || a1.parentElement;
      const a = li && [...li.querySelectorAll('a')].find((el) => /^详情$/.test((el.textContent || '').trim()));
      if (a) {
        a.click();
        return { ok: true, via: 'ztree' };
      }
    }
    // next-tree：本品后 level=2 兄弟
    const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem]')].find(
      (el) => (el.textContent || '').trim() === folder
    );
    const li = label && (label.closest('li.next-tree-node') || label.closest('li'));
    if (!li) return { ok: false, why: 'no-folder-li' };
    let n = li.nextElementSibling;
    while (n && String(n.getAttribute('level') || '') === '2') {
      const t = (n.innerText || '').trim().split(/\n/)[0];
      if (t === '详情') {
        const hit =
          n.querySelector('.next-tree-node-label, span[class*=treeItem]') ||
          n.querySelector('.next-tree-node-inner') ||
          n;
        hit.click();
        return { ok: true, via: 'next-tree-sibling' };
      }
      n = n.nextElementSibling;
    }
    return { ok: false, why: 'no-detail-sibling' };
  }, FOLDER);
  console.log('[nav-click]', clicked);
  if (!clicked.ok) throw new Error('nav-detail-click-fail:' + JSON.stringify(clicked));

  // 清搜索残留，等详情夹图名出现（懒加载 / 上次搜词会挡）
  await frame.evaluate(() => {
    const inp = document.querySelector(
      'input[placeholder="搜索图片名称"], input[placeholder*="搜索"], input[type="text"]'
    );
    if (!inp) return;
    inp.focus();
    inp.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  let hasPort = false;
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(500);
    hasPort = await frame.evaluate(() => /custom-z\d+/i.test((document.body && document.body.innerText) || ''));
    if (hasPort) break;
  }
  if (!hasPort) {
    // 兜底：搜首张视觉序文件名，确认夹里有货
    const search = frame.locator('input[placeholder="搜索图片名称"], input[placeholder*="搜索"]');
    if (await search.count()) {
      await search.first().fill('custom-z028');
      await search.first().press('Enter');
      await page.waitForTimeout(1800);
      hasPort = await frame.evaluate(() => /custom-z028/i.test((document.body && document.body.innerText) || ''));
      await search.first().fill('');
      await search.first().press('Enter');
      await page.waitForTimeout(800);
    }
  }
  console.log('[nav 详情]', true, 'hasPort', hasPort);
  if (!hasPort) {
    const sample = await frame.evaluate(() => ((document.body && document.body.innerText) || '').slice(0, 400));
    console.error('[nav-body]', sample);
    throw new Error('nav-detail-failed hasPort=false folder=' + FOLDER);
  }
  return true;
}

async function hasCaptcha(page) {
  return page.evaluate(() => {
    const t = (document.body && document.body.innerText) || '';
    return /拖动下方滑块|完成验证|亲，请拖动|通过验证以确保正常访问/.test(t);
  });
}

async function searchAndTick(frame, page, name) {
  if (await hasCaptcha(page)) {
    throw new Error('captcha-blocked：请先在千牛/Chrome 会话窗拖完滑块验证，再重跑 fill');
  }
  const stem = name.replace(/\.jpg$/i, '');
  const search = frame.locator('input[placeholder="搜索图片名称"]');
  if (!(await search.count())) throw new Error('no-search');
  // 先 stem：带 .jpg 时平台常糊成邻近号（搜 z002 仍出 z001）
  for (const q of [stem, name]) {
    await search.first().click({ force: true });
    await search.first().fill('');
    await page.waitForTimeout(200);
    await search.first().fill(q);
    await search.first().press('Enter');
    /* 高频搜图易触发滑块；等结果稳定再勾 */
    await page.waitForTimeout(1800);

    for (let wait = 0; wait < 6; wait++) {
      const got = await frame.evaluate((n) => {
        const stem2 = n.replace(/\.jpg$/i, '');
        const exact = new Set([n, stem2, stem2 + '.jpg']);
        const labels = [...document.querySelectorAll('*')].filter((el) => {
          if (el.children && el.children.length > 3) return false;
          const t = (el.textContent || '').trim();
          return exact.has(t);
        });
        for (const lab of labels) {
          const card =
            lab.closest('label') ||
            lab.closest('[class*="item"]') ||
            lab.closest('li') ||
            lab.parentElement;
          if (!card) continue;
          // 卡片文案须含精确文件名，禁止糊成邻近号
          const cardText = (card.textContent || '').replace(/\s+/g, ' ');
          if (!exact.has(n) && !cardText.includes(stem2)) continue;
          if (![...exact].some((x) => cardText.includes(x))) continue;
          const cb = card.querySelector('input[type=checkbox]');
          if (cb) {
            if (!cb.checked) cb.click();
            return { ok: true, via: 'cb' };
          }
          card.click();
          return { ok: true, via: 'card' };
        }
        const visible = [...document.querySelectorAll('.item.pic, [class*="pic"]')]
          .map((el) => (el.innerText || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 8);
        return { ok: false, visible };
      }, name);
      if (got && got.ok) return true;
      if (wait === 5 && got && got.visible) {
        console.log('[search-visible]', name, 'q=' + q, got.visible);
      }
      await page.waitForTimeout(500);
    }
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
    if (await hasCaptcha(page)) {
      await qn.shot(page, 'detail-captcha-blocked', PRODUCT);
      throw new Error(
        'captcha-blocked at ' +
          (i + 1) +
          '/' +
          zones.length +
          ' ' +
          name +
          '：请先在会话窗拖完滑块，再重跑 fill（已装 ' +
          ticked.length +
          ' 张未确定，会清空重来）'
      );
    }
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      ok = await searchAndTick(frame, page, name);
      if (!ok && attempt < 3) {
        console.log(`[${i + 1}/${zones.length}]`, name, 'retry', attempt);
        await page.waitForTimeout(900);
      }
    }
    console.log(`[${i + 1}/${zones.length}]`, name, ok ? 'ok' : 'MISS');
    if (!ok) {
      missed.push(name);
      // 首张 MISS 即中止：禁止继续勾选后部分确定
      if (await hasCaptcha(page)) {
        console.error('[ABORT] captcha during miss', missed);
      } else {
        console.error('[ABORT] missed before confirm — 禁止部分装入打乱顺序:', missed);
      }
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
    /* 张与张之间再歇一下，减轻素材中心风控 */
    if (i + 1 < zones.length) await page.waitForTimeout(700);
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
      stage: after.imgs === zones.length ? 'custom_detail_zones_ordered' : 'custom_detail_zones_count_mismatch',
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
