/**
 * 草稿箱找 pro，写回 pro.json 的 dbDraftId，并打开草稿页。
 *   node scripts/_qn-pro-find-draft.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const FIELDS = path.join(__dirname, '..', 'tb-publish-fields', 'pro.json');

async function main() {
  const { page, context } = await qn.attach({ preferPublish: false, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));

  await page.goto('https://qn.taobao.com/home.htm/SellManage/draft?current=1&pageSize=20', {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  for (let i = 0; i < 40; i++) {
    const ok = await page.evaluate(() => /ID:\d{6,}/.test((document.body && document.body.innerText) || ''));
    if (ok) break;
    await page.waitForTimeout(400);
  }
  console.log('[url]', page.url());

  const hit = await page.evaluate(() => {
    const body = document.body.innerText || '';
    const ids = [...body.matchAll(/ID:(\d+)/g)].map((m) => m[1]);
    const items = ids.map((id) => {
      const i = body.indexOf('ID:' + id);
      const slice = body.slice(Math.max(0, i - 160), i + 30).replace(/\s+/g, ' ');
      return { id, slice };
    });
    return {
      tab: (body.match(/草稿\(\d+\)/) || [])[0] || null,
      items,
      hasPro: /高级会员|课件和工具合辑/.test(body)
    };
  });
  console.log(JSON.stringify(hit, null, 2));
  fs.writeFileSync(path.join(qn.productRunsDir('pro'), 'draft-search.json'), JSON.stringify(hit, null, 2), 'utf8');
  await qn.shot(page, 'draft-search-pro', 'pro');

  // 硬：勿用「童画师吴晓」——页头店名也会命中，会误开 vp 草稿
  const pro = hit.items.find((x) => /高级会员|课件和工具合辑/.test(x.slice));
  if (!pro) {
    console.error('[FAIL] pro draft not found');
    process.exit(2);
  }
  console.log('[pro-draft]', pro.id);

  const bag = JSON.parse(fs.readFileSync(FIELDS, 'utf8'));
  bag.qnDraft = bag.qnDraft || {};
  bag.qnDraft.dbDraftId = pro.id;
  bag.qnDraft.url = 'https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + pro.id;
  bag.qnDraft.lastStage = 'pro_draft_bootstrapped';
  bag.qnDraft.notes =
    '2026-12-29 bootstrap：标题/仓库/物流虚拟模板/24h/属性；SKU 自定义三个月198/一年398/三年698×1000；dbDraftId 自草稿箱回填；主图与详情后装；勿上架';
  fs.writeFileSync(FIELDS, JSON.stringify(bag, null, 2), 'utf8');
  console.log('[fields] wrote', pro.id);

  const href = bag.qnDraft.url;
  const p = await context.newPage();
  p.on('dialog', (d) => d.accept().catch(() => {}));
  await p.goto(href, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.waitForTimeout(3000);
  console.log('[opened]', p.url());
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
