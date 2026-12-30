/**
 * 安全上传到当前素材夹（防误入 Agiso）
 *
 * 流程：
 * 1) 进入目标夹并校验面包屑
 * 2) 点上传 → 弹层
 * 3) 强制核对「上传到」= destLabel；若是 Agiso 则改选
 * 4) setFiles 到 multiple input
 * 5) 等文件列表里「文件夹」列全部 = destLabel（否则取消中止）
 * 6) 等上传成功 → 隐藏/完成
 * 7) 回目标夹验收张数
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-sucai-upload-safe.js --product=geo --only=m34
 *   node scripts/_qn-sucai-upload-safe.js --product=port --only=detail --clear   # 先删夹内旧图再整批上传
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const repoRoot = path.resolve(qn.baRoot, '..', '..');
const SPECS = {
  geo: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '01静物写生室'
    ),
    jobs: [
      { id: 'm1', remote: ['01静物写生室', 'm1'], dir: ['主图', 'm1'], re: /^geo-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['01静物写生室', 'm34'], dir: ['主图', 'm34'], re: /^geo-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['01静物写生室', '详情'], dir: ['详情'], re: /^geo-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  port: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '02肖像写生室'
    ),
    jobs: [
      { id: 'm1', remote: ['02肖像写生室', 'm1'], dir: ['主图', 'm1'], re: /^port-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['02肖像写生室', 'm34'], dir: ['主图', 'm34'], re: /^port-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['02肖像写生室', '详情'], dir: ['详情'], re: /^port-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  jie: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '03晓阶'
    ),
    jobs: [
      { id: 'm1', remote: ['03晓阶', 'm1'], dir: ['主图', 'm1'], re: /^jie-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['03晓阶', 'm34'], dir: ['主图', 'm34'], re: /^jie-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['03晓阶', '详情'], dir: ['详情'], re: /^jie-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  se: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '04晓色'
    ),
    jobs: [
      { id: 'm1', remote: ['04晓色', 'm1'], dir: ['主图', 'm1'], re: /^se-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['04晓色', 'm34'], dir: ['主图', 'm34'], re: /^se-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['04晓色', '详情'], dir: ['详情'], re: /^se-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  mu: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '05晓摹'
    ),
    jobs: [
      { id: 'm1', remote: ['05晓摹', 'm1'], dir: ['主图', 'm1'], re: /^mu-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['05晓摹', 'm34'], dir: ['主图', 'm34'], re: /^mu-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['05晓摹', '详情'], dir: ['详情'], re: /^mu-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  vb: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '06视觉领悟·基础'
    ),
    jobs: [
      { id: 'm1', remote: ['06视觉领悟·基础', 'm1'], dir: ['主图', 'm1'], re: /^vb-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['06视觉领悟·基础', 'm34'], dir: ['主图', 'm34'], re: /^vb-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['06视觉领悟·基础', '详情'], dir: ['详情'], re: /^vb-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  vp: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '07视觉领悟·人像'
    ),
    jobs: [
      { id: 'm1', remote: ['07视觉领悟·人像', 'm1'], dir: ['主图', 'm1'], re: /^vp-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['07视觉领悟·人像', 'm34'], dir: ['主图', 'm34'], re: /^vp-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['07视觉领悟·人像', '详情'], dir: ['详情'], re: /^vp-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  pro: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '08Pro'
    ),
    jobs: [
      { id: 'm1', remote: ['08Pro', 'm1'], dir: ['主图', 'm1'], re: /^pro-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['08Pro', 'm34'], dir: ['主图', 'm34'], re: /^pro-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['08Pro', '详情'], dir: ['详情'], re: /^pro-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  custom: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '09约画'
    ),
    jobs: [
      { id: 'm1', remote: ['09约画', 'm1'], dir: ['主图', 'm1'], re: /^custom-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['09约画', 'm34'], dir: ['主图', 'm34'], re: /^custom-m34-\d+\.jpg$/i, dest: 'm34' },
      { id: 'detail', remote: ['09约画', '详情'], dir: ['详情'], re: /^custom-z\d+[a-z]?\.jpg$/i, dest: '详情' }
    ]
  },
  customDep: {
    localRoot: path.join(
      repoRoot,
      '自用工具文件_不部署',
      '设计方案确认',
      '淘宝各品切图',
      '10约画定金'
    ),
    jobs: [
      { id: 'm1', remote: ['10约画定金', 'm1'], dir: ['主图', 'm1'], re: /^customDep-m1-\d+\.jpg$/i, dest: 'm1' },
      { id: 'm34', remote: ['10约画定金', 'm34'], dir: ['主图', 'm34'], re: /^customDep-m34-\d+\.jpg$/i, dest: 'm34' },
      {
        id: 'detail',
        remote: ['10约画定金', '详情'],
        dir: ['详情'],
        re: /^customDep-z\d+[a-z]?\.jpg$/i,
        dest: '详情'
      }
    ]
  }
};

function parseArgs(argv) {
  const opts = { product: 'geo', only: 'all', replace: [], clear: false };
  for (const a of argv) {
    if (a.startsWith('--product=')) opts.product = a.slice(10).trim();
    else if (a.startsWith('--only=')) opts.only = a.slice(7).trim();
    else if (a === '--clear' || a === '--clear-remote') opts.clear = true;
    else if (a.startsWith('--replace=')) {
      opts.replace = a
        .slice(10)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return opts;
}

/**
 * 普通删除（非强制删除）：悬停卡片 → 点 .img-bottom-deleted → 确认。
 * 顶栏没有「删除」按钮；删除在卡片底栏垃圾桶图标上。
 */
async function deleteRemoteNames(page, names) {
  if (!names.length) return { deleted: [] };
  const deleted = [];
  for (const name of names) {
    const box = await page.evaluate((n) => {
      const el = [...document.querySelectorAll('.mid-lis-name, [title]')].find((e) => {
        const t = String(e.getAttribute('title') || e.innerText || '').trim();
        return t.toLowerCase() === n.toLowerCase();
      });
      const card = el && (el.closest('li') || el.closest('[class*="item"]') || el.parentElement);
      if (!card) return null;
      const r = card.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + Math.min(r.height * 0.55, r.height - 20), w: r.width, h: r.height };
    }, name);
    if (!box) {
      console.log('[delete miss card]', name);
      continue;
    }
    // 滚到可见再悬停
    await page.evaluate((n) => {
      const el = [...document.querySelectorAll('.mid-lis-name, [title]')].find((e) => {
        const t = String(e.getAttribute('title') || e.innerText || '').trim();
        return t.toLowerCase() === n.toLowerCase();
      });
      const card = el && (el.closest('li') || el.closest('[class*="item"]') || el.parentElement);
      if (card) card.scrollIntoView({ block: 'center', inline: 'nearest' });
    }, name);
    await page.waitForTimeout(300);
    const box2 = await page.evaluate((n) => {
      const el = [...document.querySelectorAll('.mid-lis-name, [title]')].find((e) => {
        const t = String(e.getAttribute('title') || e.innerText || '').trim();
        return t.toLowerCase() === n.toLowerCase();
      });
      const card = el && (el.closest('li') || el.closest('[class*="item"]') || el.parentElement);
      if (!card) return null;
      const r = card.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + Math.min(r.height * 0.55, r.height - 20) };
    }, name);
    if (!box2) continue;
    await page.mouse.move(box2.x, box2.y);
    await page.waitForTimeout(450);
    const trashBox = await page.evaluate((n) => {
      const el = [...document.querySelectorAll('.mid-lis-name, [title]')].find((e) => {
        const t = String(e.getAttribute('title') || e.innerText || '').trim();
        return t.toLowerCase() === n.toLowerCase();
      });
      const card = el && (el.closest('li') || el.closest('[class*="item"]') || el.parentElement);
      if (!card) return null;
      const trash =
        card.querySelector('a.img-bottom-deleted, .icon-deleted, a[class*="deleted"]') ||
        [...card.querySelectorAll('a')].find((a) => /deleted|delete/i.test(a.className || ''));
      if (!trash) return null;
      const r = trash.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, name);
    console.log('[delete icon]', name, trashBox ? 'ok' : 'no-icon');
    if (!trashBox) continue;
    await page.mouse.click(trashBox.x, trashBox.y);
    await page.waitForTimeout(600);
    // 确认框：「是否确认删除所选的未引用图片?」→「确定」（进回收站，非强制删除）
    const confirm = page
      .locator('button, .next-btn, span')
      .filter({ hasText: /^确定$/ })
      .last();
    if (await confirm.count()) {
      await confirm.click({ force: true });
      console.log('[delete confirm]', name, '确定');
    } else {
      const ok = await page.evaluate(() => {
        const hit = [...document.querySelectorAll('button, .next-btn, span, a')].find((el) => {
          const t = (el.textContent || '').trim();
          const r = el.getBoundingClientRect();
          return t === '确定' && r.width > 20 && r.height > 10 && !/强制/.test((el.parentElement && el.parentElement.innerText) || '');
        });
        if (hit) {
          hit.click();
          return true;
        }
        return false;
      });
      console.log('[delete confirm eval]', name, ok);
    }
    await page.waitForTimeout(1400);
    deleted.push(name);
  }
  return { deleted };
}

async function dismiss(page) {
  for (let i = 0; i < 6; i++) {
    const hide = page.locator('button, span, a').filter({ hasText: /^隐藏$/ });
    if (await hide.count()) await hide.first().click({ force: true }).catch(() => {});
    const cancel = page.locator('.next-overlay-wrapper button').filter({ hasText: /^取消$/ });
    if (await cancel.count()) await cancel.first().click({ force: true }).catch(() => {});
    const done = page.locator('button, span').filter({ hasText: /^完成$/ });
    if (await done.count()) await done.first().click({ force: true }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
  }
}

/**
 * 进素材夹。平台已换 next-tree：子夹是本品后 level=2 **兄弟**，多品同名 m1/详情 禁止点全局第一个。
 * 旧 ztree（a.level1 内嵌 a.level2）仍作兜底。
 */
async function enterRemote(page, segments) {
  await dismiss(page);
  const root = segments[0];
  const child = segments[1] || null;

  // 全部图片
  await page.evaluate(() => {
    const all = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level0, a')].find(
      (el) => /^\s*全部图片\s*$/.test((el.textContent || '').trim())
    );
    if (all) all.click();
  });
  await page.waitForTimeout(400);

  // 滚到本品并点开
  let foundRoot = false;
  for (let scrollTry = 0; scrollTry < 12; scrollTry++) {
    foundRoot = await page.evaluate((name) => {
      const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')].find(
        (el) => (el.textContent || '').trim() === name
      );
      if (!label) {
        const tree = document.querySelector('.next-tree, .ztree, [class*=tree]');
        if (tree) tree.scrollTop = Math.min((tree.scrollTop || 0) + 200, tree.scrollHeight || 9999);
        return false;
      }
      label.scrollIntoView({ block: 'center' });
      label.click();
      return true;
    }, root);
    if (foundRoot) break;
    await page.waitForTimeout(300);
  }
  if (!foundRoot) throw new Error('enterRemote-no-root:' + root);
  await page.waitForTimeout(500);

  if (child) {
    // 硬：ztree 折叠时 a.level2 仍在 DOM，点隐藏节点会假成功、面包屑不变 → 必须先展开
    for (let attempt = 0; attempt < 6; attempt++) {
      const state = await page.evaluate(
        ({ rootName, childName }) => {
          const label = [...document.querySelectorAll('.next-tree-node-label, span[class*=treeItem], a.level1')].find(
            (el) => (el.textContent || '').trim() === rootName
          );
          const li = label && (label.closest('li.next-tree-node') || label.closest('li'));
          if (!li) return { ok: false, why: 'no-li' };

          // 1) ztree：先确保 switch 打开
          const sw = li.querySelector('span[id$=_switch], .button.switch, .next-tree-switcher, [class*=switcher]');
          if (sw && /close/.test(String(sw.className || ''))) {
            sw.click();
            return { ok: false, why: 'expanding-ztree' };
          }

          // 2) ztree：仅点「可见」的 level2（offsetParent 非 null）
          const nested = [...li.querySelectorAll('a.level2')].find((x) => {
            if (String(x.textContent || '').trim() !== childName) return false;
            const r = x.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (nested) {
            nested.click();
            return { ok: true, via: 'ztree-nested' };
          }

          // 3) next-tree：本品后 level=2 兄弟
          let n = li.nextElementSibling;
          const kids = [];
          while (n && String(n.getAttribute('level') || '') === '2') {
            kids.push((n.innerText || '').trim().split(/\n/)[0]);
            n = n.nextElementSibling;
          }
          if (kids.includes(childName)) {
            n = li.nextElementSibling;
            while (n && String(n.getAttribute('level') || '') === '2') {
              const t = (n.innerText || '').trim().split(/\n/)[0];
              if (t === childName) {
                const hit =
                  n.querySelector('.next-tree-node-label, span[class*=treeItem]') ||
                  n.querySelector('.next-tree-node-inner') ||
                  n;
                hit.click();
                return { ok: true, via: 'next-tree-sibling', kids };
              }
              n = n.nextElementSibling;
            }
          }
          if (sw) sw.click();
          else if (label) label.click();
          return { ok: false, why: 'expanding', kids };
        },
        { rootName: root, childName: child }
      );
      console.log('[enterRemote]', root, '→', child, state);
      if (state.ok) break;
      if (attempt === 5) throw new Error('enterRemote-child-fail:' + JSON.stringify(state));
      await page.waitForTimeout(500);
    }
  }

  await page.waitForTimeout(900);
  const last = segments[segments.length - 1];
  let crumbs = [];
  for (let i = 0; i < 8; i++) {
    crumbs = await page.evaluate(() =>
      [...document.querySelectorAll('.next-breadcrumb-text')].map((e) => e.textContent.trim())
    );
    if (crumbs.includes(last) || crumbs[crumbs.length - 1] === last) break;
    await page.waitForTimeout(350);
  }
  if (!crumbs.includes(last) && crumbs[crumbs.length - 1] !== last) {
    throw new Error('breadcrumb-miss:' + crumbs.join('>') + ' want=' + last);
  }
  if (crumbs.some((c) => /Agiso|勿删/.test(c))) throw new Error('breadcrumb-agiso:' + crumbs.join('>'));
  // 硬：多级路径必须含本品根，否则同名 m1 会假报「子账号无上传权限」
  if (segments.length > 1 && !crumbs.includes(root)) {
    throw new Error('breadcrumb-root-miss:' + crumbs.join('>') + ' wantRoot=' + root);
  }
  console.log('[enterRemote crumbs]', crumbs.join('>'));
  return crumbs;
}

function listLocal(job, root) {
  const dir = path.join(root, ...job.dir);
  return fs
    .readdirSync(dir)
    .filter((f) => job.re.test(f))
    .sort()
    .map((f) => path.join(dir, f));
}

async function listRemoteMatching(page, re) {
  /* 素材中心列表懒加载：只读首屏会少计（Pro 曾 36/47 假缺）。滚到底收齐再比。 */
  const names = new Set();
  for (let i = 0; i < 48; i++) {
    const batch = await page.evaluate((src) => {
      const rx = new RegExp(src, 'i');
      return [
        ...new Set(
          [...document.querySelectorAll('.mid-lis-name, [title], img[alt]')]
            .map((e) =>
              String(e.getAttribute('title') || e.getAttribute('alt') || e.innerText || '').trim()
            )
            .filter((t) => rx.test(t))
        )
      ];
    }, re.source);
    batch.forEach((n) => names.add(n));
    const moved = await page.evaluate(() => {
      const cands = [
        ...document.querySelectorAll(
          '.mid-list, .picture-list, .itemList, .next-loading-wrap, [class*="List"], [class*="list"]'
        )
      ].filter((el) => el.scrollHeight > el.clientHeight + 40);
      const el = cands[0] || document.scrollingElement || document.documentElement;
      const before = el.scrollTop || 0;
      el.scrollTop = before + 560;
      return (el.scrollTop || 0) > before + 8;
    });
    await page.waitForTimeout(220);
    if (!moved && i > 2) break;
  }
  await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    el.scrollTop = 0;
  });
  return [...names].sort();
}

async function ensureDest(page, dest, productRoot) {
  const dlg = page.locator('.next-overlay-wrapper').filter({ hasText: /上传图片|上传到/ }).first();
  const text = (await dlg.innerText()).replace(/\s+/g, ' ');
  console.log('[upload dest line]', text.slice(0, 180));
  // 已在正确目标且无权限墙 / Agiso
  if (/子账号暂无图片上传权限/.test(text)) {
    throw new Error('upload-perm-denied-wrong-folder-or-real:' + text.slice(0, 120));
  }
  if (new RegExp(`上传到\\s*${dest}\\b`).test(text) && !/Agiso/.test(text)) {
    return true;
  }
  // 改目标
  await page.evaluate(() => {
    const root = document.querySelector('.next-overlay-wrapper');
    if (!root) return;
    const hit = [...root.querySelectorAll('span, div, a')].find((el) => {
      const t = String(el.innerText || '').replace(/\s+/g, ' ').trim();
      return /^上传到/.test(t) || /Agiso|勿删/.test(t);
    });
    if (hit) hit.click();
  });
  await page.waitForTimeout(800);
  const overlay = page.locator('.next-overlay-wrapper');
  // 先点本品根夹，再点 dest（禁止硬编码 01静物）
  if (productRoot && (await overlay.getByText(productRoot, { exact: true }).count())) {
    await overlay.getByText(productRoot, { exact: true }).last().click({ force: true });
    await page.waitForTimeout(600);
  }
  const destHit = overlay.getByText(dest, { exact: true });
  if (!(await destHit.count())) throw new Error('cannot-select-dest:' + dest);
  await destHit.last().click({ force: true });
  await page.waitForTimeout(500);
  const after = (await dlg.innerText()).replace(/\s+/g, ' ');
  if (/子账号暂无图片上传权限/.test(after)) {
    throw new Error('upload-perm-denied-after-dest:' + after.slice(0, 120));
  }
  if (/Agiso/.test(after)) throw new Error('dest-still-agiso:' + after.slice(0, 120));
  if (!after.includes(dest)) throw new Error('dest-not-applied:' + after.slice(0, 120));
  return true;
}

async function uploadJob(page, job, files, replaceNames, clearAll) {
  await enterRemote(page, job.remote);
  const before = await listRemoteMatching(page, job.re);
  // --clear：先删夹内本正则全部旧图（重烤整批重装）
  if (clearAll && before.length) {
    console.log('[clear-remote]', before.length, before.join(','));
    await deleteRemoteNames(page, before);
    await dismiss(page);
    await enterRemote(page, job.remote);
  }
  const beforeAfterClear = clearAll ? await listRemoteMatching(page, job.re) : before;
  const replaceSet = new Set((replaceNames || []).map((n) => n.toLowerCase()));
  const toReplace = beforeAfterClear.filter((n) => replaceSet.has(n.toLowerCase()));
  if (toReplace.length) {
    console.log('[replace]', toReplace.join(','));
    await deleteRemoteNames(page, toReplace);
    await dismiss(page);
    await enterRemote(page, job.remote);
  }
  const before2 = await listRemoteMatching(page, job.re);
  const missing = files.filter((f) => !before2.includes(path.basename(f)));
  console.log('[job]', job.id, 'have', before2.length, 'upload', missing.length);
  if (!missing.length) return { skipped: true, before: before2, after: before2, cleared: clearAll };

  await dismiss(page);
  // 上传前再核对面包屑含本品根（防 enter 后被其它点击冲掉）
  const crumbsBeforeUpload = await page.evaluate(() =>
    [...document.querySelectorAll('.next-breadcrumb-text')].map((e) => e.textContent.trim())
  );
  console.log('[before-upload crumbs]', crumbsBeforeUpload.join('>'));
  if (job.remote[0] && !crumbsBeforeUpload.includes(job.remote[0])) {
    throw new Error('pre-upload-root-miss:' + crumbsBeforeUpload.join('>'));
  }
  await page.locator('.itemList-head-btn-item').filter({ hasText: /^上传$/ }).click({ force: true });
  await page.waitForTimeout(1500);
  // 上传弹层偶发慢开：等「上传到」
  for (let i = 0; i < 20; i++) {
    const ready = await page.locator('.next-overlay-wrapper').filter({ hasText: /上传图片|上传到/ }).count();
    if (ready) break;
    await page.waitForTimeout(400);
  }
  // 若一开就是权限墙：关弹层 → 重进本品夹 → 再开上传（假权限常见于错夹残留）
  let dlgText = await page.evaluate(() => {
    const dlg = [...document.querySelectorAll('.next-overlay-wrapper')].find((el) =>
      /上传图片|上传到/.test(el.innerText || '')
    );
    return dlg ? (dlg.innerText || '').replace(/\s+/g, ' ') : '';
  });
  if (/子账号暂无图片上传权限/.test(dlgText)) {
    console.warn('[upload] perm-wall once, re-enter', job.remote.join('/'));
    await page.locator('.next-overlay-wrapper button').filter({ hasText: /^取消$/ }).first().click({ force: true }).catch(() => {});
    await dismiss(page);
    await enterRemote(page, job.remote);
    await page.locator('.itemList-head-btn-item').filter({ hasText: /^上传$/ }).click({ force: true });
    await page.waitForTimeout(1500);
    dlgText = await page.evaluate(() => {
      const dlg = [...document.querySelectorAll('.next-overlay-wrapper')].find((el) =>
        /上传图片|上传到/.test(el.innerText || '')
      );
      return dlg ? (dlg.innerText || '').replace(/\s+/g, ' ') : '';
    });
    if (/子账号暂无图片上传权限/.test(dlgText)) {
      throw new Error('upload-perm-denied-persist:' + dlgText.slice(0, 120));
    }
  }
  await ensureDest(page, job.dest, job.remote[0]);
  await qn.shot(page, `safe-dest-${job.id}`, job.remote[0].includes('肖像') ? 'port' : 'geo');

  const multi = page.locator('.next-overlay-wrapper input[type="file"][multiple]');
  if (!(await multi.count())) {
    const body = await page.evaluate(() =>
      ((document.querySelector('.next-overlay-wrapper') || document.body).innerText || '').replace(/\s+/g, ' ').slice(0, 200)
    );
    throw new Error('multi-input-missing:' + body);
  }

  // 分批 5
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    console.log('[setFiles]', batch.map((f) => path.basename(f)).join(','));
    await multi.first().setInputFiles(batch);
    await page.waitForTimeout(2000);

    // 硬闸：仅当进度表行里「文件名 + Agiso」同时出现（侧栏有 Agiso 不算）
    const folderCol = await page.evaluate(() => {
      const t = (document.body.innerText || '').replace(/\s+/g, ' ');
      const bad = /geo-[a-z0-9-]+\.jpe?g[^.]{0,40}Agiso/i.test(t) || /Agiso[^.]{0,40}geo-[a-z0-9-]+\.jpe?g/i.test(t);
      const snip = t.match(/geo-[a-z0-9-]+\.jpe?g.{0,50}Agiso|Agiso.{0,50}geo-[a-z0-9-]+\.jpe?g/i)?.[0] || null;
      return { bad, snip };
    });
    if (folderCol.bad) {
      console.error('[ABORT] uploading into Agiso:', folderCol.snip);
      await page.locator('button, span').filter({ hasText: /^取消$|^隐藏$/ }).first().click({ force: true }).catch(() => {});
      throw new Error('abort-agiso-upload');
    }

    // 等本批
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      const t = await page.evaluate(() => document.body.innerText || '');
      if (/请求过于频繁/.test(t)) {
        await page.waitForTimeout(8000);
        continue;
      }
      if (/上传成功|上传完成|隐藏/.test(t) && !/上传中\.\.\./.test(t)) break;
      await page.waitForTimeout(800);
    }
    await page.waitForTimeout(job.id === 'detail' ? 3000 : 1500);
  }

  await dismiss(page);
  await enterRemote(page, job.remote);
  const after = await listRemoteMatching(page, job.re);
  await qn.shot(page, `safe-after-${job.id}`, job.remote[0].includes('肖像') ? 'port' : 'geo');
  return { skipped: false, before, after, wanted: files.length, cleared: !!clearAll };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const spec = SPECS[opts.product];
  const jobs = spec.jobs.filter((j) => opts.only === 'all' || j.id === opts.only);
  // 勿在发品草稿页上 goto（会触发 beforeunload / ProtocolError）；优先复用已开素材中心页
  const { context, page: attached } = await qn.attach({ allowLaunch: false });
  attached.on('dialog', (d) => d.dismiss().catch(() => {}));
  let page = context.pages().find((p) => {
    try {
      const u = p.url() || '';
      return /sucai\.wangpu\.taobao\.com/i.test(u) && !/chrome-error/i.test(u);
    } catch (_e) {
      return false;
    }
  });
  if (!page) {
    page = await context.newPage();
    page.on('dialog', (d) => d.accept().catch(() => {}));
    const urls = [
      'https://sucai.wangpu.taobao.com/',
      'https://qn.taobao.com/home.htm/material-center/mine-material/sucai-tu?from=sucai'
    ];
    let opened = false;
    for (const u of urls) {
      try {
        await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 });
        opened = true;
        break;
      } catch (eGo) {
        console.warn('[sucai-goto-fail]', u, eGo && eGo.message);
      }
    }
    if (!opened) throw new Error('sucai-goto-all-failed');
  } else {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.bringToFront();
    console.log('[reuse-sucai]', page.url());
  }
  await page.waitForTimeout(1200);

  const report = { at: new Date().toISOString(), clear: opts.clear, jobs: [] };
  for (const job of jobs) {
    const files = listLocal(job, spec.localRoot);
    if (!files.length) throw new Error('local-empty:' + job.id + ' under ' + spec.localRoot);
    const r = await uploadJob(page, job, files, opts.replace, opts.clear);
    report.jobs.push({ id: job.id, ...r, found: (r.after || []).length });
    console.log('[result]', job.id, 'found', (r.after || []).length, '/', files.length);
  }
  const out = path.join(qn.productRunsDir(opts.product), 'safe-upload-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8');
  console.log('[report]', out);
  const bad = report.jobs.some((j) => (j.after || []).length < (j.wanted || j.after.length));
  qn.writeCheckpoint({ stage: bad ? 'sucai_upload_partial' : 'sucai_upload_ok', notes: ['safe upload ' + opts.only] }, opts.product);
  process.exit(bad ? 2 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
