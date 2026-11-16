/**
 * 1) 总览说明手动 Enter 硬换行：写入 nl.phone 且重渲染后仍分行
 * 2) 预览详情：图片说明 cap-edit 高度自适应，不再被固定 height 裁进图下
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?p=se&_nlcap=${Date.now()}`;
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
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);

  const phoneBtn = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn.count()) await phoneBtn.click();
  await page.waitForTimeout(150);

  /* —— 1) 硬换行 —— */
  const nl = await page.evaluate(() => {
    const slot =
      document.querySelector('.ov-slot[data-key="3"]') ||
      document.querySelector('.ov-slot[data-key="1"]') ||
      document.querySelector('.ov-slot');
    const el = slot && slot.querySelector('[data-ov-field="body"]');
    if (!el) return { ok: false, reason: 'no-body' };
    el.focus();
    /* 行中插入硬换行：前半+后半 */
    el.innerHTML = '<div class="ov-lh-line">前半句说明文字后半句继续</div>';
    el.classList.add('ov-lh-stack');
    const line = el.querySelector('.ov-lh-line');
    const textNode = line.firstChild;
    const sel = window.getSelection();
    const r = document.createRange();
    r.setStart(textNode, 6); /* 「前半句说明」后 */
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
    const okBreak = insertOvLhBreak(el);
    refreshOvFieldLhAfterBreak(el);
    const text = readCopyFieldText(el);
    const key = slot.getAttribute('data-key');
    if (!productBag(currentId).overviewCopy[key]) productBag(currentId).overviewCopy[key] = {};
    writeOvFieldText(productBag(currentId).overviewCopy[key], 'body', 'phone', text);
    const over = productBag(currentId).overviewCopy[key];
    const display = getOvDisplayText(over.body, over, 'body', 'phone');
    return {
      ok: true,
      okBreak,
      text,
      lineCount: el.querySelectorAll('.ov-lh-line').length,
      nlPhone: over.nl && over.nl.body && over.nl.body.phone,
      display,
      bodyPlain: over.body
    };
  });
  assert(nl.ok, 'prep body', nl);
  assert(nl.okBreak, 'insertOvLhBreak', nl);
  assert(nl.lineCount >= 2, 'DOM 至少两行', nl);
  assert(/\n/.test(nl.text || ''), '读出含换行', nl);
  assert(/\n/.test(nl.nlPhone || ''), 'nl.phone 含换行', nl);
  assert(/\n/.test(nl.display || ''), 'display 含换行', nl);
  assert(!/\n/.test(nl.bodyPlain || ''), '共用 body 为无换行纯字', nl);
  assert(/前半/.test(nl.display) && /后半/.test(nl.display), '前后半都在', nl);

  /* 重渲染后仍分行 */
  await page.evaluate(() => {
    if (typeof render === 'function') render(currentId);
  });
  await page.waitForTimeout(200);
  const afterRender = await page.evaluate(() => {
    const slot =
      document.querySelector('.ov-slot[data-key="3"]') ||
      document.querySelector('.ov-slot[data-key="1"]') ||
      document.querySelector('.ov-slot');
    const el = slot && slot.querySelector('[data-ov-field="body"]');
    return {
      text: el && readCopyFieldText(el),
      lines: el ? el.querySelectorAll('.ov-lh-line').length : 0,
      html: el ? el.innerHTML.slice(0, 200) : ''
    };
  });
  assert(afterRender.lines >= 2 || /\n/.test(afterRender.text || '') || /<br/i.test(afterRender.html || ''), '重渲染后仍分行', afterRender);

  /* —— 2) 预览裁字 —— */
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await page.evaluate((src) => {
    const bag = productBag('se');
    const rid = 'mix';
    if (!bag.regions) bag.regions = {};
    if (!bag.regions[rid]) bag.regions[rid] = { items: [] };
    const long =
      '用同一个颜料盒，如果连「自动调色」都调不出目标色，那么手动不管怎么调，也不可能调出这个目标色。<br><br>比如下面两个目标色，如果仅仅采用传统三原色来调配，就会出现色域不够的情况，文字必须全部露出来不能被图盖住。再加一句垫高。';
    bag.regions[rid].items = [
      {
        id: 'qa_cap_' + Date.now(),
        src,
        caption: long,
        captionH: 44,
        viewH: 120,
        zoom: 1,
        x: 50,
        y: 50
      }
    ];
    if (typeof render === 'function') render('se');
  }, tinyPng);
  await page.waitForTimeout(250);

  /* 编辑态应仍是固定高裁切（对照） */
  const editCap = await page.evaluate(() => {
    const capEl = document.querySelector('[data-region-block="mix"] .cap-edit');
    if (!capEl) return null;
    return {
      client: capEl.clientHeight,
      scroll: capEl.scrollHeight,
      overflow: getComputedStyle(capEl).overflow
    };
  });
  assert(editCap && editCap.scroll > editCap.client + 8, '编辑态短框会裁（对照）', editCap);

  const previewBtn = page.locator('#btnPreviewDetail, button:has-text("预览详情")').first();
  if (await previewBtn.count()) {
    await previewBtn.click();
    await page.waitForTimeout(350);
  } else {
    await page.evaluate(() => {
      document.body.classList.add('preview-detail');
      window.previewDetail = true;
    });
  }

  const cap = await page.evaluate(() => {
    const capEl = document.querySelector('[data-region-block="mix"] .cap-edit');
    if (!capEl) return null;
    const cs = getComputedStyle(capEl);
    const slot = document.querySelector('[data-region-block="mix"] .pic-slot');
    const cr = capEl.getBoundingClientRect();
    const sr = slot && slot.getBoundingClientRect();
    return {
      height: cs.height,
      overflow: cs.overflow,
      client: capEl.clientHeight,
      scroll: capEl.scrollHeight,
      preview: document.body.classList.contains('preview-detail'),
      overlap: !!(sr && cr.bottom > sr.top + 2),
      textLen: (capEl.innerText || '').length
    };
  });
  assert(cap && cap.preview, '已进预览', cap);
  assert(cap.overflow === 'visible', '预览 overflow visible', cap);
  assert(cap.client >= 80 && cap.scroll <= cap.client + 2, '预览全文撑开无裁切', cap);
  assert(!cap.overlap, '说明底边不得压进图顶', cap);

  await page.screenshot({
    path: path.join(runsDir, 'tb-preview-cap-no-clip.png'),
    fullPage: false
  });

  console.log('PASS', { nl: { lines: nl.lineCount, display: nl.display }, cap });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
