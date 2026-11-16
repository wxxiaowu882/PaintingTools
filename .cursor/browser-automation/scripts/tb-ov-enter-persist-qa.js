/**
 * 真键盘 Enter → 保存草稿 → 刷新 → 说明硬换行必须还在。
 * 并断言说明节点不是 display:flex（CE+flex 会吞回车）。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?p=se&_ent=${Date.now()}`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 420, height: 900 } });
  const page = await context.newPage();
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);

  const phoneBtn = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn.count()) await phoneBtn.click();
  await page.waitForTimeout(150);

  /* 退出预览 */
  await page.evaluate(() => {
    document.body.classList.remove('preview-detail');
    window.previewDetail = false;
  });

  const body = page.locator('.ov-slot[data-key="0"] [data-ov-field="body"]').first();
  assert(await body.count(), '总览0说明');

  await page.evaluate(() => {
    const el = document.querySelector('.ov-slot[data-key="0"] [data-ov-field="body"]');
    const wrap = el && el.closest('.ov-field-wrap');
    const copy = el && el.closest('.copy');
    if (copy) selectOvCopy(copy, wrap);
    el.focus();
    el.innerHTML = '';
    el.classList.add('ov-lh-stack');
    el.innerHTML = '<div class="ov-lh-line">快速自动调色 秒出配方</div>';
    const line = el.querySelector('.ov-lh-line');
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(line);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  });

  /* 真键盘 Enter */
  await body.press('Enter');
  await page.waitForTimeout(80);
  await page.keyboard.type('快速学会调色', { delay: 15 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(50);
  await page.keyboard.type('用自己颜料盒中的颜料来调配', { delay: 15 });
  await page.waitForTimeout(100);

  const mid = await page.evaluate(() => {
    const el = document.querySelector('.ov-slot[data-key="0"] [data-ov-field="body"]');
    const cs = getComputedStyle(el);
    return {
      display: cs.display,
      text: readCopyFieldText(el),
      lines: el.querySelectorAll('.ov-lh-line').length,
      html: el.innerHTML.slice(0, 400),
      height: Math.round(el.getBoundingClientRect().height),
      nl: (() => {
        const over = productBag('se').overviewCopy['0'] || {};
        return over.nl && over.nl.body ? over.nl.body.phone : null;
      })()
    };
  });

  assert(mid.display === 'block', '说明须为 block 非 flex', mid);
  assert(mid.lines >= 3, 'DOM 至少 3 行', mid);
  assert((mid.text.match(/\n/g) || []).length >= 2, '读出至少两个换行', mid);
  assert(/\n/.test(mid.nl || ''), '内存 nl.phone 已有换行', mid);
  assert(mid.height >= 36, '多行后高度应明显大于单行', mid);

  await page.screenshot({ path: path.join(runsDir, 'tb-ov-enter-before-save.png') });

  /* 失焦 + 保存草稿 */
  await page.locator('#btnSaveDraft').click();
  await page.waitForTimeout(200);

  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('tb-product-detail-slots');
    const store = JSON.parse(raw);
    const over = store.se.overviewCopy['0'];
    return {
      body: over.body,
      phone: over.nl && over.nl.body && over.nl.body.phone,
      bodyHasNl: /\n/.test(over.body || ''),
      hasNl: !!(over.nl && over.nl.body && /\n/.test(over.nl.body.phone || ''))
    };
  });
  assert(saved.hasNl, 'localStorage 中 phone 含换行', saved);
  assert(saved.bodyHasNl, 'localStorage 中 body 正文也须含换行（刷新兜底）', saved);

  /* 硬刷新 */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  const phoneBtn2 = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn2.count()) await phoneBtn2.click();
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    document.body.classList.remove('preview-detail');
    window.previewDetail = false;
  });

  const after = await page.evaluate(() => {
    const el = document.querySelector('.ov-slot[data-key="0"] [data-ov-field="body"]');
    if (!el) return null;
    return {
      text: readCopyFieldText(el),
      lines: el.querySelectorAll('.ov-lh-line').length,
      display: getComputedStyle(el).display,
      height: Math.round(el.getBoundingClientRect().height),
      html: el.innerHTML.slice(0, 400)
    };
  });

  await page.screenshot({ path: path.join(runsDir, 'tb-ov-enter-after-reload.png') });

  assert(after, '刷新后找到说明');
  assert(after.display === 'block', '刷新后仍是 block', after);
  assert(after.lines >= 3 || (after.text.match(/\n/g) || []).length >= 2, '刷新后仍多行', after);
  assert(/快速学会调色/.test(after.text) && /颜料盒/.test(after.text), '三段内容都在', after);
  assert(after.height >= 36, '刷新后高度仍是多行', after);

  console.log('PASS', { mid, saved, after });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
