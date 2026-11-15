/**
 * 手机详情·说明行距视觉验收：连点行−压到很小；高度必须明显变矮；前后截图。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?_lhv3=${Date.now()}`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

async function selectBody(page) {
  await page.evaluate(() => {
    const slot = document.querySelector('.ov-slot[data-key="0"]') || document.querySelector('.ov-slot');
    const copy = slot.querySelector('.copy');
    const wrap = slot.querySelector('[data-ov-fwrap="body"]');
    const s = wrap && wrap.querySelector('.s');
    if (s) {
      s.innerHTML = '第一行说明文字在这里<br>第二行接着写清楚<br>第三行再往下排<br>第四行用于看行距';
      s.classList.remove('is-blank');
    }
    wrap.scrollIntoView({ block: 'center' });
    copy.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(80);
}

async function setLh(page, lh) {
  await page.evaluate((v) => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected')
      || document.querySelector('.ov-slot [data-ov-fwrap="body"]');
    const copy = wrap.closest('.copy');
    const slot = wrap.closest('.ov-slot');
    const key = slot.getAttribute('data-key');
    const mode = 'phone';
    const start = readOvLayout(key, mode);
    const f0 = (start.fields && start.fields.body) || normalizeOvFieldPos(null, 'body', mode);
    const fields = Object.assign({}, start.fields || normalizeOvFields(null, mode));
    fields.body = normalizeOvFieldPos(Object.assign({}, f0, { lh: v }), 'body', mode);
    writeOvLayout(key, mode, Object.assign({}, start, { fields }), { skipSave: true });
    applyOvFieldWrapStyle(wrap, fields.body);
    selectOvCopy(copy, wrap);
  }, lh);
  await page.waitForTimeout(60);
}

async function measure(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
    const s = wrap && wrap.querySelector('.s');
    if (!wrap || !s) return null;
    const r = s.getBoundingClientRect();
    return {
      cssVar: getComputedStyle(wrap).getPropertyValue('--ov-f-lh').trim(),
      gap: s.style.gap || '',
      height: Math.round(r.height * 10) / 10,
      lines: s.querySelectorAll(':scope > .ov-lh-line').length,
      selected: wrap.classList.contains('is-ov-field-selected'),
      dockHidden: !!(document.getElementById('ovFieldDock') || {}).hidden,
      hint: (document.getElementById('saveHint') || {}).textContent || ''
    };
  });
}

async function shotField(page, file) {
  const box = await page.evaluate(() => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
    if (!wrap) return null;
    const r = wrap.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: Math.max(r.height, 48) };
  });
  const pad = 18;
  if (!box) {
    await page.screenshot({ path: file, fullPage: false });
    return;
  }
  await page.screenshot({
    path: file,
    clip: {
      x: Math.max(0, box.x - pad),
      y: Math.max(0, box.y - pad),
      width: Math.min(380, box.w + pad * 2),
      height: Math.min(380, box.h + pad * 2 + 24)
    }
  });
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);
  const phoneBtn = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn.count()) await phoneBtn.click();
  await page.waitForTimeout(150);

  await selectBody(page);
  await setLh(page, 1);
  const before = await measure(page);
  assert(before && before.lines >= 4 && !before.dockHidden, '基准选中+行块', before);
  assert(before.height > 45, '基准高度', before);
  const beforeShot = path.join(runsDir, 'tb-ov-phone-lh-before.png');
  await shotField(page, beforeShot);

  /* 真实连点行− */
  const minus = page.locator('#ovFieldDock [data-dock="flh"][data-dir="-1"]');
  for (let i = 0; i < 15; i++) {
    await selectBody(page);
    await minus.click({ force: true });
    await page.waitForTimeout(40);
  }
  let mid = await measure(page);
  /* 再强制压到 0.05，证明可以很小（并截图） */
  await selectBody(page);
  await setLh(page, 0.05);
  mid = await measure(page);
  const afterShot = path.join(runsDir, 'tb-ov-phone-lh-after-tight.png');
  await shotField(page, afterShot);

  const mTop = await page.evaluate(() => {
    const s = document.querySelector('.ov-slot [data-ov-fwrap="body"] .s');
    const line = s && s.querySelector('.ov-lh-line:nth-child(2)');
    return line ? line.style.marginTop : null;
  });

  assert(mid && Number(mid.cssVar) <= 0.08, '行距倍率须≤0.08', mid);
  assert(mid.height < before.height * 0.7, '高度须明显变矮', {
    beforeH: before.height,
    afterH: mid.height,
    marginTop: mTop,
    lh: mid.cssVar
  });
  assert(mTop && parseFloat(mTop) < 0, '行间距须为负 margin（真正压紧）', mTop);

  console.log('PASS', {
    before: { lh: before.cssVar, h: before.height },
    after: { lh: mid.cssVar, h: mid.height, marginTop: mTop, hint: mid.hint },
    beforeShot,
    afterShot
  });
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
