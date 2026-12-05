/** 横框可开拼图；关拼图后主页 scrollY 不变 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '../runs/tb-yue-spec-land-collage');
const URL =
  'http://127.0.0.1:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09') +
  '?slot=qa&p=custom&_v=landcol1';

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
    const land = page.locator('[data-frame-id="rect8k"] .yue-spec-media-land');
    if (!(await land.count())) fails.push('no-land-media');
    await land.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const yBefore = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop || 0);
    if (yBefore < 80) fails.push('scroll-too-low-before:' + yBefore);

    await land.first().click({ force: true });
    await page.waitForTimeout(900);
    const opened = await page.evaluate(() => {
      const mask = document.getElementById('collageMask');
      return !!(mask && mask.classList.contains('open'));
    });
    if (!opened) fails.push('collage-not-open-from-land');

    const yDuring = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop || 0);
    /* 打开时不应被甩到顶 */
    if (Math.abs(yDuring - yBefore) > 40) fails.push('scroll-jumped-on-open:' + yBefore + '->' + yDuring);

    await page.locator('#btnCollageClose').click();
    await page.waitForTimeout(500);
    const closed = await page.evaluate(() => {
      const mask = document.getElementById('collageMask');
      return !(mask && mask.classList.contains('open'));
    });
    if (!closed) fails.push('collage-not-closed');

    const yAfter = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop || 0);
    if (Math.abs(yAfter - yBefore) > 24) fails.push('scroll-not-restored:' + yBefore + '->' + yAfter);

    await page.screenshot({ path: path.join(OUT, 'after-close.png'), fullPage: false });
    const report = { ok: !fails.length, fails, yBefore, yDuring, yAfter };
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
