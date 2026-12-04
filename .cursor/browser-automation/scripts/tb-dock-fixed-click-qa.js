/**
 * 硬验收：顶栏 flex 占位 + #tbPageMain 内滚；滚后 dock top 不变；品类真实可切。
 * node .cursor/browser-automation/scripts/tb-dock-fixed-click-qa.js
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const RUN = path.join(__dirname, '../runs/tb-dock-fixed-click-qa');
const URL =
  'http://localhost:18080/' +
  encodeURI('自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html') +
  '?p=custom&slot=qa&_v=dockfix15';

(async () => {
  fs.mkdirSync(RUN, { recursive: true });
  const fails = [];
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (err) => fails.push('pageerror:' + err.message));
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);

  const before = await page.evaluate(() => {
    const d = document.getElementById('floatDockTop');
    const r = d.getBoundingClientRect();
    return {
      pos: getComputedStyle(d).position,
      top: +r.top.toFixed(1),
      parent: d.parentElement && d.parentElement.tagName,
      outside: !d.closest('#tbPageScroll'),
      overflow: getComputedStyle(d).overflow,
      bound: d.dataset.tbDockBound || '',
      lead: (document.getElementById('leadCurrent') || {}).textContent || '',
      on: [...d.querySelectorAll('.tabs button.on')].map((b) => b.textContent.trim()),
      tabN: d.querySelectorAll('.tabs button[data-id]').length
    };
  });
  if (before.pos !== 'relative' && before.pos !== 'static') fails.push('bad-pos:' + before.pos);
  if (before.outside) fails.push('dock-must-stay-in-shell');
  if (before.parent !== 'DIV') fails.push('parent:' + before.parent);
  if (before.overflow && before.overflow !== 'visible') fails.push('shell-overflow:' + before.overflow);
  if (before.bound !== '1') fails.push('no-delegated-bind');
  if (before.tabN < 8) fails.push('too-few-tabs:' + before.tabN);

  await page.screenshot({ path: path.join(RUN, '01-top.png'), clip: { x: 0, y: 0, width: 1280, height: 140 } });

  await page.evaluate(() => {
    const main = document.getElementById('tbPageMain') || document.getElementById('tbPageScroll');
    main.scrollTop = 2200;
  });
  await page.waitForTimeout(300);
  const mid = await page.evaluate(() => {
    const d = document.getElementById('floatDockTop');
    const r = d.getBoundingClientRect();
    const main = document.getElementById('tbPageMain') || document.getElementById('tbPageScroll');
    return {
      top: +r.top.toFixed(1),
      scTop: main.scrollTop,
      winY: window.scrollY,
      h1Top: document.querySelector('h1').getBoundingClientRect().top
    };
  });
  if (mid.winY !== 0) fails.push('winY:' + mid.winY);
  if (mid.scTop < 1500) fails.push('scroll-failed:' + mid.scTop);
  if (Math.abs(mid.top - before.top) > 1.5) fails.push('dock-moved:' + before.top + '->' + mid.top);
  if (mid.h1Top > -50) fails.push('content-did-not-scroll-away:' + mid.h1Top);
  await page.screenshot({ path: path.join(RUN, '02-scrolled-fixed.png'), clip: { x: 0, y: 0, width: 1280, height: 160 } });

  // 深滚后仍要点得动
  await page.locator('.tabs button[data-id="geo"]').click({ timeout: 5000 });
  await page.waitForTimeout(1100);
  const afterGeo = await page.evaluate(() => ({
    lead: (document.getElementById('leadCurrent') || {}).textContent || '',
    on: [...document.querySelectorAll('.tabs button.on')].map((b) => b.textContent.trim()),
    href: location.href,
    dockTop: +document.getElementById('floatDockTop').getBoundingClientRect().top.toFixed(1)
  }));
  if (!afterGeo.on.includes('静物写生室')) fails.push('geo-on-fail:' + JSON.stringify(afterGeo.on));
  if (!String(afterGeo.lead).includes('静物写生室')) fails.push('geo-lead-fail:' + afterGeo.lead);
  if (!/p=geo/.test(afterGeo.href) && !String(afterGeo.lead).includes('静物')) {
    /* URL 可能延后；lead 为准 */
  }
  await page.screenshot({ path: path.join(RUN, '03-after-geo.png'), clip: { x: 0, y: 0, width: 1280, height: 180 } });

  await page.locator('.tabs button[data-id="custom"]').click({ timeout: 5000 });
  await page.waitForTimeout(1100);
  const afterCustom = await page.evaluate(() => ({
    lead: (document.getElementById('leadCurrent') || {}).textContent || '',
    on: [...document.querySelectorAll('.tabs button.on')].map((b) => b.textContent.trim())
  }));
  if (!afterCustom.on.includes('约画')) fails.push('custom-on-fail');
  if (!String(afterCustom.lead).includes('约画')) fails.push('custom-lead-fail:' + afterCustom.lead);
  await page.screenshot({ path: path.join(RUN, '04-after-custom.png'), clip: { x: 0, y: 0, width: 1280, height: 180 } });

  // 坐标点击（模拟真鼠标，不依赖 locator 语义）
  await page.evaluate(() => {
    document.getElementById('tbPageScroll').scrollTop = 1800;
  });
  await page.waitForTimeout(200);
  const box = await page.locator('.tabs button[data-id="pro"]').boundingBox();
  if (!box) fails.push('pro-box-missing');
  else {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(1100);
    const afterPro = await page.evaluate(() => ({
      lead: (document.getElementById('leadCurrent') || {}).textContent || '',
      on: [...document.querySelectorAll('.tabs button.on')].map((b) => b.textContent.trim()),
      dockTop: +document.getElementById('floatDockTop').getBoundingClientRect().top.toFixed(1)
    }));
    if (!afterPro.on.includes('Pro') && !String(afterPro.lead).includes('Pro')) {
      fails.push('mouse-click-pro-fail:' + JSON.stringify(afterPro));
    }
    if (Math.abs(afterPro.dockTop - before.top) > 1.5) fails.push('dock-moved-after-click');
    await page.screenshot({ path: path.join(RUN, '05-mouse-pro.png'), clip: { x: 0, y: 0, width: 1280, height: 160 } });
  }

  const out = { fails, before, mid, afterGeo, afterCustom };
  fs.writeFileSync(path.join(RUN, 'result.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
  process.exit(fails.length ? 2 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
