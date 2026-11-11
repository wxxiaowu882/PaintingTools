/**
 * 肖像写生台：滚屏截取网页真实场景列表（非整缩略拼图）→ 确认页详情规模区
 *
 * 用法：
 *   node .cursor/browser-automation/scripts/taobao-port-catalog-scale-shot.js
 */
const path = require('path');
const fs = require('fs');
require('./_playwright-browsers-path.js');
const { chromium } = require('playwright');
const sharp = require('sharp');

const BASE = process.env.QA_BASE || 'http://localhost:18080';
const OUT = path.join(__dirname, '..', 'runs', 'taobao-port-catalog-scale');
fs.mkdirSync(OUT, { recursive: true });

/* 草稿勿写入 Playwright localStorage（与用户内嵌页不是同一份） */

function log(...args) {
  console.log('[port-scale]', ...args);
}

async function waitLoaderGone(page, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const visible = await page.evaluate(() => {
      const el = document.getElementById('scene-loader');
      if (!el) return false;
      const st = getComputedStyle(el);
      return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0.05;
    });
    if (!visible) return;
    await page.waitForTimeout(250);
  }
}

(async () => {
  const report = { ok: true, steps: [] };
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({
    viewport: { width: 1100, height: 900 },
    deviceScaleFactor: 1
  });

  try {
    log('goto portrait');
    await page.goto(BASE + '/Solid?sandbox=portrait&skipPerf=1&_=' + Date.now(), {
      waitUntil: 'domcontentloaded',
      timeout: 90000
    });
    await waitLoaderGone(page, 60000);
    await page.waitForTimeout(1200);
    log('loader gone');

    await page.evaluate(() => {
      if (typeof window.openSceneGridModal === 'function') window.openSceneGridModal();
      const modal = document.getElementById('scene-grid-modal');
      if (modal) modal.style.display = 'flex';
    });
    await page.waitForFunction(() => {
      const grid = document.getElementById('scene-grid-container');
      return !!(grid && grid.querySelectorAll('.scene-item').length > 3);
    }, { timeout: 60000 });
    log('grid ready');

    await page.evaluate(() => {
      const tab =
        document.querySelector('#scene-tabbar .scene-tab[data-mode="all"]') ||
        document.querySelector('.scene-tab[data-mode="all"]');
      if (tab) tab.click();
    });
    await page.waitForTimeout(500);

    /* 固定列表可视区，滚屏催缩略图 */
    await page.evaluate(() => {
      const grid = document.getElementById('scene-grid-container');
      if (!grid) return;
      grid.style.maxHeight = '620px';
      grid.style.height = '620px';
      grid.style.overflowY = 'auto';
    });

    const scrollMeta = await page.evaluate(async () => {
      const grid = document.getElementById('scene-grid-container');
      if (!grid) return { max: 0 };
      const max = grid.scrollHeight;
      for (let y = 0; y < max; y += 400) {
        grid.scrollTop = y;
        await new Promise((r) => setTimeout(r, 120));
      }
      grid.scrollTop = 0;
      return { max, items: grid.querySelectorAll('.scene-item').length };
    });
    report.steps.push({ name: 'preScroll', scrollMeta });
    log('prescroll', scrollMeta);

    let thumbStat = { items: 0, ready: 0, pending: 0 };
    const t0 = Date.now();
    while (Date.now() - t0 < 40000) {
      thumbStat = await page.evaluate(() => {
        const items = document.querySelectorAll('#scene-grid-container .scene-item').length;
        const ready = document.querySelectorAll(
          '#scene-grid-container img.scene-thumb.solid-thumb-ready'
        ).length;
        const pending = document.querySelectorAll(
          '#scene-grid-container img.scene-thumb.solid-thumb-pending'
        ).length;
        return { items, ready, pending };
      });
      if (thumbStat.items >= 8 && thumbStat.pending <= Math.max(3, Math.floor(thumbStat.items * 0.2))) break;
      await page.waitForTimeout(400);
    }
    report.steps.push({ name: 'thumbs', thumbStat });
    log('thumbs', thumbStat);

    /* 滚屏截取真实列表视口（含网页列表 UI） */
    const shotsDir = path.join(OUT, 'tiles');
    fs.mkdirSync(shotsDir, { recursive: true });
    const stepInfo = await page.evaluate(() => {
      const grid = document.getElementById('scene-grid-container');
      const modal = document.getElementById('scene-grid-modal');
      if (!grid || !modal) return null;
      /* 尽量只露出列表相关区域 */
      const hideIds = ['canvas-container', 'scene-loader', 'global-menu-overlay'];
      hideIds.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      grid.style.maxHeight = '620px';
      grid.style.height = '620px';
      grid.style.overflowY = 'auto';
      const rect = grid.getBoundingClientRect();
      return {
        scrollHeight: grid.scrollHeight,
        clientHeight: grid.clientHeight,
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
    });
    if (!stepInfo || stepInfo.width < 100) throw new Error('no grid clip: ' + JSON.stringify(stepInfo));
    report.steps.push({ name: 'clip', stepInfo });

    const overlap = 40;
    const stride = Math.max(120, stepInfo.clientHeight - overlap);
    const tops = [];
    for (let y = 0; y < stepInfo.scrollHeight; y += stride) tops.push(y);
    if (tops[tops.length - 1] < stepInfo.scrollHeight - 2) {
      tops.push(Math.max(0, stepInfo.scrollHeight - stepInfo.clientHeight));
    }
    /* 去重 */
    const uniq = [];
    tops.forEach((y) => {
      if (!uniq.length || Math.abs(uniq[uniq.length - 1] - y) > 8) uniq.push(y);
    });
    log('tiles', uniq.length, 'stride', stride);

    const tilePaths = [];
    for (let i = 0; i < uniq.length; i++) {
      const y = uniq[i];
      await page.evaluate((yy) => {
        const grid = document.getElementById('scene-grid-container');
        if (grid) grid.scrollTop = yy;
      }, y);
      await page.waitForTimeout(180);
      const tilePath = path.join(shotsDir, 'tile-' + String(i).padStart(3, '0') + '.png');
      await page.screenshot({
        path: tilePath,
        type: 'png',
        clip: {
          x: stepInfo.left,
          y: stepInfo.top,
          width: stepInfo.width,
          height: stepInfo.height
        }
      });
      tilePaths.push({ path: tilePath, y });
      if (i % 5 === 0) log('shot', i + 1, '/', uniq.length);
    }
    report.steps.push({ name: 'tiles', count: tilePaths.length });

    /* 按滚动位置拼成长图（去掉重叠） */
    const metas = [];
    for (const t of tilePaths) {
      const img = sharp(t.path);
      const m = await img.metadata();
      metas.push({ ...t, w: m.width, h: m.height });
    }
    const outW = metas[0].w;
    const scaleY = metas[0].h / stepInfo.height;
    let totalH = Math.round(stepInfo.scrollHeight * scaleY);
    /* 最后一屏可能不满 */
    const lastScroll = tilePaths[tilePaths.length - 1].y;
    const lastVisible = Math.min(stepInfo.clientHeight, stepInfo.scrollHeight - lastScroll);
    totalH = Math.round((lastScroll + lastVisible) * scaleY);

    const composites = [];
    for (let i = 0; i < metas.length; i++) {
      const m = metas[i];
      const topPx = Math.round(m.y * scaleY);
      let extractH = m.h;
      if (i < metas.length - 1) {
        const nextTop = Math.round(metas[i + 1].y * scaleY);
        extractH = Math.max(1, nextTop - topPx);
      } else {
        extractH = Math.max(1, totalH - topPx);
      }
      extractH = Math.min(extractH, m.h);
      const buf = await sharp(m.path)
        .extract({ left: 0, top: 0, width: m.w, height: extractH })
        .png()
        .toBuffer();
      composites.push({ input: buf, top: topPx, left: 0 });
    }

    const rawPath = path.join(OUT, 'port-list-raw.png');
    await sharp({
      create: {
        width: outW,
        height: Math.max(totalH, 1),
        channels: 3,
        background: { r: 14, g: 12, b: 10 }
      }
    })
      .composite(composites)
      .png()
      .toFile(rawPath);
    report.steps.push({ name: 'rawStitch', path: rawPath, bytes: fs.statSync(rawPath).size, h: totalH, w: outW });
    log('stitched', outW, totalH);

    const targetW = 750;
    const jpegOpts = { quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' };
    const longBuf = await sharp(rawPath)
      .resize({ width: targetW, withoutEnlargement: true, kernel: sharp.kernel.lanczos3 })
      .jpeg(jpegOpts)
      .toBuffer();
    const longPath = path.join(OUT, 'port-catalog-scale-long.jpg');
    fs.writeFileSync(longPath, longBuf);

    const assetsDir = path.join(
      __dirname,
      '..',
      '..',
      '..',
      '自用工具文件_不部署',
      '设计方案确认',
      'assets'
    );
    fs.mkdirSync(assetsDir, { recursive: true });
    const assetPath = path.join(assetsDir, 'port-catalog-scale-long.jpg');
    fs.copyFileSync(longPath, assetPath);
    const meta = await sharp(longBuf).metadata();
    report.steps.push({
      name: 'compress',
      outBytes: longBuf.length,
      w: meta.width,
      h: meta.height,
      assetPath
    });
    log('asset', assetPath, meta.width, meta.height);
    /* 禁止 Playwright localStorage 注入：与 Cursor 内嵌浏览器草稿不是同一份。
       只落 assets；用户页打开确认页会自动补空，或由 Agent 在内嵌浏览器调 fill。 */
    report.steps.push({
      name: 'next',
      doNotInjectLocalStorage: true,
      assetPath,
      userVisibleFill:
        '在 Cursor 内嵌浏览器打开确认页 ?p=port（或点「填入场景列表长图」）；页内从 assets/port-catalog-scale-long.jpg 补空。勿在无头 setItem 后宣称已填入。'
    });
    const probe = await page.goto(
      BASE +
        '/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/assets/port-catalog-scale-long.jpg',
      { waitUntil: 'commit', timeout: 60000 }
    );
    report.steps.push({
      name: 'assetHttp',
      status: probe && probe.status(),
      ok: !!(probe && probe.ok())
    });
    if (!probe || !probe.ok()) {
      report.ok = false;
      report.error = 'asset HTTP not reachable';
    }

    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch (e) {
    report.ok = false;
    report.error = String(e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.error(report.error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
