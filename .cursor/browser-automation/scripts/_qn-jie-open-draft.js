'use strict';
const qn = require('./_qn-cdp');

const DRAFT = '1839344447';

async function main() {
  const { page } = await qn.attach({ preferPublish: false, allowLaunch: false });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.goto('https://item.upload.taobao.com/sell/v2/publish.htm?dbDraftId=' + DRAFT, {
    waitUntil: 'domcontentloaded',
    timeout: 90000
  });
  await page.waitForTimeout(3500);
  console.log('[url]', page.url());
  const v = await page.evaluate(() => {
    const titleEl = document.querySelector('input[placeholder*="最多允许输入30个汉字"]');
    const hosts = [...document.querySelectorAll('.sell-component-simply-images')].map((h, i) => ({
      i,
      imgs: h.querySelectorAll('img').length,
      empty: h.querySelectorAll('.image-empty, .empty-container').length
    }));
    return { title: titleEl ? titleEl.value : '', hosts };
  });
  console.log(JSON.stringify(v, null, 2));
  // 只打开+核对；禁止回写 jie.json（曾把 notes 冲成「主图待补灌」）
  process.exit(/dbDraftId=1839344447/.test(page.url()) ? 0 : 2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
