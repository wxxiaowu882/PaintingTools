/**
 * se：1:1 主图灌槽（本品夹 m1 + iframe 确定；硬验收 imgs≥5）
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-custom-commit-m1.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const PRODUCT = 'custom';
const FOLDER = '09约画';
const WANT = ['custom-m1-0', 'custom-m1-1', 'custom-m1-2', 'custom-m1-3', 'custom-m1-4'];

async function verifyM1(page) {
  return page.evaluate(() => {
    const host = document.querySelectorAll('.sell-component-simply-images')[0];
    if (!host) return null;
    return {
      imgs: host.querySelectorAll('img').length,
      empty: host.querySelectorAll('.image-empty, .empty-container').length
    };
  });
}

async function getSucai(page) {
  for (let i = 0; i < 50; i++) {
    const f = page.frames().find((x) => {
      try {
        return /sucai-selector|select\.htm/i.test(x.url());
      } catch (_e) {
        return false;
      }
    });
    if (f) return f;
    await page.waitForTimeout(200);
  }
  return null;
}

async function navM1(frame, page) {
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
      return !!(li && [...li.querySelectorAll('a')].some((el) => /^m1$/.test((el.textContent || '').trim())));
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
  await frame.evaluate((folder) => {
    const a1 =
      [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
      [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
    if (!a1) return;
    const li = a1.closest('li') || a1.parentElement;
    const a = li && [...li.querySelectorAll('a')].find((el) => /^m1$/.test((el.textContent || '').trim()));
    if (a) a.click();
  }, FOLDER);
  await page.waitForTimeout(800);
  return frame.evaluate(() => /custom-m1-\d/.test((document.body && document.body.innerText) || ''));
}

async function clickConfirm(page, frame) {
  // 优先 iframe 内 Footer
  let conf = await frame
    .evaluate(() => {
      const b =
        document.querySelector('button.Footer_selectOk__nEl3N') ||
        [...document.querySelectorAll('button')].find((el) =>
          /确定\s*[（(]\s*\d+\s*[）)]/.test((el.textContent || '').replace(/\s+/g, ''))
        );
      if (!b) return null;
      b.click();
      return (b.textContent || '').trim();
    })
    .catch(() => null);
  if (!conf) {
    conf = await page.evaluate(() => {
      const b =
        document.querySelector('button.Footer_selectOk__nEl3N') ||
        [...document.querySelectorAll('button')].find((el) =>
          /确定\s*[（(]\s*\d+\s*[）)]/.test((el.textContent || '').replace(/\s+/g, ''))
        );
      if (!b) return null;
      b.click();
      return (b.textContent || '').trim();
    });
  }
  await page.waitForTimeout(2500);
  return conf;
}

const DRAFT_ID = process.env.TB_QN_DRAFT_ID || '';

async function main() {
  const { page } = await qn.attach({ preferPublish: true, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  if (!new RegExp('dbDraftId=' + DRAFT_ID).test(page.url())) {
    await page.goto('https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + DRAFT_ID, {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await page.waitForTimeout(3500);
  }
  if (!/publish\.htm/i.test(page.url())) throw new Error('not-on-publish');

  await page.keyboard.press('Escape').catch(() => {});
  const before = await verifyM1(page);
  console.log('[before]', before);

  await page.locator('.sell-component-simply-images').first().scrollIntoViewIfNeeded();
  const empty = page.locator('.sell-component-simply-images').first().locator('.image-empty, .empty-container').first();
  if (await empty.count()) {
    const box = await empty.boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    // 已有图则点空槽或替换入口：仍点第一区
    const box = await page.locator('.sell-component-simply-images').first().boundingBox();
    if (box) await page.mouse.click(box.x + 40, box.y + 40);
  }
  await page.waitForTimeout(1800);

  const frame = await getSucai(page);
  if (!frame) throw new Error('sucai-missing');
  const inFolder = await navM1(frame, page);
  console.log('[in-m1]', inFolder);

  const search = frame.locator('input[placeholder="搜索图片名称"], input[placeholder*="搜索图片"]');
  if (await search.count()) {
    await search.first().fill('custom-m1-');
    await search.first().press('Enter');
    await page.waitForTimeout(1000);
  }

  const picked = await frame.evaluate((want) => {
    const got = [];
    for (const key of want) {
      const nodes = [...document.querySelectorAll('div, span, li, label')];
      const hit = nodes.find((n) => {
        const t = (n.textContent || '').replace(/\s+/g, ' ');
        return t.includes(key) && t.length < 80;
      });
      if (!hit) continue;
      const card = hit.closest('[class*="item"], [class*="card"], li, label, div') || hit;
      const box = card.querySelector('input[type="checkbox"]') || card;
      box.click();
      got.push(key);
    }
    return got;
  }, WANT);
  console.log('[picked]', picked);
  if (picked.length < 5) throw new Error('picked-lt-5');

  const conf = await clickConfirm(page, frame);
  console.log('[confirm]', conf);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);

  const after = await verifyM1(page);
  console.log('[after]', after);
  await qn.saveDraft(page);
  await qn.shot(page, 'm1-after-commit', PRODUCT);

  // 尽量从页面抠 dbDraftId
  const dbDraftId = await page.evaluate(() => {
    const u = location.href;
    const m = u.match(/dbDraftId=(\d+)/);
    if (m) return m[1];
    try {
      const raw = sessionStorage.getItem('gpf') || localStorage.getItem('gpf') || '';
      const m2 = String(raw).match(/dbDraftId["\s:=]+(\d{7,})/);
      if (m2) return m2[1];
    } catch (_e) {}
    const html = document.documentElement.innerHTML || '';
    const m3 = html.match(/dbDraftId["\s:=]+(\d{7,})/);
    return m3 ? m3[1] : null;
  });
  console.log('[dbDraftId]', dbDraftId);

  fs.writeFileSync(
    path.join(qn.productRunsDir(PRODUCT), 'm1-commit-report.json'),
    JSON.stringify({ before, after, picked, conf, dbDraftId, url: page.url() }, null, 2),
    'utf8'
  );

  if (dbDraftId) {
    try {
      const cfgPath = path.join(qn.fieldsRoot, 'custom.json');
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      cfg.qnDraft = {
        ...(cfg.qnDraft || {}),
        dbDraftId,
        url: 'https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + dbDraftId,
        lastStage: 'custom_mains_1x1_filled',
        notes: '1:1×5 已落槽；dbDraftId 已写入；勿上架'
      };
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    } catch (e) {
      console.warn('[fields]', e.message);
    }
  }

  qn.writeCheckpoint(
    {
      stage: after && after.imgs >= 5 ? 'custom_mains_1x1_filled' : 'custom_mains_1x1_fail',
      notes: ['imgs=' + (after && after.imgs), 'dbDraftId=' + dbDraftId]
    },
    PRODUCT
  );

  process.exit(after && after.imgs >= 5 ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
