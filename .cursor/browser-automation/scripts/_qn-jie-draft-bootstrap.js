/**
 * jie（晓阶）仓库草稿引导（安全）：
 * 1) 类目进表（电脑软件 + 无品牌 + 手绘工坊-肖像写生室）
 * 2) 标题 / 放入仓库 / 物流+虚拟模板 / 24h发货（不勾电子凭证）
 * 3) 类目属性（agreed）
 * 4) 销售规格「标准版」+ 价128 / 库存1000
 * 5) 主图：素材中心勾选 jie-m1-0..4 → 确定
 * 6) 保存草稿 —— 禁止提交上架
 * 详情/3:4/热点本轮不做
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-jie-draft-bootstrap.js
 *   node scripts/_qn-jie-draft-bootstrap.js --skip-category
 *   node scripts/_qn-jie-draft-bootstrap.js --skip-mains
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const PRODUCT = 'jie';
const TITLE = '色阶概括工具 素描水彩明暗层次分析 晓阶 网格起形 手绘工坊';
const SERIES = '手绘工坊-晓阶';
const PRICE = '78';
const STOCK = '1000';
const CAT_FOLDER = '03晓阶';

function parseArgs(argv) {
  const opts = { skipCategory: false, skipMains: false, skipSku: false };
  for (const a of argv) {
    if (a === '--skip-category') opts.skipCategory = true;
    else if (a === '--skip-mains') opts.skipMains = true;
    else if (a === '--skip-sku') opts.skipSku = true;
  }
  return opts;
}

async function ensurePublish(skipCategory) {
  if (skipCategory) return;
  console.log('[category] spawning publish-category series=', SERIES);
  const r = spawnSync(
    process.execPath,
    [path.join(__dirname, 'tb-qianniu-publish-category.js'), `--series=${SERIES}`],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, TB_QN_CDP: process.env.TB_QN_CDP || qn.cdpEndpoint() },
      stdio: 'inherit',
    }
  );
  if (r.status) throw new Error('category-failed:' + r.status);
}

async function setCheck(page, re, wantChecked) {
  return page.evaluate(
    ({ reSrc, want }) => {
      const re = new RegExp(reSrc);
      const lab = [...document.querySelectorAll('label')].find((l) => re.test((l.textContent || '').trim()));
      if (!lab) return { ok: false };
      const inp = lab.querySelector('input[type="checkbox"],input[type="radio"]');
      if (!inp) return { ok: false };
      if (!!inp.checked === !!want) return { ok: true, changed: false };
      inp.click();
      if (!!inp.checked !== !!want) lab.click();
      return { ok: true, changed: true, checked: !!inp.checked };
    },
    { reSrc: re.source, want: wantChecked }
  );
}

async function fillBasics(page) {
  const titleInput = page.locator('input[placeholder*="最多允许输入30个汉字"]').first();
  await titleInput.waitFor({ state: 'visible', timeout: 20000 });
  await titleInput.click({ clickCount: 3 });
  await page.keyboard.type(TITLE, { delay: 12 });
  console.log('[title]', TITLE);

  // 仓库
  await setCheck(page, /^放入仓库$/, true);

  // 销售信息 → 24h
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('a,button,div,span,li')].find(
      (el) => (el.textContent || '').trim() === '销售信息'
    );
    if (t) t.click();
  });
  await page.waitForTimeout(800);
  const ship24 = await setCheck(page, /24小时/, true);
  console.log('[ship24]', ship24);
  if (!ship24 || !ship24.ok) {
    throw new Error('ship-24h-checkbox-missing：发货时间未勾上 24小时');
  }
  const ship24Verify = await page.evaluate(() => {
    const lab = [...document.querySelectorAll('label')].find((l) =>
      /24小时/.test((l.textContent || '').trim())
    );
    const inp = lab && lab.querySelector('input[type="checkbox"],input[type="radio"]');
    return { found: !!lab, checked: !!(inp && inp.checked) };
  });
  console.log('[ship24-verify]', ship24Verify);
  if (!ship24Verify.checked) {
    throw new Error('ship-24h-not-checked：点选后仍未勾上 24小时内发货');
  }

  // 物流：关凭证、开物流、选虚拟模板
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('a,button,div,span,li')].find(
      (el) => (el.textContent || '').trim() === '物流服务'
    );
    if (t) t.click();
  });
  await page.waitForTimeout(1000);
  await setCheck(page, /电子交易凭证/, false);
  await setCheck(page, /使用物流配送/, true);
  await page.waitForTimeout(800);

  // 运费模板 → 虚拟模板
  await page.evaluate(() => {
    const label = [...document.querySelectorAll('*')].find((el) => (el.textContent || '').trim() === '运费模板');
    let row = label && label.parentElement;
    for (let i = 0; i < 6 && row; i++) {
      if (/运费模板/.test(row.innerText || '') && row.querySelector('input,[role="combobox"],.next-select')) break;
      row = row.parentElement;
    }
    if (!row) return;
    const trigger =
      row.querySelector('.next-select-trigger, [role="combobox"], .next-select') ||
      row.querySelector('input');
    if (trigger) trigger.click();
  });
  await page.waitForTimeout(1000);
  const freight = await page.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll('[role="option"], .next-menu-item, .next-select-menu-item, .ant-select-item, li'),
    ];
    const hit = nodes.find((n) => /虚拟模板/.test((n.textContent || '').trim()));
    if (!hit) return { ok: false, sample: nodes.map((n) => (n.textContent || '').trim()).filter((t) => t && t.length < 30).slice(0, 20) };
    hit.click();
    return { ok: true, t: (hit.textContent || '').trim() };
  });
  console.log('[freight]', freight);

  // 再点回仓库确认
  await page.evaluate(() => {
    const lab = [...document.querySelectorAll('label')].find((x) => /^放入仓库$/.test((x.textContent || '').trim()));
    if (lab) {
      const inp = lab.querySelector('input');
      if (inp && !inp.checked) lab.click();
    }
  });
  console.log('[basics] warehouse + logistics (no voucher) + 24h');
}

async function fillAttrs(page) {
  const picksFile = path.join(qn.productRunsDir(PRODUCT), 'attrs-picks.json');
  fs.writeFileSync(
    picksFile,
    JSON.stringify(
      {
        productId: PRODUCT,
        picks: {
          产品类型: '云服务',
          软件种类: '应用软件',
          软件形式: '序列号/CDK',
          交付方式: '卡密兑换',
          产品形态: 'SaaS服务',
          源码类型: '不提供源码',
        },
      },
      null,
      2
    ),
    'utf8'
  );
  const r = spawnSync(
    process.execPath,
    [path.join(__dirname, 'tb-qianniu-publish-fill-attrs.js'), `--picks-json=${picksFile}`],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, TB_QN_CDP: process.env.TB_QN_CDP || qn.cdpEndpoint() },
      stdio: 'inherit',
    }
  );
  if (r.status) console.warn('[attrs] exit', r.status);
}

async function fillSkuStandard(page) {
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('li,a,span,div')].find(
      (el) => (el.textContent || '').trim() === '销售信息'
    );
    if (item) item.click();
  });
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    const el = [...document.querySelectorAll('label, span')].find((n) => (n.textContent || '').trim() === '标准版');
    if (!el) return;
    const lab = el.closest('label') || el;
    const inp = lab.querySelector('input[type="checkbox"]');
    if (inp && inp.checked) return;
    lab.click();
  });
  console.log('[spec] 标准版');
  await page.waitForTimeout(1000);

  let table = page.locator('table').filter({ hasText: /标准版|基础版/ }).first();
  if (!(await table.count())) table = page.locator('.sell-sku-body-table, table').first();
  await table.waitFor({ state: 'visible', timeout: 15000 });
  const inputs = table.locator('input');
  const n = await inputs.count();
  const textIdx = [];
  for (let i = 0; i < n; i++) {
    const t = await inputs.nth(i).getAttribute('type');
    if (!t || t === 'text') textIdx.push(i);
  }
  if (textIdx.length < 2) throw new Error('sku-inputs-missing:' + textIdx.length);
  await inputs.nth(textIdx[0]).click({ force: true });
  await page.keyboard.press('Control+A');
  await page.keyboard.type(PRICE, { delay: 35 });
  await page.keyboard.press('Tab');
  await inputs.nth(textIdx[1]).click({ force: true });
  await page.keyboard.press('Control+A');
  await page.keyboard.type(STOCK, { delay: 30 });
  await page.keyboard.press('Tab');
  console.log('[sku]', PRICE, STOCK);
  await qn.shot(page, 'sku-filled', PRODUCT);
}

async function commitMainsPortM1(page) {
  await page.locator('.sell-component-simply-images').first().scrollIntoViewIfNeeded();
  const zone = page
    .locator('.sell-component-simply-images .image-empty, .sell-component-simply-images .sell-component-image-v2')
    .first();
  const box = await zone.boundingBox();
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  let frame = null;
  for (let i = 0; i < 40; i++) {
    frame = page.frames().find((f) => /sucai-selector/i.test(f.url()));
    if (frame) break;
    await page.waitForTimeout(250);
  }
  if (!frame) throw new Error('sucai-frame-missing');

  // 展开本品夹后再点子级 m1（勿点到 geo/port 的同名 m1）
  await frame.evaluate((folder) => {
    const a1 =
      [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
      [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
    if (a1) a1.click();
  }, CAT_FOLDER);
  await page.waitForTimeout(500);
  for (let attempt = 0; attempt < 4; attempt++) {
    const hasChild = await frame.evaluate((folder) => {
      const a1 =
        [...document.querySelectorAll('a.level1')].find((el) => (el.textContent || '').trim() === folder) ||
        [...document.querySelectorAll('a')].find((el) => (el.textContent || '').trim() === folder);
      if (!a1) return false;
      const li = a1.closest('li') || a1.parentElement;
      return !!(li && [...li.querySelectorAll('a')].some((el) => /^m1$/.test((el.textContent || '').trim())));
    }, CAT_FOLDER);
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
    }, CAT_FOLDER);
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
  }, CAT_FOLDER);
  await page.waitForTimeout(600);

  const searchBoxes = frame.locator('input');
  const nInp = await searchBoxes.count();
  for (let i = 0; i < nInp; i++) {
    const inp = searchBoxes.nth(i);
    const ph = (await inp.getAttribute('placeholder')) || '';
    if (/图片名称|搜索图片|搜索/.test(ph)) {
      await inp.click({ force: true }).catch(() => {});
      await inp.fill('jie-m1-');
      await inp.press('Enter');
      console.log('[mains search]', ph);
      break;
    }
  }
  await page.waitForTimeout(1000);

  const picked = await frame.evaluate(() => {
    const want = ['jie-m1-0', 'jie-m1-1', 'jie-m1-2', 'jie-m1-3', 'jie-m1-4'];
    const got = [];
    for (const key of want) {
      const nodes = [...document.querySelectorAll('div, span, li, label')];
      const hit = nodes.find((n) => {
        const t = (n.textContent || '').replace(/\s+/g, ' ');
        return t.includes(key) && t.length < 80;
      });
      if (!hit) continue;
      const card = hit.closest('[class*="item"], [class*="card"], li, div') || hit;
      const box = card.querySelector('input[type="checkbox"]') || card;
      box.click();
      got.push(key);
    }
    return got;
  });
  console.log('[mains picked]', picked);
  await page.waitForTimeout(500);

  const ok = page.locator('button.Footer_selectOk__nEl3N, button').filter({ hasText: /确定/ });
  if (await ok.count()) await ok.first().click({ force: true });
  else {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((el) =>
        /确定\s*\(\s*[1-5]\s*\)/.test(el.textContent || '')
      );
      if (b) b.click();
    });
  }
  await page.waitForTimeout(2000);
  await qn.shot(page, 'mains-committed', PRODUCT);
  if (picked.length < 5) console.warn('[mains] picked < 5, check shot');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  process.env.TB_QN_CDP = process.env.TB_QN_CDP || qn.cdpEndpoint();

  if (!opts.skipCategory) {
    await ensurePublish(false);
  }

  const { page } = await qn.attach({ preferPublish: true, allowLaunch: false });
  if (!/publish\.htm/i.test(page.url())) {
    throw new Error('expected publish.htm, got ' + page.url());
  }
  console.log('[publish]', page.url());
  await qn.shot(page, 'draft-start', PRODUCT);

  await fillBasics(page);
  await qn.saveDraft(page);
  await fillAttrs(page);
  await qn.saveDraft(page);

  if (!opts.skipSku) {
    await fillSkuStandard(page);
    await page.evaluate(() => {
      const lab = [...document.querySelectorAll('label')].find((x) =>
        /^放入仓库$/.test((x.textContent || '').trim())
      );
      if (lab) {
        const inp = lab.querySelector('input');
        if (inp && !inp.checked) lab.click();
      }
    });
    await qn.saveDraft(page);
  }

  if (!opts.skipMains) {
    await commitMainsPortM1(page);
    await qn.saveDraft(page);
  }

  await qn.shot(page, 'draft-done', PRODUCT);
  const url = page.url();
  const dbDraftId = (url.match(/dbDraftId=(\d+)/i) || [])[1] || null;
  // 禁止把 catId / 中间态 id 当商品 ID；itemId 仅提交成功页写入
  const draftUrl = dbDraftId
    ? 'https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + dbDraftId
    : url;
  qn.writeCheckpoint(
    {
      stage: 'jie_draft_bootstrapped',
      url: draftUrl,
      dbDraftId,
      notes: ['jie 仓库草稿引导完成；详情/3:4/热点未做；禁止提交上架'],
    },
    PRODUCT
  );

  try {
    const cfgPath = path.join(qn.fieldsRoot, 'jie.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.qnDraft = {
      ...(cfg.qnDraft || {}),
      itemId: null,
      dbDraftId,
      url: draftUrl,
      lastStage: 'jie_draft_bootstrapped',
      notes: '2026-12-28 bootstrap：标题/仓库/物流虚拟模板/24h/属性/SKU/主图1:1；详情与热点后做；勿上架',
    };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    console.log('[fields] jie.json qnDraft updated', dbDraftId);
  } catch (e) {
    console.warn('[fields] update failed', e.message);
  }

  console.log('[done] draft saved; DO NOT submit');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
