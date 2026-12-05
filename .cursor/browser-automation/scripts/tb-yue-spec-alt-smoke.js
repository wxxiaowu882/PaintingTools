/** 约画规格：交错左右 + 文框垂直居中验收 · ?slot=qa */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT_DIR = path.join(__dirname, '../runs/tb-yue-spec-alt');
const URL =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09') +
  '?slot=qa&p=custom&_v=specalt2';

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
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
      await page.waitForTimeout(1600);
    }
    await page.locator('[data-yue-spec-board="1"]').waitFor({ timeout: 15000 });

    const stats = await page.evaluate(() => {
      const flips = [...document.querySelectorAll('.yue-spec-cluster.is-flip')];
      const rows = flips.map((cluster) => {
        const unit = cluster.closest('.yue-spec-prop-unit');
        const cap = cluster.querySelector('.yue-spec-cap');
        const media = cluster.querySelector('.yue-spec-media');
        const cr = cap.getBoundingClientRect();
        const mr = media.getBoundingClientRect();
        const cMid = (cr.top + cr.bottom) / 2;
        const mMid = (mr.top + mr.bottom) / 2;
        return {
          ord: unit && unit.getAttribute('data-ord'),
          flip: true,
          midDelta: Math.round(cMid - mMid),
          capTop: Math.round(cr.top),
          mediaTop: Math.round(mr.top),
          mediaH: Math.round(mr.height),
          sameRow: Math.abs(cr.top - mr.top) < mr.height,
        };
      });
      return {
        flipN: flips.length,
        rows,
        worstMid: rows.reduce((a, r) => Math.max(a, Math.abs(r.midDelta)), 0),
      };
    });

    if (stats.flipN < 1) fails.push('no-flip');
    if (stats.worstMid > 12) fails.push('flip-not-vcenter:' + stats.worstMid);

    const firstFlip = page.locator('.yue-spec-prop-unit[data-flip="1"]').first();
    await firstFlip.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await firstFlip.screenshot({ path: path.join(OUT_DIR, 'flip-unit.png') });
    await page.locator('[data-yue-spec-board="1"]').screenshot({
      path: path.join(OUT_DIR, 'specs-board.png'),
    });

    const report = { ok: !fails.length, fails, stats, url: URL };
    fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (fails.length) process.exit(1);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
