/**
 * 首页确认页 · 真截左侧楼层（Playwright 逐区截图）落盘。
 *
 * 勿再整壳一次截再裁：#phone 过高时 Playwright 拼接下半截会整片变黑
 * （实测 _shell 带宽 5–9 mean≈2），视觉领悟及以下全废。
 */
'use strict';

const fs = require('fs');
const path = require('path');

require('./_playwright-browsers-path');
const { chromium } = require('@playwright/test');
const {
  HOME,
  encodeHighQualityJpegWithinLimit,
  writeJpegFile,
  formatBytes
} = require('./tb-bake-limits');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const EXPORT_ROOT = path.join(
  REPO_ROOT,
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts',
  'export'
);
const URL_PREFIX = '/自用工具文件_不部署/设计方案确认/drafts/export';

function sanitizePid(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 48);
}

function sanitizeZoneId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '')
    .slice(0, 80);
}

function defaultPageUrl(port) {
  const p = Number(port) || 18080;
  return (
    `http://127.0.0.1:${p}/` +
    encodeURI(
      '自用工具文件_不部署/设计方案确认/淘宝店铺装修_深色画室_高规格_2026-11-06.html'
    ) +
    '?v=wysiwyg-shot'
  );
}

/**
 * @param {{ side?: string, pageUrl?: string, dpr?: number, port?: number, zoneIds?: string[] }} opts
 */
async function bakeHomeWysiwyg(opts) {
  const side = opts.side === 'pc' ? 'pc' : 'phone';
  const pid = side === 'pc' ? 'home-p' : 'home-m';
  /* 手机壳 340 / PC 壳 750；默认拉到出图宽 ≥1440（手机店铺装修图文类官方建议宽 1440） */
  const shellCssW = side === 'pc' ? 750 : 340;
  /* 向上取到 0.05，避免 340×(1440/340) 因亚像素落到 1432 */
  const dprDefault = Math.ceil((1440 / shellCssW) * 20) / 20;
  const dprRaw = Number(opts.dpr);
  const dpr = Number.isFinite(dprRaw) && dprRaw >= 1
    ? Math.min(5, Math.max(1, dprRaw))
    : Math.min(5, Math.max(side === 'pc' ? 2 : 4, dprDefault));
  const pageUrl = String(opts.pageUrl || defaultPageUrl(opts.port || 18080));
  const shellSel = side === 'pc' ? '#desk' : '#phone';
  const modeLabel = side === 'pc' ? '电脑' : '手机';
  const onlyIds = Array.isArray(opts.zoneIds)
    ? new Set(opts.zoneIds.map((x) => sanitizeZoneId(x)).filter(Boolean))
    : null;

  const dir = path.join(EXPORT_ROOT, pid, 'detail');
  fs.mkdirSync(dir, { recursive: true });

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });

  const out = [];
  let shellCss = { w: 0, h: 0 };

  try {
    const context = await browser.newContext({
      /* 加高视口，减少纵向滚动次数 */
      viewport: { width: side === 'pc' ? 1400 : 980, height: 2400 },
      deviceScaleFactor: dpr
    });
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(900);

    const modeBtn = page.getByRole('button', { name: modeLabel, exact: true }).first();
    if (await modeBtn.count()) {
      await modeBtn.click();
      await page.waitForTimeout(500);
    }

    /* #phone/#desk 在空壳 HTML 里就存在；须等内容与缩放函数就绪 */
    await page.waitForSelector(shellSel + ' .pro-card, ' + shellSel + ' header', {
      timeout: 60000
    });
    await page.waitForFunction(
      () => typeof window.applyHomeFitScale === 'function',
      { timeout: 30000 }
    );
    await page.waitForTimeout(400);

    /* 烤图强制设计壳 1:1（勿带肉眼/实际预览 scale，否则 dpr 出图宽会偏） */
    async function forceDesignScale() {
      await page.evaluate(() => {
        try {
          window.__homeBakeForceDesign = true;
          if (typeof window.applyHomeFitScale === 'function') window.applyHomeFitScale();
        } catch (_e) { /* ignore */ }
      });
    }
    await forceDesignScale();
    await page.waitForTimeout(200);

    await page.evaluate(async (sel) => {
      const imgs = Array.from(document.querySelectorAll(sel + ' img'));
      await Promise.all(
        imgs.map(
          (img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((res) => {
                  img.addEventListener('load', res, { once: true });
                  img.addEventListener('error', res, { once: true });
                  setTimeout(res, 5000);
                })
        )
      );
    }, shellSel);
    await page.waitForTimeout(300);

    /* 截前：藏编辑钮 / 双胞胎；放松祖先 overflow，避免区截被裁黑 */
    await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      if (!root) return;
      root.querySelectorAll('.edit-hit').forEach((el) => {
        el.style.visibility = 'hidden';
      });
      root.querySelectorAll('.is-selected').forEach((el) => {
        el.style.outline = 'none';
        el.style.boxShadow = 'none';
      });
      const twin = document.getElementById('homeBakeTwin');
      if (twin) twin.style.visibility = 'hidden';
      let n = root;
      while (n && n !== document.body) {
        try {
          n.style.setProperty('overflow', 'visible', 'important');
          n.style.setProperty('overflow-x', 'visible', 'important');
          n.style.setProperty('overflow-y', 'visible', 'important');
        } catch (_e) { /* ignore */ }
        n = n.parentElement;
      }
      const stages = document.querySelector('.stages');
      if (stages) {
        stages.style.setProperty('overflow', 'visible', 'important');
        stages.style.setProperty('overflow-y', 'visible', 'important');
      }
      const wrap = document.querySelector('.wrap');
      if (wrap) {
        wrap.style.setProperty('overflow', 'visible', 'important');
      }
    }, shellSel);

    await page.evaluate(() => {
      try {
        if (window.TbShopHomeBake && typeof window.TbShopHomeBake.refresh === 'function') {
          return window.TbShopHomeBake.refresh();
        }
      } catch (_e) { /* ignore */ }
      return null;
    });
    await page.waitForTimeout(500);
    /* refresh / 异步 render 后可能再套上肉眼 scale → 截前再钉一次 */
    await forceDesignScale();
    await page.waitForTimeout(120);

    const metrics = await page.evaluate((sel) => {
      const root = document.querySelector(sel);
      if (!root) return null;
      const rr = root.getBoundingClientRect();
      const list = [];
      const nodes = root.querySelectorAll('[data-home-bake-id]');
      if (nodes.length) {
        nodes.forEach((el) => {
          list.push({
            id: el.getAttribute('data-home-bake-id'),
            w: el.getBoundingClientRect().width,
            h: el.getBoundingClientRect().height
          });
        });
      } else {
        let n = 1;
        const push = (el) => {
          if (!el) return;
          const id =
            (sel === '#desk' ? 'home-p' : 'home-m') +
            '-z' +
            String(n++).padStart(3, '0');
          el.setAttribute('data-home-bake-id', id);
          const er = el.getBoundingClientRect();
          list.push({ id, w: er.width, h: er.height });
        };
        push(root.querySelector('header.hero, header.desk-hero'));
        root.querySelectorAll('section.zone').forEach((z) => push(z));
        push(root.querySelector('.foot'));
      }
      return {
        shellW: rr.width,
        shellH: Math.max(root.scrollHeight, root.offsetHeight, rr.height),
        zones: list
      };
    }, shellSel);

    if (!metrics || !metrics.zones || !metrics.zones.length) {
      throw new Error('no zones measured in shell');
    }
    shellCss = { w: metrics.shellW, h: metrics.shellH };

    for (const z of metrics.zones) {
      const id = sanitizeZoneId(z.id);
      if (!id) continue;
      if (onlyIds && !onlyIds.has(id)) continue;

      const loc = page.locator(shellSel + ' [data-home-bake-id="' + id + '"]');
      if (!(await loc.count())) {
        throw new Error('zone missing in DOM: ' + id);
      }

      await loc.scrollIntoViewIfNeeded();
      await page.waitForTimeout(180);

      /* 再等区内图 */
      await page.evaluate(async (zid) => {
        const el = document.querySelector('[data-home-bake-id="' + zid + '"]');
        if (!el) return;
        const imgs = Array.from(el.querySelectorAll('img'));
        await Promise.all(
          imgs.map(
            (img) =>
              img.complete && img.naturalWidth
                ? Promise.resolve()
                : new Promise((res) => {
                    img.addEventListener('load', res, { once: true });
                    img.addEventListener('error', res, { once: true });
                    setTimeout(res, 4000);
                  })
          )
        );
      }, id);
      await page.waitForTimeout(120);

      /* 先无损 PNG 真截，再编高质量 JPG（体积护栏：先轻压质，仍超标 needSplit） */
      const pngBuf = await loc.screenshot({
        type: 'png',
        animations: 'disabled',
        caret: 'hide'
      });
      const encoded = await encodeHighQualityJpegWithinLimit(pngBuf, {
        surface: 'home',
        maxBytes: HOME.maxBytes,
        maxBandH: HOME.maxBandH
      });
      const written = writeJpegFile(dir, id, encoded.buf);
      const url =
        URL_PREFIX +
        '/' +
        encodeURIComponent(pid) +
        '/detail/' +
        encodeURIComponent(written.fileName);
      out.push({
        id,
        fileName: written.fileName,
        url,
        bytes: encoded.bytes,
        quality: encoded.quality,
        width: encoded.width,
        height: encoded.height,
        overBytes: encoded.overBytes,
        overHeight: encoded.overHeight,
        needSplit: encoded.needSplit,
        maxBytes: encoded.maxBytes,
        maxBandH: encoded.maxBandH,
        sizeLabel: formatBytes(encoded.bytes),
        via: 'per-zone-shot-hq-jpg'
      });
    }
  } finally {
    await browser.close();
  }

  /* 清掉误导用的整壳黑图对照 */
  try {
    const shellDbg = path.join(dir, '_shell-wysiwyg.png');
    if (fs.existsSync(shellDbg)) fs.unlinkSync(shellDbg);
  } catch (_e) { /* ignore */ }

  return {
    ok: true,
    pid: sanitizePid(pid),
    side,
    dpr,
    shellCss,
    mode: 'per-zone-shot',
    zones: out
  };
}

module.exports = { bakeHomeWysiwyg, defaultPageUrl };
