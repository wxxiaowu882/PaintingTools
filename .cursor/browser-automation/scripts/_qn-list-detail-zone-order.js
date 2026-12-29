/**
 * 从确认页读详情切带权威顺序（按 bandTop），写出 detail-zone-visual-order.json
 *   node scripts/_qn-list-detail-zone-order.js --product=jie
 * 默认 slot=qa 只读；若 qa 无本品切带可加 --slot=main（只读 evaluate，不写盘）
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const qn = require('./_qn-cdp');

const REPO = path.resolve(__dirname, '../../..');
const CONFIRM_REL =
  '自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html';
const BASE = process.env.TB_QA_BASE || 'http://127.0.0.1:18080';

function arg(name, def) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
}

async function main() {
  const pid = arg('product', 'jie');
  const slot = arg('slot', 'qa');
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1480, height: 960 } });
  const url =
    BASE +
    '/' +
    encodeURI(CONFIRM_REL) +
    '?p=' +
    encodeURIComponent(pid) +
    '&slot=' +
    encodeURIComponent(slot);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.waitForFunction(
    () =>
      !!(
        window.__tbConfirmExport &&
        typeof window.__tbConfirmExport.listDetailZones === 'function'
      ),
    { timeout: 120000 }
  );
  await page.evaluate((id) => {
    const tab = document.querySelector(
      '[data-tab="' + id + '"], button[data-id="' + id + '"], [data-product="' + id + '"]'
    );
    if (tab) tab.click();
  }, pid);
  await page.waitForTimeout(1500);
  const previewBtn = page.locator(
    'button:has-text("预览详情"), [data-preview-detail], #btnPreviewDetail'
  );
  if ((await previewBtn.count()) > 0) {
    await previewBtn.first().click();
    await page.waitForTimeout(2000);
  }

  const zones = await page.evaluate((id) => {
    const list = window.__tbConfirmExport.listDetailZones(id) || [];
    return list
      .map((z) => ({
        id: z.id,
        key: z.key,
        label: z.label,
        bandTop: z.bandTop,
        bandH: z.bandH,
        region: z.region || z.mod || null
      }))
      .sort((a, b) => (a.bandTop || 0) - (b.bandTop || 0));
  }, pid);

  await browser.close();

  const order = zones.map((z) => z.id + '.jpg');
  const out = {
    at: new Date().toISOString(),
    product: pid,
    slot,
    source: 'confirm-page-bandTop',
    count: zones.length,
    order,
    zones
  };
  const dir = qn.productRunsDir(pid);
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, 'detail-zone-visual-order.json');
  fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
  console.log('[order]', order.join(','));
  console.log('[file]', p);
  // highlight bridge vs shopNote
  for (const z of zones) {
    if (/bridge|shopNote|重要|桥接|021|020/i.test(JSON.stringify(z))) {
      console.log('[mark]', z.id, z.label, 'top=' + z.bandTop, z.key);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
