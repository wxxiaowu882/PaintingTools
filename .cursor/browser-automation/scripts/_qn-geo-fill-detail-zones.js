/**
 * geo P3：lite 详情装品夹 geo-z*.jpg（素材中心已有）
 * 策略：开一次选图 → 进 01/详情 → 按序搜名勾选 → 一次确定 → 存草稿
 * 不上架。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');

const DETAIL_DIR = path.join(
  path.resolve(__dirname, '../../..'),
  '自用工具文件_不部署/设计方案确认/淘宝各品切图/01静物写生室/详情'
);

function listZones() {
  return fs
    .readdirSync(DETAIL_DIR)
    .filter((f) => /^geo-z\d+[a-z]?\.jpg$/i.test(f))
    .sort((a, b) => {
      const pa = a.match(/^geo-z(\d+)([a-z]?)\.jpg$/i);
      const pb = b.match(/^geo-z(\d+)([a-z]?)\.jpg$/i);
      const na = parseInt(pa[1], 10);
      const nb = parseInt(pb[1], 10);
      if (na !== nb) return na - nb;
      return (pa[2] || '').localeCompare(pb[2] || '');
    });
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
    // 帧可能刚挂上 body 仍为 null，需重取 frame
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

async function navDetailFolder(frame, page) {
  await frame.evaluate(() => {
    const hasDetail = [...document.querySelectorAll('a')].some((el) => /^详情$/.test((el.textContent || '').trim()));
    if (!hasDetail) {
      const a01 = [...document.querySelectorAll('a')].find((el) => /01静物写生室/.test((el.textContent || '').trim()));
      const row = a01 && (a01.closest('li') || a01.parentElement);
      const sw = row && [...row.querySelectorAll('span')].find((el) => /switch/i.test(String(el.className || '')));
      if (sw) sw.click();
      else if (a01) a01.click();
    }
  });
  await page.waitForTimeout(700);
  const ok = await frame.evaluate(() => {
    const a = [...document.querySelectorAll('a')].find((el) => /^详情$/.test((el.textContent || '').trim()));
    if (!a) return false;
    a.click();
    return true;
  });
  await page.waitForTimeout(1200);
  console.log('[nav 详情]', ok);
  return ok;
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

async function main() {
  const zones = listZones();
  console.log('[zones]', zones.length);
  await assertLocalRatioOk(zones);

  const { page } = await qn.attach({ preferPublish: true, allowLaunch: false });
  if (!/publish\.htm/i.test(page.url())) throw new Error('not-on-publish:' + page.url());
  if (!/dbDraftId=1838221544/.test(page.url())) {
    console.warn('[warn] not canonical draft url:', page.url());
  }

  await gotoDetail(page);
  // 顺带核主图槽（在基础/图文都可能看到 simply-images）
  const mains = await verifyMains(page);
  console.log('[mains]', mains);

  const before = await countDetailImgs(page);
  console.log('[before]', before);

  const frame = await openPicker(page);
  await navDetailFolder(frame, page);
  await qn.shot(page, 'detail-picker-in-folder', 'geo');

  const missed = [];
  for (let i = 0; i < zones.length; i++) {
    const name = zones[i];
    const ok = await searchAndTick(frame, page, name);
    console.log(`[${i + 1}/${zones.length}]`, name, ok ? 'ok' : 'MISS');
    if (!ok) missed.push(name);
  }

  await qn.shot(page, 'detail-before-confirm', 'geo');
  const conf = await clickConfirm(page, frame);
  console.log('[confirm]', conf);

  const toast = await page.evaluate(() => (document.body.innerText || '').slice(0, 4000));
  if (/过长|高\/宽\s*>\s*2|添加失败/.test(toast)) {
    console.error('[toast-fail]', toast.match(/.{0,40}过长.{0,80}|.{0,40}添加失败.{0,80}/)?.[0] || toast.slice(0, 200));
    throw new Error('detail-add-rejected-overheight');
  }

  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);
  await qn.saveDraft(page);
  await page.waitForTimeout(2500);
  await qn.shot(page, 'detail-filled', 'geo');

  const after = await countDetailImgs(page);
  console.log('[after]', after, 'missed', missed);

  const report = {
    zones: zones.length,
    missed,
    before,
    after,
    mains,
    confirm: conf
  };
  fs.writeFileSync(
    path.join(qn.productRunsDir('geo'), 'detail-fill-report.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );
  qn.writeCheckpoint(
    {
      stage: 'geo_detail_zones',
      notes: ['zones=' + zones.length, 'imgs=' + after.imgs, 'missed=' + missed.length]
    },
    'geo'
  );

  process.exit(after.imgs >= Math.floor(zones.length * 0.7) && missed.length < 5 ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
