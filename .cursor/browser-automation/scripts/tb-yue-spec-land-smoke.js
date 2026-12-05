/** 双框规格：文案相对竖+横整组居中（略偏上）；横框同列 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '../runs/tb-yue-spec-dual-cap');
const URL =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09') +
  '?slot=qa&p=custom&_v=dualcap1';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
  const fails = [];
  try {
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(2800);
    const tab = page.locator('#tabs button[data-id="custom"]');
    if (await tab.count()) {
      await tab.click();
      await page.waitForTimeout(1800);
    }
    const stats = await page.evaluate(() => {
      const pick = (fid) => {
        const unit = document.querySelector(`[data-frame-id="${fid}"]`);
        if (!unit) return { fid, missing: true };
        const dual = unit.querySelector('.yue-spec-cluster.is-dual');
        const stack = unit.querySelector('.yue-spec-frame-stack');
        const cap = unit.querySelector('.yue-spec-cap');
        const port = unit.querySelector('.yue-spec-media:not(.yue-spec-media-land)');
        const land = unit.querySelector('.yue-spec-media-land');
        if (!dual || !stack || !cap || !port || !land) return { fid, missingParts: true };
        const sr = stack.getBoundingClientRect();
        const cr = cap.getBoundingClientRect();
        const pr = port.getBoundingClientRect();
        const lr = land.getBoundingClientRect();
        const stackMid = (sr.top + sr.bottom) / 2;
        const capMid = (cr.top + cr.bottom) / 2;
        return {
          fid,
          caps: unit.querySelectorAll('[data-yue-spec-cap="1"]').length,
          edgeDelta: Math.round(Math.abs(pr.left - lr.left)),
          landBelow: lr.top >= pr.bottom - 2,
          midDelta: Math.round(capMid - stackMid), /* 负值=偏上 */
          stackH: Math.round(sr.height),
        };
      };
      return { rect8k: pick('rect8k'), rect4k: pick('rect4k') };
    });
    for (const key of ['rect8k', 'rect4k']) {
      const s = stats[key];
      if (!s || s.missing || s.missingParts) fails.push(key + '-missing');
      else {
        if (s.caps !== 1) fails.push(key + '-caps:' + s.caps);
        if (s.edgeDelta > 8) fails.push(key + '-edge:' + s.edgeDelta);
        if (!s.landBelow) fails.push(key + '-land-not-below');
        /* 应接近居中且略偏上：midDelta 在约 -40～+8 */
        if (s.midDelta > 12) fails.push(key + '-cap-too-low:' + s.midDelta);
        if (s.midDelta < -55) fails.push(key + '-cap-too-high:' + s.midDelta);
      }
    }
    for (const fid of ['rect8k', 'rect4k']) {
      const unit = page.locator(`[data-frame-id="${fid}"]`);
      await unit.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await unit.screenshot({ path: path.join(OUT, fid + '.png') });
    }
    const report = { ok: !fails.length, fails, stats };
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (fails.length) process.exit(1);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
