/**
 * 手机详情：无硬换行、仅自动折行的「说明」行距必须可调（总览2颜料配方这类）。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?p=se&_lhsoft=${Date.now()}`;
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
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);
  const phoneBtn = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn.count()) await phoneBtn.click();
  await page.waitForTimeout(200);

  const softBody =
    '对着目标色，按你手头这盒颜料算出怎么调——把「差不多」变成可对照的挤色比例。少靠蒙，多靠依据；水彩、油画/丙烯都适用。';

  const prep = await page.evaluate((text) => {
    /* 优先总览 key=1（颜料配方屏）；没有则用 0 */
    const slot =
      document.querySelector('.ov-slot[data-key="1"]') ||
      document.querySelector('.ov-slot[data-key="0"]') ||
      document.querySelector('.ov-slot');
    const copy = slot.querySelector('.copy');
    const wrap = slot.querySelector('[data-ov-fwrap="body"]');
    const s = wrap && wrap.querySelector('.s');
    if (!s) return { ok: false, reason: 'no-body' };
    s.textContent = text; /* 无 br：纯自动折行 */
    s.classList.remove('is-blank');
    wrap.scrollIntoView({ block: 'center' });
    copy.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    const key = slot.getAttribute('data-key');
    const mode = 'phone';
    const start = readOvLayout(key, mode);
    const f0 = (start.fields && start.fields.body) || normalizeOvFieldPos(null, 'body', mode);
    const fields = Object.assign({}, start.fields || normalizeOvFields(null, mode));
    fields.body = normalizeOvFieldPos(Object.assign({}, f0, { lh: 1.2 }), 'body', mode);
    writeOvLayout(key, mode, Object.assign({}, start, { fields }), { skipSave: true });
    applyOvFieldWrapStyle(wrap, fields.body);
    selectOvCopy(copy, wrap);
    const lineCount = s.querySelectorAll(':scope > .ov-lh-line').length;
    const r = s.getBoundingClientRect();
    return {
      ok: true,
      key,
      lineCount,
      height: Math.round(r.height * 10) / 10,
      lhPx: s.querySelector('.ov-lh-line')
        ? getComputedStyle(s.querySelector('.ov-lh-line')).lineHeight
        : null,
      softWrap: lineCount <= 1
    };
  }, softBody);

  assert(prep.ok, 'prep', prep);
  assert(prep.softWrap, '须为单段自动折行（无硬换行）', prep);
  assert(prep.height > 30, '折行后应有一定高度', prep);

  await page.screenshot({
    path: path.join(runsDir, 'tb-ov-lh-softwrap-before.png'),
    fullPage: false
  });

  /* 连点行− */
  const minus = page.locator('#ovFieldDock [data-dock="flh"][data-dir="-1"]');
  assert(await minus.count(), '行−');
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => {
      const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
      if (wrap) {
        const copy = wrap.closest('.copy');
        selectOvCopy(copy, wrap);
      }
    });
    await minus.click({ force: true });
    await page.waitForTimeout(35);
  }

  const after = await page.evaluate(() => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
    const s = wrap && wrap.querySelector('.s');
    if (!wrap || !s) return null;
    const r = s.getBoundingClientRect();
    const line = s.querySelector('.ov-lh-line');
    return {
      cssVar: getComputedStyle(wrap).getPropertyValue('--ov-f-lh').trim(),
      height: Math.round(r.height * 10) / 10,
      lhPx: line ? getComputedStyle(line).lineHeight : null,
      hint: (document.getElementById('saveHint') || {}).textContent || ''
    };
  });

  await page.screenshot({
    path: path.join(runsDir, 'tb-ov-lh-softwrap-after.png'),
    fullPage: false
  });

  assert(after, 'after');
  assert(Number(after.cssVar) < 1.0, '倍率须下降', after);
  assert(after.height < prep.height * 0.88, '自动折行说明高度须明显变矮', {
    beforeH: prep.height,
    afterH: after.height,
    beforeLh: prep.lhPx,
    afterLh: after.lhPx,
    after
  });

  console.log('PASS', {
    key: prep.key,
    before: { h: prep.height, lhPx: prep.lhPx },
    after: { h: after.height, lh: after.cssVar, lhPx: after.lhPx, hint: after.hint }
  });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
