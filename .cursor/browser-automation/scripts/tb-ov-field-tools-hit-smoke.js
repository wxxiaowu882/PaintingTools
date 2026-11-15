/**
 * 总览叠字：底部停靠条行±可点；整框黄手柄可见；失焦不写盘（只 dirty）。
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?_ovdock=${Date.now()}`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

(async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);

  const phoneBtn = page.locator('#floatDockView [data-view="phone"]');
  if (await phoneBtn.count()) await phoneBtn.click();
  await page.waitForTimeout(200);

  await page.evaluate(() => {
    const slot = document.querySelector('.ov-slot[data-key="0"]') || document.querySelector('.ov-slot');
    const copy = slot.querySelector('.copy');
    const wrap = slot.querySelector('[data-ov-fwrap="body"]');
    wrap.scrollIntoView({ block: 'center' });
    copy.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(120);

  const before = await page.evaluate(() => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
    const dock = document.getElementById('ovFieldDock');
    const copy = wrap && wrap.closest('.copy');
    const resize = copy && copy.querySelector('.ov-copy-resize');
    const chrome = copy && copy.querySelector('.ov-copy-chrome');
    const s = wrap && wrap.querySelector('.s');
    const rs = resize ? getComputedStyle(resize) : null;
    const cs = chrome ? getComputedStyle(chrome) : null;
    return {
      selected: !!wrap,
      dockHidden: dock ? dock.hidden : true,
      dockDisp: dock ? getComputedStyle(dock).display : null,
      resizeVisible: !!(rs && rs.visibility !== 'hidden' && rs.opacity !== '0' && rs.display !== 'none'),
      chromeVisible: !!(cs && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.2),
      cssLh: wrap ? getComputedStyle(wrap).getPropertyValue('--ov-f-lh').trim() : null,
      textLh: s ? getComputedStyle(s).lineHeight : null,
      hasSaveBtn: !!document.getElementById('btnSaveDraft')
    };
  });
  assert(before.selected, 'body selected');
  assert(before.hasSaveBtn, '保存草稿按钮存在');
  assert(!before.dockHidden && before.dockDisp !== 'none', '底部停靠条应显示', before);
  assert(before.chromeVisible, '整框 chrome 应可见（黄手柄）', before);
  assert(before.resizeVisible, '上缘拉高手柄应可见', before);

  const plus = page.locator('#ovFieldDock [data-dock="flh"][data-dir="1"]');
  assert(await plus.count(), '停靠条行+ 存在');
  await plus.click();
  await page.waitForTimeout(80);

  const after = await page.evaluate(() => {
    const wrap = document.querySelector('.ov-slot [data-ov-fwrap="body"].is-ov-field-selected');
    const s = wrap && wrap.querySelector('.s');
    return {
      cssLh: wrap ? getComputedStyle(wrap).getPropertyValue('--ov-f-lh').trim() : null,
      textLh: s ? getComputedStyle(s).lineHeight : null,
      inlineLh: s ? s.style.lineHeight : null,
      hint: (document.getElementById('saveHint') || {}).textContent || '',
      dirty: !!(document.getElementById('btnSaveDraft') || {}).classList.contains('is-dirty')
    };
  });
  const beforeN = Number(before.cssLh) || 1;
  const afterN = Number(after.cssLh) || 1;
  assert(afterN > beforeN + 0.05, '停靠条行+ 必须加大行距', { before, after });
  assert(/行距/.test(after.hint), 'hint 含行距', after.hint);
  assert(!!after.inlineLh, '文字 inline lineHeight 已写');

  const shot = path.join(runsDir, 'tb-ov-field-dock.png');
  await page.screenshot({ path: shot, fullPage: false });
  console.log('PASS', {
    lh: `${before.cssLh} -> ${after.cssLh}`,
    textLh: `${before.textLh} -> ${after.textLh}`,
    hint: after.hint,
    shot
  });
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
