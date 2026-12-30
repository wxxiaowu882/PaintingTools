/**
 * se 草稿 3:4 主图 · 整图框选（自 _qn-geo-commit-m34.js）
 *
 * 平台强制裁剪弹层；我们的图已是 1440×1920。
 * 正确做法：在裁剪层用鼠标从 holder 左上拖到右下，盖满整图，再点「保存」。
 * 禁止依赖默认中心 750×1000；禁止只改 DOM style（保存不认）。
 *
 * 验收：槽内图 natural ≥1400×1860，或 URL crop 近似 0,0,1440,1920（允许数 px 误差）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const PRODUCT = 'custom';
const FOLDER = '09约画';
const WANT = ['custom-m34-0', 'custom-m34-1', 'custom-m34-2', 'custom-m34-3', 'custom-m34-4'];

async function get34Frame(page) {
  for (let i = 0; i < 50; i++) {
    const f = page.frames().find((x) => {
      try {
        return /select\.htm/i.test(x.url());
      } catch (_e) {
        return false;
      }
    });
    if (f) return f;
    const el = await page.$('#threeToFourImages');
    if (el) {
      const cf = await el.contentFrame();
      if (cf) return cf;
    }
    await page.waitForTimeout(250);
  }
  return null;
}

async function verify34(page) {
  return page.evaluate(async () => {
    const host = document.querySelectorAll('.sell-component-simply-images')[1];
    if (!host) return null;
    const imgs = [...host.querySelectorAll('img')];
    const rows = [];
    for (const img of imgs) {
      const thumb = img.src || '';
      const raw = thumb.replace(/_320x320q80_\.webp/, '').replace(/\.webp$/, '');
      const crop = (thumb.match(/~crop,([^~]+)~/) || [])[1] || null;
      const probe = new Image();
      const dim = await new Promise((res) => {
        probe.onload = () => res({ w: probe.naturalWidth, h: probe.naturalHeight });
        probe.onerror = () => res({ w: 0, h: 0 });
        probe.src = raw;
      });
      const parts = crop ? crop.split(',').map(Number) : null;
      const nearlyFull =
        dim.w >= 1400 &&
        dim.h >= 1860 &&
        (!parts || (parts[0] <= 20 && parts[1] <= 20 && parts[2] >= 1400 && parts[3] >= 1860));
      rows.push({ crop, dim, nearlyFull, src: thumb.slice(0, 140) });
    }
    return {
      imgs: rows.length,
      empty: host.querySelectorAll('.image-empty, .empty-container').length,
      rows,
      okCount: rows.filter((r) => r.nearlyFull).length
    };
  });
}

async function clear34Slots(page) {
  for (let round = 0; round < 8; round++) {
    const n = await page.evaluate(
      () => document.querySelectorAll('.sell-component-simply-images')[1].querySelectorAll('img').length
    );
    if (!n) return true;

    const host = page.locator('.sell-component-simply-images').nth(1);
    const img = host.locator('img').first();
    const box = await img.boundingBox();
    if (!box) break;

    // 悬停出「裁剪/替换/删除/AI作图」
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(700);

    // 菜单常在图右侧浮层
    let clicked = false;
    const dels = page.locator('text=删除');
    const cnt = await dels.count();
    for (let j = 0; j < cnt; j++) {
      const b = await dels.nth(j).boundingBox().catch(() => null);
      if (!b || b.width < 8 || b.height < 8 || b.height > 60) continue;
      // 只要在主图区域附近
      if (b.y > box.y - 40 && b.y < box.y + box.height + 80) {
        await dels.nth(j).click({ force: true });
        clicked = true;
        console.log('[del]', j, b);
        break;
      }
    }
    if (!clicked) {
      // 兜底：图右侧约菜单「删除」位置（第二或第三项）
      await page.mouse.click(box.x + box.width + 36, box.y + 52);
      console.log('[del-fallback-xy]');
    }
    await page.waitForTimeout(800);
    // 确认框
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((el) => {
        const t = (el.textContent || '').trim();
        return (t === '确定' || t === '删除') && el.getBoundingClientRect().width > 10;
      });
      if (b) b.click();
    });
    await page.waitForTimeout(500);
  }
  const left = await page.evaluate(
    () => document.querySelectorAll('.sell-component-simply-images')[1].querySelectorAll('img').length
  );
  console.log('[clear-left]', left);
  return left === 0;
}

async function openEmpty34(page) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('span')].find((n) => (n.textContent || '').trim() === '3:4主图');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(300);
  const host = page.locator('.sell-component-simply-images').nth(1);
  await host.scrollIntoViewIfNeeded();
  const empty = host.locator('.image-empty, .empty-container').first();
  if (!(await empty.count())) return false;
  const box = await empty.boundingBox();
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1800);
  return true;
}

/**
 * 进本品 / m34——兼容 next-tree（子夹为 level=2 兄弟）与旧 ztree。
 * 多品同名 m34：只点本品夹后面的那个。
 */
async function navToM34(page, frame) {
  // 0) 等素材树加载（3:4 弹层常先转圈，seen=[]）
  for (let w = 0; w < 40; w++) {
    const ready = await frame.evaluate(() => {
      const n = document.querySelectorAll(
        '.next-tree-node-label, span[class*=treeItem], a.level1, .ztree a'
      ).length;
      const spinning = /加载中|loading/i.test((document.body && document.body.innerText) || '');
      return { n, spinning };
    });
    console.log('[nav-wait-tree]', ready);
    if (ready.n >= 3 && !ready.spinning) break;
    await page.waitForTimeout(500);
  }

  // 1) 清搜索
  await frame.evaluate(() => {
    const inp = document.querySelector(
      'input[placeholder*="搜索"], input[placeholder*="图片"], input[type="text"]'
    );
    if (!inp) return;
    inp.focus();
    inp.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(400);

  // 2) next-tree / ztree 找品夹
  let found = { ok: false };
  for (let scrollTry = 0; scrollTry < 16; scrollTry++) {
    found = await frame.evaluate((folder) => {
      const label = [
        ...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1, a')
      ].find((el) => (el.textContent || '').trim() === folder);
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
      label.scrollIntoView({ block: 'center' });
      label.click();
      return { ok: true };
    }, FOLDER);
    console.log('[nav-folder]', found);
    if (found.ok) break;
    await page.waitForTimeout(400);
  }
  if (!found.ok) {
    // 兜底：搜文件名前缀
    const search = frame.locator('input[placeholder="搜索图片名称"], input[placeholder*="搜索"]');
    if (await search.count()) {
      await search.first().fill('custom-m34-');
      await search.first().press('Enter');
      await page.waitForTimeout(1500);
      const ok = await frame.evaluate(() => /custom-m34-\d\.jpg/.test((document.body && document.body.innerText) || ''));
      console.log('[nav-fallback-search]', ok);
      return ok;
    }
    return false;
  }
  await page.waitForTimeout(500);

  // 3) 展开直到出现可见的「m34」（ztree 折叠时 a.level2 仍在 DOM，点隐藏会假成功）
  for (let attempt = 0; attempt < 6; attempt++) {
    const state = await frame.evaluate((folder) => {
      const label = [
        ...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')
      ].find((el) => (el.textContent || '').trim() === folder);
      const li = label && (label.closest('li.next-tree-node') || label.closest('li'));
      if (!li) return { hasM34: false, why: 'no-li' };
      const sw = li.querySelector('span[id$=_switch], .button.switch, .next-tree-switcher, [class*=switcher]');
      if (sw && /close/.test(String(sw.className || ''))) {
        sw.click();
        return { hasM34: false, why: 'expanding-ztree' };
      }
      // next-tree 兄弟
      let n = li.nextElementSibling;
      const kids = [];
      while (n && String(n.getAttribute('level') || '') === '2') {
        kids.push((n.innerText || '').trim().split(/\n/)[0]);
        n = n.nextElementSibling;
      }
      // 旧 ztree：仅认可见 level2
      const nestedVisible = [...li.querySelectorAll('a.level2')].some((el) => {
        if (!/^m34$/.test((el.textContent || '').trim())) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const hasM34 = kids.includes('m34') || nestedVisible;
      if (!hasM34) {
        if (sw) sw.click();
        else if (label) label.click();
      }
      return { hasM34, kids };
    }, FOLDER);
    console.log('[nav-expand]', state);
    if (state.hasM34) break;
    await page.waitForTimeout(500);
  }

  // 4) 点可见 m34
  const clicked = await frame.evaluate((folder) => {
    const a1 = [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder);
    if (a1) {
      const li = a1.closest('li') || a1.parentElement;
      const m34 =
        li &&
        [...li.querySelectorAll('a.level2')].find((el) => {
          if (!/^m34$/.test((el.textContent || '').trim())) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
      if (m34) {
        m34.click();
        return { ok: true, via: 'ztree' };
      }
    }
    const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem]')].find(
      (el) => (el.textContent || '').trim() === folder
    );
    const li = label && (label.closest('li.next-tree-node') || label.closest('li'));
    if (!li) return { ok: false, why: 'no-folder-li' };
    let n = li.nextElementSibling;
    while (n && String(n.getAttribute('level') || '') === '2') {
      const t = (n.innerText || '').trim().split(/\n/)[0];
      if (t === 'm34') {
        const hit =
          n.querySelector('.next-tree-node-label, span[class*=treeItem]') ||
          n.querySelector('.next-tree-node-inner') ||
          n;
        hit.click();
        return { ok: true, via: 'next-tree-sibling' };
      }
      n = n.nextElementSibling;
    }
    return { ok: false, why: 'no-m34-sibling' };
  }, FOLDER);
  console.log('[nav-click]', clicked);
  await page.waitForTimeout(1500);

  // 等图名出现；懒加载再搜一次
  for (let i = 0; i < 10; i++) {
    const ok = await frame.evaluate(() => /custom-m34-\d\.jpg/.test((document.body && document.body.innerText) || ''));
    if (ok) return true;
    await page.waitForTimeout(400);
  }
  const search = frame.locator('input[placeholder="搜索图片名称"], input[placeholder*="搜索"]');
  if (await search.count()) {
    await search.first().fill('custom-m34-0');
    await search.first().press('Enter');
    await page.waitForTimeout(1500);
  }
  return frame.evaluate(() => /custom-m34-\d\.jpg/.test((document.body && document.body.innerText) || ''));
}

async function pickOne(frame, key) {
  return frame.evaluate((k) => {
    if (/裁剪尺寸/.test((document.body && document.body.innerText) || '')) {
      return { ok: false, why: 'already-crop' };
    }
    const hit = [...document.querySelectorAll('.item.pic')].find((n) => (n.innerText || '').includes(k));
    if (!hit) return { ok: false, why: 'not-found' };
    (hit.querySelector('.cover, img') || hit).click();
    return { ok: true, key: k };
  }, key);
}

/** 鼠标拖满 holder → 必要时补键入 1440×1920 → 保存 */
async function fullDragCropAndSave(page, frame) {
  let cropFrame = frame;
  for (let i = 0; i < 40; i++) {
    // 裁剪常在 select.htm iframe
    for (const f of page.frames()) {
      try {
        const has = await f.evaluate(() => !!document.querySelector('.jcrop-holder')).catch(() => false);
        if (has) {
          cropFrame = f;
          break;
        }
      } catch (_e) {}
    }
    const ready = await cropFrame
      .evaluate(
        () =>
          /裁剪尺寸/.test((document.body && document.body.innerText) || '') &&
          !!document.querySelector('.jcrop-holder')
      )
      .catch(() => false);
    if (ready) break;
    await page.waitForTimeout(250);
  }

  const iframeBox = await page
    .locator('iframe[src*="select.htm"], #threeToFourImages iframe, iframe[src*="threeToFour"]')
    .first()
    .boundingBox()
    .catch(() => null);
  const geom = await cropFrame.evaluate(() => {
    const holder = document.querySelector('.jcrop-holder');
    if (!holder) return null;
    const r = holder.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (!iframeBox || !geom) {
    return { ok: false, why: 'no-geom', iframeBox: !!iframeBox, geom };
  }
  frame = cropFrame;

  // 从左上角内侧拖到右下角内侧（1px），盖满
  const x0 = iframeBox.x + geom.x + 1;
  const y0 = iframeBox.y + geom.y + 1;
  const x1 = iframeBox.x + geom.x + geom.w - 1;
  const y1 = iframeBox.y + geom.y + geom.h - 1;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 24 });
  await page.mouse.up();
  await page.waitForTimeout(500);

  // 若宽高未到 1440/1920，再键入一次（拖满后通常可接受）
  const vals = await frame.evaluate(() =>
    [...document.querySelectorAll('input[type=text]')].map((i) => i.value)
  );
  console.log('[crop-vals-after-drag]', vals);
  const w = parseInt(vals[1], 10) || 0;
  const h = parseInt(vals[2], 10) || 0;
  if (w < 1400 || h < 1860) {
    const locs = frame.locator('input[type=text]');
    await locs.nth(1).click({ clickCount: 3 });
    await page.keyboard.type('1440', { delay: 40 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await locs.nth(2).click({ clickCount: 3 });
    await page.keyboard.type('1920', { delay: 40 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    // 键入可能又缩：再拖一次满
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 24 });
    await page.mouse.up();
    await page.waitForTimeout(400);
  }

  const beforeSave = await frame.evaluate(() => {
    const holder = document.querySelector('.jcrop-holder');
    const sel = holder && [...holder.children].find((el) => el.style && el.style.width && !/tracker/i.test(el.className || ''));
    return {
      vals: [...document.querySelectorAll('input[type=text]')].map((i) => i.value),
      sel: sel
        ? { l: sel.style.left, t: sel.style.top, cw: sel.clientWidth, ch: sel.clientHeight }
        : null,
      hw: holder && holder.clientWidth,
      hh: holder && holder.clientHeight
    };
  });
  console.log('[pre-save]', beforeSave);

  const saved = await frame.evaluate(() => {
    const el = [...document.querySelectorAll('div.btn')].find(
      (n) => (n.innerText || '').trim() === '保存' && /btn/i.test(String(n.className || ''))
    );
    if (!el) return false;
    el.click();
    return true;
  });
  if (!saved) return { ok: false, why: 'no-save-btn' };
  await page.waitForTimeout(1600);
  for (let i = 0; i < 20; i++) {
    const still = await frame
      .evaluate(() => /裁剪尺寸/.test((document.body && document.body.innerText) || ''))
      .catch(() => false);
    if (!still) break;
    await page.waitForTimeout(200);
  }
  return { ok: true, beforeSave };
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
  await page.waitForTimeout(400);

  const before = await verify34(page);
  console.log('[before]', before);
  if (before && before.imgs > 0) {
    console.log('[clearing slots]');
    await clear34Slots(page);
    await qn.shot(page, 'm34-cleared', PRODUCT);
  }

  const done = [];
  const log = [];

  for (let round = 0; round < 10; round++) {
    const v = await verify34(page);
    console.log('[verify]', v && { imgs: v.imgs, okCount: v.okCount, crops: v.rows.map((r) => r.crop) });
    if (v && v.okCount >= 5) break;

    // 若上轮裁剪框还在，先接着裁，勿再开空槽
    const cropOpen = await page.evaluate(() => /裁剪尺寸|支持裁剪/.test((document.body && document.body.innerText) || ''));
    let frame = await get34Frame(page);
    if (cropOpen && frame) {
      const nextKeyStuck = WANT.find((k) => !done.includes(k));
      console.log('[resume-crop]', nextKeyStuck);
      const crop = await fullDragCropAndSave(page, frame);
      console.log('[crop]', nextKeyStuck, crop);
      if (crop.ok && nextKeyStuck) done.push(nextKeyStuck);
      log.push({ round, key: nextKeyStuck, crop, resume: true });
      await page.waitForTimeout(600);
      continue;
    }

    const opened = await openEmpty34(page);
    if (!opened) {
      console.log('[no-empty]');
      break;
    }
    frame = await get34Frame(page);
    if (!frame) throw new Error('34-frame-missing');

    const inFolder = await navToM34(page, frame);
    console.log('[in-m34]', inFolder);
    if (!inFolder) {
      await qn.shot(page, 'm34-nav-fail', PRODUCT);
      throw new Error('m34-folder-empty');
    }

    const nextKey = WANT.find((k) => !done.includes(k));
    if (!nextKey) break;

    const picked = await pickOne(frame, nextKey);
    console.log('[pick]', picked);
    if (!picked.ok) {
      console.warn('[pick-miss]', picked);
      await page.waitForTimeout(800);
      continue;
    }

    const crop = await fullDragCropAndSave(page, frame);
    console.log('[crop]', nextKey, crop);
    if (crop.ok) done.push(nextKey);
    else await qn.shot(page, 'm34-crop-fail-' + nextKey, PRODUCT);
    log.push({ round, key: nextKey, crop });
    await page.waitForTimeout(500);
  }

  await page.keyboard.press('Escape').catch(() => {});
  await qn.saveDraft(page);
  await qn.shot(page, 'm34-after-full', PRODUCT);
  const verify = await verify34(page);
  console.log('[final]', verify, 'done', done);

  fs.writeFileSync(
    path.join(qn.productRunsDir(PRODUCT), 'm34-commit-report.json'),
    JSON.stringify({ done, log, verify }, null, 2),
    'utf8'
  );
  qn.writeCheckpoint(
    {
      stage: 'custom_m34_committed',
      notes: [
        'full-drag-crop',
        'done=' + done.join(','),
        'okCount=' + (verify && verify.okCount),
        'imgs=' + (verify && verify.imgs)
      ]
    },
    PRODUCT
  );

  process.exit(verify && verify.okCount >= 5 ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
