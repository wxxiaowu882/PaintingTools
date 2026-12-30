'use strict';
const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const ID = process.env.TB_QN_DRAFT_ID || '1838581394';
const FIELDS = path.join(__dirname, '..', 'tb-publish-fields', 'pro.json');

async function main() {
  const bag = JSON.parse(fs.readFileSync(FIELDS, 'utf8'));
  bag.qnDraft = bag.qnDraft || {};
  bag.qnDraft.dbDraftId = ID;
  bag.qnDraft.url = 'https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + ID;
  bag.qnDraft.lastStage = 'pro_draft_bootstrapped';
  bag.qnDraft.notes =
    '2026-12-29 bootstrap：标题/仓库/物流虚拟模板/24h/属性；SKU 自定义三个月198/一年398/三年698×1000；dbDraftId=' +
    ID +
    '；主图与详情后装；勿上架';
  fs.writeFileSync(FIELDS, JSON.stringify(bag, null, 2) + '\n', 'utf8');
  console.log('[fields]', ID);

  const dir = __dirname;
  for (const f of fs.readdirSync(dir).filter((n) => n.startsWith('_qn-pro-') && n.endsWith('.js'))) {
    const fp = path.join(dir, f);
    let c = fs.readFileSync(fp, 'utf8');
    const next = c.replace(
      /process\.env\.TB_QN_DRAFT_ID \|\| '[0-9]*'/,
      "process.env.TB_QN_DRAFT_ID || '" + ID + "'"
    );
    if (next !== c) {
      fs.writeFileSync(fp, next, 'utf8');
      console.log('[patched]', f);
    }
  }

  const { context } = await qn.attach({ allowLaunch: false });
  const p = await context.newPage();
  p.on('dialog', (d) => d.accept().catch(() => {}));
  await p.goto(bag.qnDraft.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.waitForTimeout(2500);
  console.log('[opened]', p.url());
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
