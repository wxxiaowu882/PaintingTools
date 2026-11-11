/**
 * @deprecated 勿再向 Playwright localStorage 注入确认页草稿。
 *
 * 正确流程：
 * 1) taobao-port-catalog-scale-shot.js → 只写 assets/port-catalog-scale-long.jpg
 * 2) 在 Cursor **内嵌浏览器**打开确认页 ?p=port → 页内 ensureScaleLong 自动补空
 *    或点「填入场景列表长图」
 * 3) 验收截用户可见页；无头有图 ≠ 用户有图
 *
 * 本脚本仅探测 assets 是否可 HTTP 访问，不写 localStorage。
 */
const path = require('path');
const fs = require('fs');
require('./_playwright-browsers-path.js');
const { chromium } = require('playwright');

const BASE = process.env.QA_BASE || 'http://localhost:18080';
const OUT = path.join(__dirname, '..', 'runs', 'taobao-port-catalog-scale');
fs.mkdirSync(OUT, { recursive: true });

const ASSET =
  BASE +
  '/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/assets/port-catalog-scale-long.jpg';

(async () => {
  const report = {
    ok: true,
    doNotInjectLocalStorage: true,
    note: '只探测 assets；填用户草稿须走内嵌浏览器或确认页自动补空'
  };
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  try {
    const res = await page.goto(ASSET, { waitUntil: 'commit', timeout: 60000 });
    report.status = res && res.status();
    report.ok = !!(res && res.ok());
    if (!report.ok) report.error = 'asset not reachable: ' + ASSET;
    fs.writeFileSync(path.join(OUT, 'inject-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch (e) {
    report.ok = false;
    report.error = String(e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT, 'inject-report.json'), JSON.stringify(report, null, 2));
    console.error(report.error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
