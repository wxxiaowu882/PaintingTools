/**
 * 素材中心：按本地品夹镜像建文件夹（仅新建缺失夹，不删、不上传、不改名）
 *
 * 默认 geo：
 *   全部图片 / 01静物写生室 / 主图 / m1
 *                       / 主图 / m34
 *                       / 详情
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-sucai-ensure-folders.js --product=geo
 *   node scripts/_qn-sucai-ensure-folders.js --product=geo --dry-run
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const SUCAI = 'https://sucai.wangpu.taobao.com/';

const PRODUCT_FOLDERS = {
  geo: {
    root: '01静物写生室',
    paths: [
      ['01静物写生室'],
      ['01静物写生室', '主图'],
      ['01静物写生室', '主图', 'm1'],
      ['01静物写生室', '主图', 'm34'],
      ['01静物写生室', '详情']
    ]
  },
  // 与 _qn-sucai-upload-safe 一致：品夹下扁平 m1 / m34 / 详情
  port: {
    root: '02肖像写生室',
    paths: [
      ['02肖像写生室'],
      ['02肖像写生室', 'm1'],
      ['02肖像写生室', 'm34'],
      ['02肖像写生室', '详情']
    ]
  },
  jie: {
    root: '03晓阶',
    paths: [
      ['03晓阶'],
      ['03晓阶', 'm1'],
      ['03晓阶', 'm34'],
      ['03晓阶', '详情']
    ]
  },
  se: {
    root: '04晓色',
    paths: [
      ['04晓色'],
      ['04晓色', 'm1'],
      ['04晓色', 'm34'],
      ['04晓色', '详情']
    ]
  },
  mu: {
    root: '05晓摹',
    paths: [
      ['05晓摹'],
      ['05晓摹', 'm1'],
      ['05晓摹', 'm34'],
      ['05晓摹', '详情']
    ]
  },
  vb: {
    root: '06视觉领悟·基础',
    paths: [
      ['06视觉领悟·基础'],
      ['06视觉领悟·基础', 'm1'],
      ['06视觉领悟·基础', 'm34'],
      ['06视觉领悟·基础', '详情']
    ]
  },
  vp: {
    root: '07视觉领悟·人像',
    paths: [
      ['07视觉领悟·人像'],
      ['07视觉领悟·人像', 'm1'],
      ['07视觉领悟·人像', 'm34'],
      ['07视觉领悟·人像', '详情']
    ]
  },
  pro: {
    root: '08Pro',
    paths: [
      ['08Pro'],
      ['08Pro', 'm1'],
      ['08Pro', 'm34'],
      ['08Pro', '详情']
    ]
  },
  custom: {
    root: '09约画',
    paths: [
      ['09约画'],
      ['09约画', 'm1'],
      ['09约画', 'm34'],
      ['09约画', '详情']
    ]
  },
  customDep: {
    root: '10约画定金',
    paths: [
      ['10约画定金'],
      ['10约画定金', 'm1'],
      ['10约画定金', 'm34'],
      ['10约画定金', '详情']
    ]
  }
};

function parseArgs(argv) {
  const opts = { product: 'geo', dryRun: false };
  for (const a of argv) {
    if (a.startsWith('--product=')) opts.product = a.slice('--product='.length).trim();
    else if (a === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

async function dismissGuides(page) {
  for (let i = 0; i < 6; i++) {
    const skip = page.getByText('跳过', { exact: true });
    if (await skip.count()) {
      await skip.first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(400);
      continue;
    }
    const next = page.getByText('下一步', { exact: true });
    if (await next.count()) {
      await next.first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(400);
      continue;
    }
    break;
  }
  await page.keyboard.press('Escape').catch(() => {});
}

async function listSidebarFolders(page) {
  return page.evaluate(() => {
    const out = [];
    const links = document.querySelectorAll(
      'a.level0, a.level1, a.level2, a.level3, .ztree a, .next-tree-node-label, span[class*=treeItem]'
    );
    for (const a of links) {
      const t = String(a.innerText || a.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (t) out.push({ t, cls: String(a.className || ''), level: (a.className.match(/level(\d+)/) || [])[1] });
    }
    // fallback: tree spans
    if (!out.length) {
      for (const el of document.querySelectorAll('[class*="tree"] a, .level0, .level1, li.next-tree-node')) {
        const t = String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (t) out.push({ t, cls: String(el.className || '') });
      }
    }
    return out;
  });
}

async function clickFolderByName(page, name) {
  // 1) 左侧树：ztree a.levelN 或 next-tree 标签
  const link = page
    .locator(
      'a.level0, a.level1, a.level2, a.level3, .ztree a, .next-tree-node-label, span[class*=treeItem]'
    )
    .filter({
      hasText: new RegExp(`^\\s*${escapeRe(name)}\\s*$`)
    });
  if (await link.count()) {
    await link.first().click({ timeout: 5000 });
    await page.waitForTimeout(900);
    return;
  }
  // 2) 主区文件夹卡片名（新建后常先出现在这里，树可能稍后才刷新）
  const cardName = page.locator('.mid-lis-name, .not-dragging.name, .pic-noticeText .name').filter({
    hasText: new RegExp(`^\\s*${escapeRe(name)}\\s*$`)
  });
  if (await cardName.count()) {
    await cardName.first().dblclick({ timeout: 5000 }).catch(async () => {
      await cardName.first().click({ timeout: 5000 });
    });
    await page.waitForTimeout(900);
    return;
  }
  // 3) 任意精确短文本
  const any = page.getByText(name, { exact: true });
  if (await any.count()) {
    await any.first().dblclick({ timeout: 5000 }).catch(async () => {
      await any.first().click({ timeout: 5000 });
    });
    await page.waitForTimeout(900);
    return;
  }
  throw new Error('folder-not-found:' + name);
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function breadcrumb(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('.next-breadcrumb-text, [class*="breadcrumb"] a, [class*="breadcrumb"] span')];
    return els
      .map((e) => String(e.innerText || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 12);
  });
}

async function folderExistsHere(page, name) {
  // 树节点（ztree 或 next-tree）或主区文件夹卡片名
  return page.evaluate((n) => {
    const exact = (el) =>
      String(el.innerText || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim() === n;
    const sels = [
      '.ztree a',
      'a.level0',
      'a.level1',
      'a.level2',
      'a.level3',
      '.next-tree-node-label',
      'span[class*=treeItem]',
      '.next-tree-node-inner',
      '.mid-lis-name',
      '.not-dragging.name',
      '.pic-noticeText'
    ];
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        if (exact(el)) return true;
      }
    }
    // 兜底：整页短文案精确匹配（防选择器漂移）
    return [...document.querySelectorAll('a, span, div, li')]
      .some((el) => el.children.length <= 2 && exact(el));
  }, name);
}

async function createFolderHere(page, name) {
  // 硬禁：永不点「强制删除文件及文件夹」
  const btn = page.getByText('新建文件夹', { exact: true });
  if (!(await btn.count())) throw new Error('no-new-folder-button');
  await btn.first().click();
  await page.waitForTimeout(800);

  // 实核：placeholder=「请输入分组名称，长度不超过20个字」
  const input = page.locator('input[placeholder*="分组名称"], input[placeholder*="不超过20"]');
  if (!(await input.count())) throw new Error('new-folder-input-missing');
  await input.first().click();
  await input.first().fill('');
  await input.first().fill(name);
  await page.waitForTimeout(200);

  const ok = page.locator('button.btn-primary.bottom-right-btn, button.bottom-right-btn.btn-primary').filter({
    hasText: /^确定$/
  });
  if (await ok.count()) {
    await ok.first().click();
  } else {
    await page.locator('.next-overlay-wrapper button, [role="dialog"] button').filter({ hasText: /^确定$/ }).last().click();
  }
  await page.waitForTimeout(1500);
}

async function ensurePath(page, segments, dryRun, log) {
  // 每次从「全部图片」走进目标父目录，再确保当前段
  await clickFolderByName(page, '全部图片').catch(async () => {
    const all = page.getByText('全部图片', { exact: true });
    if (await all.count()) await all.first().click();
  });
  await page.waitForTimeout(700);

  for (let i = 0; i < segments.length; i++) {
    const name = segments[i];
    const full = segments.slice(0, i + 1).join('/');
    const exists = await folderExistsHere(page, name);
    log.push({
      path: full,
      exists,
      action: exists ? 'skip' : dryRun ? 'would_create' : 'create'
    });
    console.log('[folder]', full, exists ? 'EXISTS' : dryRun ? 'WOULD_CREATE' : 'CREATE');

    if (!exists) {
      if (dryRun) return;
      await createFolderHere(page, name);
      await page.waitForTimeout(1000);
      if (!(await folderExistsHere(page, name))) {
        throw new Error('create-folder-failed:' + full);
      }
    }

    await clickFolderByName(page, name);
    await page.waitForTimeout(600);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const spec = PRODUCT_FOLDERS[opts.product];
  if (!spec) throw new Error('unknown product folder map: ' + opts.product);

  const { page } = await qn.attach({ allowLaunch: false });
  console.log('[attach]', page.url(), 'dryRun=', opts.dryRun);

  await page.goto(SUCAI, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
  await dismissGuides(page);
  await qn.shot(page, 'sucai-before-folders', opts.product);

  const treeBefore = await listSidebarFolders(page);
  const log = [];
  for (const segs of spec.paths) {
    await ensurePath(page, segs, opts.dryRun, log);
  }

  await dismissGuides(page);
  await qn.shot(page, 'sucai-after-folders', opts.product);
  const treeAfter = await listSidebarFolders(page);
  const crumbs = await breadcrumb(page);

  const report = {
    at: new Date().toISOString(),
    product: opts.product,
    dryRun: opts.dryRun,
    mirrorRoot: spec.root,
    log,
    crumbs,
    treeBefore: treeBefore.slice(0, 40),
    treeAfter: treeAfter.slice(0, 40)
  };
  const out = path.join(qn.productRunsDir(opts.product), 'sucai-folders-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2), 'utf8');
  console.log('[report]', out);

  qn.writeCheckpoint(
    {
      stage: opts.dryRun ? 'sucai_folders_dry' : 'sucai_folders_ensured',
      notes: [`素材夹镜像 ${spec.root} dryRun=${opts.dryRun}`]
    },
    opts.product
  );
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
