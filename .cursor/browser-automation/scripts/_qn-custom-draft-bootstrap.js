/**
 * 约画主品（custom）仓库草稿引导：
 * 1) 类目须走「头像定制」赛道（默认 --skip-category；站长先选手动进表，或日后加 portrait 类目脚本）
 * 2) 标题定稿 / 放入仓库 / 关电子凭证 / 快递物流（禁止套兑换码「虚拟模板」）
 * 3) SKU 价档未钉 → 默认 --skip-sku（勿照搬 Pro 三个月/一年/三年）
 * 4) 建议 --skip-mains：先 upload-safe，再用 commit-m1 / m34 / fill-detail
 * 5) 存草稿；禁止提交上架
 *
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-custom-draft-bootstrap.js --skip-category --skip-sku --skip-mains
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const PRODUCT = 'custom';
/** 商品规则 §2.2 标题定稿 */
const TITLE = '宝宝儿童画像定制 手绘真人照片转手绘 满月百天周岁礼物含框 童画师吴晓';
const CAT_FOLDER = '09约画';

function parseArgs(argv) {
  const opts = { skipCategory: true, skipMains: false, skipSku: true };
  for (const a of argv) {
    if (a === '--with-category') opts.skipCategory = false;
    else if (a === '--skip-category') opts.skipCategory = true;
    else if (a === '--skip-mains') opts.skipMains = true;
    else if (a === '--with-mains') opts.skipMains = false;
    else if (a === '--skip-sku') opts.skipSku = true;
    else if (a === '--with-sku') opts.skipSku = false;
  }
  return opts;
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

  await setCheck(page, /^放入仓库$/, true);

  // 销售信息 → 发货时间（约画成品：尽量 15 天内 / 页上实核后再钉；先尝试常见项）
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('a,button,div,span,li')].find(
      (el) => (el.textContent || '').trim() === '销售信息'
    );
    if (t) t.click();
  });
  await page.waitForTimeout(800);
  const shipPick = await page.evaluate(() => {
    const labs = [...document.querySelectorAll('label')].map((l) => (l.textContent || '').trim());
    const prefer = labs.find((t) => /15天|7天|48小时|24小时/.test(t));
    if (!prefer) return { ok: false, labs: labs.filter((t) => t && t.length < 40).slice(0, 30) };
    const lab = [...document.querySelectorAll('label')].find((l) => (l.textContent || '').trim() === prefer);
    const inp = lab && lab.querySelector('input[type="checkbox"],input[type="radio"]');
    if (inp && !inp.checked) {
      inp.click();
      if (!inp.checked) lab.click();
    }
    return { ok: true, picked: prefer, checked: !!(inp && inp.checked) };
  });
  console.log('[ship-time]', shipPick);

  // 物流：关凭证、开快递物流（禁止虚拟模板）
  await page.evaluate(() => {
    const t = [...document.querySelectorAll('a,button,div,span,li')].find(
      (el) => (el.textContent || '').trim() === '物流服务'
    );
    if (t) t.click();
  });
  await page.waitForTimeout(1000);
  await setCheck(page, /电子交易凭证/, false);
  await setCheck(page, /使用物流配送|快递/, true);
  await page.waitForTimeout(800);

  // 运费模板：优先非「虚拟」的真实快递模板；找不到则留给站长手选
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
    const texts = nodes.map((n) => (n.textContent || '').trim()).filter((t) => t && t.length < 40).slice(0, 40);
    const hit = nodes.find((n) => {
      const t = (n.textContent || '').trim();
      return t && !/虚拟/.test(t) && /包邮|快递|运费|模板/.test(t);
    });
    if (!hit) return { ok: false, sample: texts };
    hit.click();
    return { ok: true, t: (hit.textContent || '').trim() };
  });
  console.log('[freight]', freight);
  if (!freight.ok) {
    console.warn('[freight] 未自动选到非虚拟运费模板，请站长在草稿页手选快递模板后再继续装图');
  }

  await page.evaluate(() => {
    const lab = [...document.querySelectorAll('label')].find((x) => /^放入仓库$/.test((x.textContent || '').trim()));
    if (lab) {
      const inp = lab.querySelector('input');
      if (inp && !inp.checked) lab.click();
    }
  });
  console.log('[basics] warehouse + express logistics (no voucher); folder hint', CAT_FOLDER);
}

async function commitMainsCustomM1(page) {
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
      await inp.fill('custom-m1-');
      await inp.press('Enter');
      console.log('[mains search]', ph);
      break;
    }
  }
  await page.waitForTimeout(1000);

  const picked = await frame.evaluate(() => {
    const want = ['custom-m1-0', 'custom-m1-1', 'custom-m1-2', 'custom-m1-3', 'custom-m1-4'];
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
    throw new Error(
      'custom-category-not-automated：约画禁止套电脑软件类目脚本。请在千牛手动选「头像定制/手绘真人漫画/画类定制」进表后，用 --skip-category 再跑本脚本。'
    );
  }

  if (!opts.skipSku) {
    throw new Error(
      'custom-sku-not-agreed：约画价档尚未在 fields 钉死。请先 --skip-sku；定稿后再写规格自动化。'
    );
  }

  const { page } = await qn.attach({ preferPublish: true, allowLaunch: false });
  if (!/publish\.htm/i.test(page.url())) {
    throw new Error('expected publish.htm（请先选手动建头像定制草稿）, got ' + page.url());
  }
  // 防误：若仍停在电脑软件叙事页，警告但不硬拦（站长可能已改叶子）
  const bodyHint = await page.evaluate(() => (document.body && document.body.innerText) || '');
  if (/电脑软件|软件种类|序列号\/CDK/.test(bodyHint) && !/头像定制|手绘真人|画类定制/.test(bodyHint)) {
    console.warn('[warn] 当前草稿仍像电脑软件类目；约画主品应改头像定制叶子后再填字段');
  }
  console.log('[publish]', page.url());
  await qn.shot(page, 'draft-start', PRODUCT);

  await fillBasics(page);
  await qn.saveDraft(page);

  if (!opts.skipMains) {
    await commitMainsCustomM1(page);
    await qn.saveDraft(page);
  }

  await qn.shot(page, 'draft-done', PRODUCT);
  const url = page.url();
  const dbDraftId = (url.match(/dbDraftId=(\d+)/i) || [])[1] || null;
  const draftUrl = dbDraftId
    ? 'https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + dbDraftId
    : url;
  qn.writeCheckpoint(
    {
      stage: 'custom_draft_bootstrapped',
      url: draftUrl,
      dbDraftId,
      notes: [
        '约画主品：标题/仓库/关凭证/快递物流；SKU 后钉；主图建议 commit-m1/m34；详情视觉序；禁止套虚拟模板与电脑软件',
      ],
    },
    PRODUCT
  );

  try {
    const cfgPath = path.join(qn.fieldsRoot, 'custom.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.qnDraft = {
      ...(cfg.qnDraft || {}),
      itemId: null,
      dbDraftId,
      url: draftUrl,
      lastStage: 'custom_draft_bootstrapped',
      notes:
        '2026-12-30 bootstrap：标题定稿/仓库/关凭证/快递；SKU 未钉；主图与详情后装；类目须头像定制（勿电脑软件）',
    };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    console.log('[fields] custom.json qnDraft updated', dbDraftId);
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
