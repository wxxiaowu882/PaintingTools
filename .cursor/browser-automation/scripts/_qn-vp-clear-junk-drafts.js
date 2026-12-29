/**
 * 草稿箱腾位：按 ID 勾选可删旧草稿 → 批量删除。
 *   $env:TB_QN_CDP='http://127.0.0.1:9222'
 *   node scripts/_qn-vp-clear-junk-drafts.js --apply
 */
'use strict';

const qn = require('./_qn-cdp');

/** 可删：无名草稿 / 重复静物 / 已提交兑换码残留 / 旧教程囤货草稿 */
const DELETE_IDS = [
  '1832948352',
  '1839028330',
  '1832134294',
  '1833034093',
  '1839242220',
  '1838221544',
  '1838462774',
  '1839052458',
  '1839344447',
  '1839542793',
  '1839960207',
  '44975660',
  '1802009972',
  '904976476',
  '1757575122',
  '1763618939',
  '1764345535',
  '1765909139'
];

async function openDraftList(page) {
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
}

async function tickByIds(page, ids) {
  return page.evaluate((idList) => {
    const out = { ok: [], miss: [] };
    for (const id of idList) {
      const needle = 'ID:' + id;
      const walk = [...document.querySelectorAll('*')].find((el) => {
        if (el.children && el.children.length > 4) return false;
        const t = (el.textContent || '').trim();
        return t === needle || t === id || t.includes(needle);
      });
      if (!walk) {
        out.miss.push(id);
        continue;
      }
      let row = walk;
      for (let i = 0; i < 12 && row; i++) {
        const cb = row.querySelector && row.querySelector('input[type=checkbox]');
        if (cb) {
          if (!cb.checked) cb.click();
          out.ok.push(id);
          break;
        }
        row = row.parentElement;
      }
      if (!out.ok.includes(id) && !out.miss.includes(id)) out.miss.push(id);
    }
    return out;
  }, ids);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const { page } = await qn.attach({ preferPublish: false, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));

  await openDraftList(page);

  const listed = await page.evaluate((ids) => {
    const body = document.body.innerText || '';
    return ids.filter((id) => body.includes('ID:' + id) || body.includes(id));
  }, DELETE_IDS);
  console.log('[listed-deletable]', listed.length, listed);
  if (!listed.length) {
    console.log('[skip] none visible');
    process.exit(0);
  }
  if (!apply) {
    console.log('[dry-run] pass --apply');
    process.exit(0);
  }

  const tick = await tickByIds(page, listed);
  console.log('[tick]', tick);
  await page.waitForTimeout(500);
  await qn.shot(page, 'draft-junk-ticked', 'vp');

  if (!tick.ok.length) {
    console.error('[FAIL] no checkbox ticked');
    process.exit(3);
  }

  const delBtn = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button, a, span')].find((el) => {
      const t = (el.textContent || '').trim();
      return t === '批量删除';
    });
    if (!b) return null;
    b.click();
    return '批量删除';
  });
  console.log('[del-btn]', delBtn);
  await page.waitForTimeout(1000);

  // 确认弹层
  for (let i = 0; i < 3; i++) {
    const ok = await page.evaluate(() => {
      const dlg = [...document.querySelectorAll('.next-dialog, [role="dialog"], .next-overlay-wrapper')].find((el) =>
        /删除|确认|不可恢复|确定/.test(el.innerText || '')
      );
      const scope = dlg || document;
      const btn = [...scope.querySelectorAll('button')].find((el) => {
        const t = (el.textContent || '').trim();
        return t === '确定' || t === '确认' || t === '删除';
      });
      if (btn) {
        btn.click();
        return (btn.textContent || '').trim();
      }
      return null;
    });
    console.log('[confirm]', ok);
    if (ok) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(3000);
  await openDraftList(page);
  const left = await page.evaluate(() => {
    const m = (document.body.innerText || '').match(/草稿\((\d+)\)/);
    const ids = [...(document.body.innerText || '').matchAll(/ID:(\d+)/g)].map((x) => x[1]);
    return { tab: m && m[0], ids };
  });
  console.log('[after]', left);
  await qn.shot(page, 'draft-junk-after', 'vp');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
