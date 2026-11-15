const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?_show=${Date.now()}`;
const out = path.join(__dirname, '..', 'runs', 'tb-ov-field-tools-show.png');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);
  const ph = page.locator('#floatDockView [data-view="phone"]');
  if (await ph.count()) await ph.click();
  await page.waitForTimeout(200);
  const meta = await page.evaluate(() => {
    const slot = document.querySelector('.ov-slot[data-key="0"]') || document.querySelector('.ov-slot');
    const copy = slot.querySelector('.copy');
    const wrap = slot.querySelector('[data-ov-fwrap="body"]');
    wrap.scrollIntoView({ block: 'center' });
    copy.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    const plus = wrap.querySelector('[data-ov-flh][data-ov-fdir="1"]');
    plus.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1 }));
    plus.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 1 }));
    plus.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const tools = wrap.querySelector('.ov-field-tools');
    const tr = tools.getBoundingClientRect();
    return {
      lh: getComputedStyle(wrap).getPropertyValue('--ov-f-lh').trim(),
      hint: (document.getElementById('saveHint') || {}).textContent || '',
      tools: { x: tr.x, y: tr.y, w: tr.width, h: tr.height }
    };
  });
  await page.waitForTimeout(150);
  const pad = 24;
  await page.screenshot({
    path: out,
    clip: {
      x: Math.max(0, meta.tools.x - pad),
      y: Math.max(0, meta.tools.y - pad),
      width: Math.min(390, meta.tools.w + pad * 2),
      height: Math.min(400, meta.tools.h + 220)
    }
  });
  console.log(JSON.stringify({ out, ...meta }, null, 2));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
