/**
 * 详情确认页 · 真截（Playwright）落盘。
 * 允许 geo / port / jie / se / mu / vb / vp / pro / custom / customDep：详情区 + 主图 1:1 / 3:4。
 * 对齐首页：逐块 locator.screenshot → PNG；勿 html2canvas。
 */
'use strict';

const fs = require('fs');
const path = require('path');

require('./_playwright-browsers-path');
const { chromium } = require('@playwright/test');
const {
  DETAIL,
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
const CONFIRM_REL =
  '自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09.html';

/**
 * 试点品 canonical id（确认页 PRODUCTS.id 原样）。
 * sanitize 会先小写再映回：避免 customDep → customdep 导致白名单/Tab/?p= 全挂。
 */
const ALLOWED_CANON = {
  geo: 'geo',
  port: 'port',
  jie: 'jie',
  se: 'se',
  mu: 'mu',
  vb: 'vb',
  vp: 'vp',
  pro: 'pro',
  custom: 'custom',
  customdep: 'customDep'
};
const ALLOWED = new Set(Object.values(ALLOWED_CANON));

function sanitizePid(raw) {
  const key = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 48);
  return ALLOWED_CANON[key] || key;
}

function sanitizeZoneId(raw) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '')
    .slice(0, 80);
}

function defaultPageUrl(port, product, slot) {
  const p = Number(port) || 18080;
  let u =
    `http://127.0.0.1:${p}/` +
    encodeURI(CONFIRM_REL) +
    '?p=' +
    encodeURIComponent(product) +
    '&v=wysiwyg-detail';
  if (slot) u += '&slot=' + encodeURIComponent(slot);
  return u;
}

/** 真截先 PNG（无损），再经 tb-bake-limits 编高质量 JPG（先轻压质，仍超再标拆区） */
function shotOpts() {
  return {
    type: 'png',
    animations: 'disabled',
    caret: 'hide'
  };
}

/**
 * @param {string} dir
 * @param {string} id
 * @param {Buffer} pngBuf
 * @param {{ surface?: string, maxBytes?: number, maxBandH?: number, splitOnOver?: boolean }} [opts]
 */
async function writeGuardedJpeg(dir, id, pngBuf, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const surface = o.surface === 'home' ? 'home' : 'detail';
  const encoded = await encodeHighQualityJpegWithinLimit(pngBuf, {
    surface,
    maxBytes: o.maxBytes,
    maxBandH: o.maxBandH
  });
  const written = writeJpegFile(dir, id, encoded.buf);
  const splitOnOver = o.splitOnOver !== false;
  return {
    fileName: written.fileName,
    abs: written.abs,
    bytes: encoded.bytes,
    quality: encoded.quality,
    width: encoded.width,
    height: encoded.height,
    overBytes: encoded.overBytes,
    overHeight: encoded.overHeight,
    needSplit: splitOnOver ? encoded.needSplit : false,
    maxBytes: encoded.maxBytes,
    maxBandH: encoded.maxBandH,
    sizeLabel: formatBytes(encoded.bytes)
  };
}

/**
 * @param {{
 *   product?: string,
 *   kind?: 'detail'|'mains'|'all',
 *   zoneIds?: string[],
 *   mainKeys?: Array<{ kind?: string, key: string|number }>,
 *   pageUrl?: string,
 *   dpr?: number,
 *   port?: number,
 *   slot?: string
 * }} opts
 */
async function bakeDetailWysiwyg(opts) {
  const product = sanitizePid(opts.product || 'geo');
  if (!ALLOWED.has(product)) {
    throw new Error('wysiwyg-bake only allowed for: ' + [...ALLOWED].join(','));
  }
  const kind = opts.kind === 'mains' || opts.kind === 'all' || opts.kind === 'detail'
    ? opts.kind
    : 'all';
  const clampDpr = (n, fallback, max) => {
    const v = Number(n);
    const hi = Number(max) > 0 ? Number(max) : 5;
    if (!Number.isFinite(v) || v < 1) return fallback;
    return Math.min(hi, v);
  };
  /*
   * 详情设计画布 1440 → 默认 dpr=1（切图模式原大截；禁止再 ×4 硬拉）。
   * 主图宿主已是 1440 逻辑像素，默认 1×。
   */
  const dprDetail = clampDpr(opts.dpr, 1, 3);
  const dprMains = kind === 'mains' ? clampDpr(opts.dpr, 1, 3) : clampDpr(opts.dprMains, 1, 3);
  const pageUrl = String(
    opts.pageUrl || defaultPageUrl(opts.port || 18080, product, opts.slot)
  );
  const dir = path.join(EXPORT_ROOT, product, 'detail');
  fs.mkdirSync(dir, { recursive: true });

  const wantDetail = kind === 'detail' || kind === 'all';
  const wantMains = kind === 'mains' || kind === 'all';

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });

  const out = [];

  /**
   * @param {number} deviceScaleFactor
   * @param {'detail'|'mains'} mode
   *   detail：进预览详情再按切带 clip
   *   mains：必须留在编辑态——preview-detail 会把 .main-board 离屏/透明，
   *          宿主克隆后截出来会缩成角上一小块
   */
  async function openConfirmPage(deviceScaleFactor, mode) {
    const context = await browser.newContext({
      /*
       * 详情画布 1440；单区最高官方高/宽≤2 → 2880。
       * 视口须同时盖住宽与最高切带（否则 band-clip 出界，只能落到不准的 per-el）。
       */
      viewport: { width: 1600, height: 4000 },
      deviceScaleFactor
    });
    const page = await context.newPage();
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(2200);

    await page.evaluate((id) => {
      try {
        if (typeof rememberActiveTab === 'function') rememberActiveTab(id);
      } catch (_e) { /* ignore */ }
      const tab = document.querySelector(
        '[data-tab="' +
          id +
          '"], button[data-id="' +
          id +
          '"], [data-product="' +
          id +
          '"]'
      );
      if (tab) tab.click();
    }, product);
    await page.waitForTimeout(1000);

    /* 烤图：先预览，再切到实际尺寸，保证截到 1440 画布 */
    if (mode === 'detail') {
      const previewBtn = page.locator('#btnPreviewDetail');
      if ((await previewBtn.count()) > 0) {
        const already = await page.evaluate(() =>
          document.body.classList.contains('preview-detail')
        );
        if (!already) {
          await previewBtn.first().click();
          await page.waitForTimeout(1800);
        }
      }
      await page.waitForFunction(
        () => document.body.classList.contains('preview-detail'),
        { timeout: 60000 }
      );
      await page.evaluate(() => {
        try {
          detailFitMode = 'cut';
          detailView = 'phone';
          if (typeof applyDetailView === 'function') applyDetailView();
          else if (typeof applyDetailDisplayScale === 'function') applyDetailDisplayScale();
        } catch (_e) { /* ignore */ }
      });
      await page.waitForTimeout(500);
      const fitBtn = page.locator('#btnFitSize');
      if (await fitBtn.count()) {
        const label = await fitBtn.first().innerText();
        if (/实际尺寸/.test(String(label || ''))) {
          await fitBtn.first().click();
          await page.waitForTimeout(400);
        }
      }

      await page.waitForFunction(
        () =>
          !!(
            window.__tbConfirmExport &&
            typeof window.__tbConfirmExport.listDetailZones === 'function'
          ),
        { timeout: 60000 }
      );

      await page.evaluate(async (id) => {
        if (window.__tbConfirmExport && window.__tbConfirmExport.refreshDetailBake) {
          await window.__tbConfirmExport.refreshDetailBake(id);
        }
      }, product);
      await page.waitForTimeout(600);

      /*
       * 只藏双胞胎与编辑钮。
       * 注意：详情页对祖先强行 overflow:visible 会导致 locator/clip 截图全黑
       *（首页壳需要放松 overflow，详情不能照搬）。
       */
      await page.evaluate(() => {
        try {
          if (typeof detailFitMode !== 'undefined') detailFitMode = 'cut';
          if (typeof applyDetailDisplayScale === 'function') applyDetailDisplayScale();
        } catch (_eFit) { /* ignore */ }
        const twin = document.getElementById('bakeTwinPhone');
        if (twin) twin.style.visibility = 'hidden';
        document.querySelectorAll('.edit-hit,.mb-chrome,.mb-add,.draft-badge').forEach((el) => {
          el.style.visibility = 'hidden';
        });
        /* 选中描边勿进发品切图 */
        document.querySelectorAll('.is-sel,.is-selected,.dyn-pic.is-on').forEach((el) => {
          el.classList.remove('is-sel', 'is-selected', 'is-on');
        });
      });
    } else {
      /* mains：若 URL/状态误进了预览，先退出 */
      const inPreview = await page.evaluate(() =>
        document.body.classList.contains('preview-detail')
      );
      if (inPreview) {
        const editBtn = page.locator('#btnEditDetail');
        if (await editBtn.count()) {
          await editBtn.click();
          await page.waitForTimeout(800);
        } else {
          await page.evaluate(() => {
            try {
              if (typeof enterEditMode === 'function') enterEditMode({ silent: true });
              else document.body.classList.remove('preview-detail');
            } catch (_e) {
              document.body.classList.remove('preview-detail');
            }
          });
          await page.waitForTimeout(400);
        }
      }
      await page.waitForFunction(
        () =>
          !!(
            window.__tbConfirmExport &&
            typeof window.__tbConfirmExport.prepareMainBakeHost === 'function'
          ),
        { timeout: 60000 }
      );
      await page.waitForTimeout(400);
    }

    return { context, page };
  }

  /**
   * 把详情切带滚进视口，返回 page.screenshot 可用的 clip（CSS 像素）。
   * 过高拆段（a/b/c）带顶可达数万 px：禁止再用「detail.top+bandTop 心算滚动」
   *（嵌套滚动易欠/过滚 → 中间段跳号）。改在 design-clip 内插绝对定位标记，
   * scrollIntoView 后再读标记矩形。
   */
  async function clipDetailBand(page, product, zid) {
    return page.evaluate(
      ({ pid, id }) => {
        const phone = document.getElementById('detailFrame');
        const detail = phone && phone.querySelector('.detail');
        const clipEl =
          (phone && phone.querySelector(':scope > .detail-design-clip')) ||
          (detail && detail.parentElement);
        if (!detail || !clipEl) return { ok: false, error: 'no-detail' };
        const list =
          (window.__tbConfirmExport &&
            window.__tbConfirmExport.listDetailZones &&
            window.__tbConfirmExport.listDetailZones(pid)) ||
          [];
        const z = list.find((x) => x && x.id === id);
        if (!z) return { ok: false, error: 'no-zone-meta' };
        const bandTop = Math.max(0, Math.round(Number(z.bandTop) || 0));
        const bandH = Math.max(1, Math.round(Number(z.bandH) || 1));

        document.querySelectorAll('[data-bake-band-marker]').forEach((n) => {
          try {
            n.remove();
          } catch (_e) { /* ignore */ }
        });

        const marker = document.createElement('div');
        marker.setAttribute('data-bake-band-marker', id);
        marker.style.cssText = [
          'position:absolute',
          'left:0',
          'top:' + bandTop + 'px',
          'width:1px',
          'height:' + bandH + 'px',
          'pointer-events:none',
          'opacity:0',
          'z-index:0',
          'margin:0',
          'padding:0',
          'border:0'
        ].join(';');
        const cs = window.getComputedStyle(clipEl);
        if (cs.position === 'static') clipEl.style.position = 'relative';
        clipEl.appendChild(marker);

        try {
          marker.scrollIntoView({ block: 'start', inline: 'nearest' });
        } catch (_eScr) { /* ignore */ }
        /* 顶留白，避免被顶栏挡住；再校正一次 */
        const pad = 64;
        const nudge = () => {
          const mr = marker.getBoundingClientRect();
          const delta = mr.top - pad;
          if (Math.abs(delta) < 1) return;
          let el = marker.parentElement;
          let scrolled = false;
          while (el && el !== document.documentElement) {
            const st = window.getComputedStyle(el);
            const oy = st.overflowY || st.overflow;
            if (
              (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
              el.scrollHeight > el.clientHeight + 2
            ) {
              el.scrollTop += delta;
              scrolled = true;
              break;
            }
            el = el.parentElement;
          }
          if (!scrolled) {
            try {
              window.scrollBy(0, delta);
            } catch (_e) { /* ignore */ }
          }
        };
        nudge();
        nudge();

        const dr = detail.getBoundingClientRect();
        const mr2 = marker.getBoundingClientRect();
        const x = Math.round(dr.left);
        const y = Math.round(mr2.top);
        const width = Math.max(1, Math.round(dr.width));
        const height = Math.max(1, Math.round(mr2.height || bandH));
        const vh = window.innerHeight || 800;
        const vw = window.innerWidth || 1100;
        if (y < 0 || y + height > vh + 2 || x < 0 || x + width > vw + 2) {
          try {
            marker.remove();
          } catch (_eRm) { /* ignore */ }
          return {
            ok: false,
            error: 'clip-out-of-viewport',
            x,
            y,
            width,
            height,
            vh,
            vw,
            bandTop,
            bandH
          };
        }
        return {
          ok: true,
          x,
          y,
          width,
          height,
          bandTop,
          bandH,
          via: 'band-marker'
        };
      },
      { pid: product, id: zid }
    );
  }

  async function clearBakeBandMarker(page) {
    try {
      await page.evaluate(() => {
        document.querySelectorAll('[data-bake-band-marker]').forEach((n) => {
          try {
            n.remove();
          } catch (_e) { /* ignore */ }
        });
      });
    } catch (_e) { /* ignore */ }
  }

  try {
    if (wantDetail) {
      const { context, page } = await openConfirmPage(dprDetail, 'detail');
      try {
        let zoneIds = Array.isArray(opts.zoneIds)
          ? opts.zoneIds.map(sanitizeZoneId).filter(Boolean)
          : null;
        if (!zoneIds || !zoneIds.length) {
          zoneIds = await page.evaluate((id) => {
            const list = window.__tbConfirmExport.listDetailZones(id) || [];
            return list.map((z) => z.id).filter(Boolean);
          }, product);
        }

        /* 开批只重测一次切带，整批共用同一套 bandTop（段间不回流） */
        await page.evaluate((pid) => {
          try {
            if (typeof bakeRemeasureBands === 'function') bakeRemeasureBands(pid);
            else if (typeof bakeCollectZones === 'function') {
              if (typeof _bakeZonesCache !== 'undefined') {
                _bakeZonesCache = bakeCollectZones(pid);
              }
            }
          } catch (_e) { /* ignore */ }
          try {
            clearTimeout(window._bakeSyncTimer);
          } catch (_e2) { /* ignore */ }
        }, product);

        for (const zid of zoneIds) {
          await page.evaluate(async (id) => {
            const root = document.querySelector('#detailFrame .detail');
            if (!root) return;
            const el =
              root.querySelector('[data-bake-id="' + id + '"]') ||
              document.querySelector('[data-bake-id="' + id + '"]');
            const scope = el || root;
            const imgs = Array.from(scope.querySelectorAll('img'));
            await Promise.all(
              imgs.map((img) =>
                img.complete && img.naturalWidth
                  ? Promise.resolve()
                  : new Promise((res) => {
                      img.addEventListener('load', res, { once: true });
                      img.addEventListener('error', res, { once: true });
                      setTimeout(res, 4000);
                    })
              )
            );
          }, zid);

          /*
           * 主路径：对 .detail-design-clip 做「元素相对」截取。
           * clip.y = bandTop（设计画布坐标），不依赖视口滚动——过高拆段 a/b/c
           * 用 page.screenshot+滚动时中间段易跳号。
           */
          /*
           * 批内共用裁窗：只改 translateY/高度，段间不 restore（避免回流改坐标导致中间段跳号）。
           * 切带坐标用开批时缓存；此处只按 id 读取。
           */
          const bandMeta = await page.evaluate(
            ({ pid, id }) => {
              const list =
                (window.__tbConfirmExport &&
                  window.__tbConfirmExport.listDetailZones &&
                  window.__tbConfirmExport.listDetailZones(pid)) ||
                [];
              const z = list.find((x) => x && x.id === id);
              if (!z) return { ok: false, error: 'no-zone-meta' };
              const phone = document.getElementById('detailFrame');
              const clipEl =
                (phone && phone.querySelector('.detail-design-clip')) ||
                document.querySelector('.detail-design-clip');
              const detail =
                (clipEl && clipEl.querySelector('.detail')) ||
                document.querySelector('#detailFrame .detail');
              if (!clipEl || !detail) return { ok: false, error: 'no-clip' };
              const bandTop = Math.max(0, Math.round(Number(z.bandTop) || 0));
              const bandH = Math.max(1, Math.round(Number(z.bandH) || 1));
              const w = Math.max(
                1,
                Math.round(
                  clipEl.getBoundingClientRect().width ||
                    detail.getBoundingClientRect().width ||
                    1440
                )
              );
              return { ok: true, bandTop, bandH, w };
            },
            { pid: product, id: zid }
          );

          let buf = null;
          let via = '';
          let clipInfo = null;

          if (bandMeta && bandMeta.ok) {
            const clipLoc = page.locator('#detailFrame .detail-design-clip').first();
            if (await clipLoc.count()) {
              try {
                const prepared = await page.evaluate(
                  ({ top, h, boost }) => {
                    const phone = document.getElementById('detailFrame');
                    const clipEl =
                      (phone && phone.querySelector('.detail-design-clip')) ||
                      document.querySelector('.detail-design-clip');
                    const detail = clipEl && clipEl.querySelector('.detail');
                    if (!clipEl || !detail) return { ok: false, error: 'no-clip' };
                    const b =
                      Number(boost) > 0
                        ? Number(boost)
                        : Number(
                            getComputedStyle(document.documentElement).getPropertyValue(
                              '--tb-detail-author-boost'
                            )
                          ) || 4;
                    window.__tbBakeCropLock = true;
                    try {
                      clearTimeout(window._bakeSyncTimer);
                    } catch (_eT) { /* ignore */ }
                    if (!window.__tbBakeCropRestore) {
                      window.__tbBakeCropRestore = {
                        clipHeight: clipEl.style.height,
                        clipOverflow: clipEl.style.overflow,
                        clipWidth: clipEl.style.width,
                        detailTransform: detail.style.transform,
                        detailWebkitTransform: detail.style.webkitTransform || ''
                      };
                    }
                    clipEl.style.overflow = 'hidden';
                    clipEl.style.height = Math.max(1, h) + 'px';
                    if (!clipEl.style.width) {
                      clipEl.style.width =
                        Math.round(clipEl.getBoundingClientRect().width || 1440) + 'px';
                    }
                    detail.style.transform =
                      'scale(' + b + ') translateY(' + -(Math.max(0, top) / b) + 'px)';
                    detail.style.transformOrigin = 'top left';
                    try {
                      clipEl.scrollIntoView({ block: 'start', inline: 'nearest' });
                    } catch (_e) { /* ignore */ }
                    const br = clipEl.getBoundingClientRect();
                    return {
                      ok: true,
                      w: Math.round(br.width),
                      h: Math.round(br.height)
                    };
                  },
                  {
                    top: bandMeta.bandTop,
                    h: bandMeta.bandH,
                    boost: 4
                  }
                );
                await page.waitForTimeout(50);
                if (!prepared || !prepared.ok) {
                  throw new Error((prepared && prepared.error) || 'crop-prepare-fail');
                }
                const liveH = await page.evaluate(() => {
                  const phone = document.getElementById('detailFrame');
                  const clipEl =
                    (phone && phone.querySelector('.detail-design-clip')) ||
                    document.querySelector('.detail-design-clip');
                  return clipEl ? Math.round(clipEl.getBoundingClientRect().height) : 0;
                });
                if (Math.abs(liveH - bandMeta.bandH) > 4) {
                  throw new Error(
                    'crop-height-drift want=' + bandMeta.bandH + ' got=' + liveH
                  );
                }
                buf = await clipLoc.screenshot(shotOpts());
                via = 'clip-crop-window';
                clipInfo = {
                  w: prepared.w || bandMeta.w,
                  h: prepared.h || bandMeta.bandH,
                  bandTop: bandMeta.bandTop,
                  bandH: bandMeta.bandH
                };
              } catch (eClip) {
                console.warn('[bake] clip-crop-window fail', zid, eClip && eClip.message);
                buf = null;
              }
              /* 注意：段间不 unlock/restore，批末统一恢复 */
            }
          }

          if (!buf) {
            let clip = await clipDetailBand(page, product, zid);
            if (clip && clip.ok) {
              try {
                buf = await page.screenshot({
                  ...shotOpts(),
                  clip: {
                    x: clip.x,
                    y: clip.y,
                    width: clip.width,
                    height: clip.height
                  }
                });
                via = 'band-clip-shot';
                clipInfo = {
                  w: clip.width,
                  h: clip.height,
                  bandTop: clip.bandTop,
                  bandH: clip.bandH
                };
              } finally {
                await clearBakeBandMarker(page);
              }
            } else {
              /* 末退：截区内 DOM（拆段无独立节点时会失败） */
              const sel =
                '#detailFrame .detail [data-bake-id="' + zid + '"]';
              const loc = page.locator(sel).first();
              if (!(await loc.count())) {
                out.push({
                  id: zid,
                  ok: false,
                  error:
                    (bandMeta && bandMeta.error) ||
                    (clip && clip.error) ||
                    'missing-dom'
                });
                continue;
              }
              await loc.scrollIntoViewIfNeeded();
              await page.waitForTimeout(120);
              buf = await loc.screenshot(shotOpts());
              via = 'per-el-fallback';
              clipInfo = null;
            }
          }

          const written = await writeGuardedJpeg(dir, zid, buf, {
            surface: 'detail',
            maxBytes: DETAIL.maxBytes,
            maxBandH: DETAIL.maxBandH
          });
          const url =
            URL_PREFIX +
            '/' +
            encodeURIComponent(product) +
            '/detail/' +
            encodeURIComponent(written.fileName);
          out.push({
            id: zid,
            kind: 'detail',
            fileName: written.fileName,
            url,
            bytes: written.bytes,
            quality: written.quality,
            width: written.width,
            height: written.height,
            overBytes: written.overBytes,
            overHeight: written.overHeight,
            needSplit: written.needSplit,
            maxBytes: written.maxBytes,
            sizeLabel: written.sizeLabel,
            via,
            clip: clipInfo
          });
        }
        try {
          await page.evaluate(() => {
            const phone = document.getElementById('detailFrame');
            const clipEl =
              (phone && phone.querySelector('.detail-design-clip')) ||
              document.querySelector('.detail-design-clip');
            const detail = clipEl && clipEl.querySelector('.detail');
            const r = window.__tbBakeCropRestore;
            window.__tbBakeCropLock = false;
            if (clipEl && r) {
              clipEl.style.height = r.clipHeight || '';
              clipEl.style.overflow = r.clipOverflow || '';
              if (r.clipWidth != null) clipEl.style.width = r.clipWidth;
            }
            if (detail && r) {
              detail.style.transform = r.detailTransform || '';
              if (r.detailWebkitTransform != null) {
                detail.style.webkitTransform = r.detailWebkitTransform;
              }
            }
            window.__tbBakeCropRestore = null;
            try {
              if (typeof applyDetailDisplayScale === 'function') {
                applyDetailDisplayScale();
              }
            } catch (_e) { /* ignore */ }
          });
          await clearBakeBandMarker(page);
        } catch (_eEnd) { /* ignore */ }
      } finally {
        await context.close();
      }
    }

    if (wantMains) {
      const { context, page } = await openConfirmPage(dprMains, 'mains');
      try {
        let mainKeys = Array.isArray(opts.mainKeys) ? opts.mainKeys : null;
        if (!mainKeys || !mainKeys.length) {
          mainKeys = await page.evaluate((id) => {
            if (
              window.__tbConfirmExport &&
              typeof window.__tbConfirmExport.listMainBakeKeys === 'function'
            ) {
              return window.__tbConfirmExport.listMainBakeKeys(id) || [];
            }
            return [0, 1, 2, 3, 4].map((k) => ({ kind: 'main', key: String(k) }));
          }, product);
        }

        for (const mk of mainKeys) {
          const mKind = mk.kind === 'main34' ? 'main34' : 'main';
          const key = String(mk.key);
          const prepared = await page.evaluate(
            ({ key: k, kind: kd }) => {
              if (
                !window.__tbConfirmExport ||
                typeof window.__tbConfirmExport.prepareMainBakeHost !== 'function'
              ) {
                return { ok: false, error: 'prepareMainBakeHost missing' };
              }
              return window.__tbConfirmExport.prepareMainBakeHost(k, kd);
            },
            { key, kind: mKind }
          );
          if (!prepared || !prepared.ok) {
            out.push({
              id: prepared && prepared.bid ? prepared.bid : product + '-m?-' + key,
              kind: mKind,
              ok: false,
              error: (prepared && prepared.error) || 'prepare-fail'
            });
            continue;
          }
          const hostSel = '[data-wysiwyg-main-host="' + prepared.hostId + '"]';
          await page.waitForSelector(hostSel, { timeout: 15000 });
          await page.waitForTimeout(200);
          const buf = await page.locator(hostSel).screenshot(shotOpts());
          await page.evaluate((hid) => {
            if (
              window.__tbConfirmExport &&
              typeof window.__tbConfirmExport.teardownMainBakeHost === 'function'
            ) {
              window.__tbConfirmExport.teardownMainBakeHost(hid);
            }
          }, prepared.hostId);

          const bid = sanitizeZoneId(prepared.bid);
          /* 主图官方 ≤20MB；高质量 JPG，不因主图体积提示拆详情区 */
          const written = await writeGuardedJpeg(dir, bid, buf, {
            surface: 'detail',
            maxBytes: 20 * 1024 * 1024,
            maxBandH: 100000,
            splitOnOver: false
          });
          const url =
            URL_PREFIX +
            '/' +
            encodeURIComponent(product) +
            '/detail/' +
            encodeURIComponent(written.fileName);
          out.push({
            id: bid,
            kind: mKind,
            key,
            fileName: written.fileName,
            url,
            bytes: written.bytes,
            quality: written.quality,
            width: written.width,
            height: written.height,
            overBytes: written.overBytes,
            overHeight: false,
            needSplit: false,
            maxBytes: written.maxBytes,
            sizeLabel: written.sizeLabel,
            via: 'main-host-shot',
            exportPx: { w: prepared.w, h: prepared.h }
          });
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  return {
    ok: true,
    product,
    kind,
    mode: 'per-zone-shot',
    zones: out
  };
}

module.exports = { bakeDetailWysiwyg, defaultPageUrl, ALLOWED, sanitizePid };
