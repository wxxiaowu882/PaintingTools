/**
 * 详情确认页 · 真截（Playwright）落盘。
 * 允许 geo / port / jie / se / mu / vb / vp / pro / custom / customDep：详情区 + 主图 1:1 / 3:4。
 * 详情主路径：裁窗 + page.screenshot(clip 浮点坐标) → PNG；勿 html2canvas。
 * 禁止对 .detail-design-clip 用 element.screenshot（会系统多 1px 近黑顶行）。
 * 超高拆段：整族分块截取（块间重叠丢弃）再 sharp 切开 → 接缝与自然邻行同级，禁止各段独立截再硬拼。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

require('./_playwright-browsers-path');
const { chromium } = require('@playwright/test');
const {
  DETAIL,
  encodeHighQualityJpegWithinLimit,
  writeJpegFile,
  formatBytes
} = require('./tb-bake-limits');

/** 裁窗过扫（上下各留余量，截后 extract 回 bandH） */
const CROP_OVERSCAN = 2;
/** 拆段族过长时分块上限（须小于真截视口高） */
const CROP_CHUNK_MAX = 1800;
/** 分块重叠：拼接时丢掉下一块的重叠行，避免块间接缝 */
const CROP_CHUNK_OVERLAP = 24;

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

/** 详情切区并发页数：默认 2，最大 3（每页独立真截，避免同页裁窗互抢） */
function detailBakeConcurrency() {
  const n = Number(process.env.TB_DETAIL_BAKE_CONCURRENCY);
  if (Number.isFinite(n) && n >= 1) return Math.min(3, Math.max(1, Math.floor(n)));
  return 2;
}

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

  /* 真实进度：按已完成切区/主图计数；供页面轮询，勿用假脉动条 */
  let progDone = 0;
  let progTotal = 0;
  const emitProgress = (patch) => {
    if (typeof opts.onProgress !== 'function') return;
    const total = Math.max(1, progTotal || Number(patch && patch.total) || 1);
    const done = Math.max(0, progDone);
    const pct = Math.max(
      0,
      Math.min(99, Math.round((100 * done) / total))
    );
    try {
      opts.onProgress(
        Object.assign(
          {
            phase: 'running',
            done,
            total,
            pct,
            current: '',
            message: ''
          },
          patch || {},
          {
            done: patch && patch.done != null ? patch.done : done,
            total: patch && patch.total != null ? patch.total : total,
            pct:
              patch && patch.pct != null
                ? patch.pct
                : patch && patch.done != null && patch.total != null
                  ? Math.max(
                      0,
                      Math.min(
                        99,
                        Math.round((100 * Number(patch.done)) / Math.max(1, Number(patch.total)))
                      )
                    )
                  : pct
          }
        )
      );
    } catch (_eProg) { /* ignore */ }
  };

  emitProgress({
    phase: 'launch',
    done: 0,
    total: 1,
    pct: 1,
    message: '正在启动真截浏览器…'
  });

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
        /* 硬用计划 bandH，禁止 Math.round(rect.height) 把 2880 抬成 2881 */
        const height = Math.max(1, bandH);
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
      const concurrency = detailBakeConcurrency();
      emitProgress({
        phase: 'open-detail',
        message:
          '另开真截浏览器进预览（不是你眼前这页）· 并发 ' +
          concurrency +
          ' 路…',
        pct: 2
      });
      const sessions = [];
      sessions.push(await openConfirmPage(dprDetail, 'detail'));
      try {
        let zoneIds = Array.isArray(opts.zoneIds)
          ? opts.zoneIds.map(sanitizeZoneId).filter(Boolean)
          : null;
        if (!zoneIds || !zoneIds.length) {
          zoneIds = await sessions[0].page.evaluate((id) => {
            const list = window.__tbConfirmExport.listDetailZones(id) || [];
            return list.map((z) => z.id).filter(Boolean);
          }, product);
        }

        /* 总数先按详情区；主图段再补上条数 */
        progTotal = zoneIds.length + (wantMains ? 10 : 0);
        progDone = 0;
        emitProgress({
          phase: 'detail',
          done: 0,
          total: progTotal,
          message:
            '详情切区 0/' +
            zoneIds.length +
            ' · 并发' +
            concurrency +
            (wantMains ? '（主图稍后）' : '')
        });

        async function remeasureDetailBands(page) {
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
        }

        await remeasureDetailBands(sessions[0].page);

        /* 额外真截页并行打开（每页独立裁窗，才能真并发） */
        if (concurrency > 1 && zoneIds.length > 1) {
          const extra = await Promise.all(
            Array.from({ length: concurrency - 1 }, () =>
              openConfirmPage(dprDetail, 'detail')
            )
          );
          for (let ei = 0; ei < extra.length; ei++) {
            sessions.push(extra[ei]);
            await remeasureDetailBands(extra[ei].page);
          }
        }

        async function restoreDetailCrop(page) {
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
        }

        async function listZoneMetas(page) {
          return page.evaluate(
            ({ pid, maxBandH }) => {
              const list =
                (window.__tbConfirmExport &&
                  window.__tbConfirmExport.listDetailZones &&
                  window.__tbConfirmExport.listDetailZones(pid)) ||
                [];
              const cap = Math.max(1, Number(maxBandH) || 2880);
              return list.map((z) => {
                const bandH = Math.max(1, Math.round(Number(z.bandH) || 1));
                return {
                  id: z.id,
                  bandTop: Math.max(0, Math.round(Number(z.bandTop) || 0)),
                  /* 与官方高/宽≤2 对齐；禁止把 2881 带进真截 */
                  bandH: Math.min(cap, bandH),
                  splitIdx: Math.max(0, Math.floor(Number(z.splitIdx) || 0)),
                  splitBase: z.splitBase ? String(z.splitBase) : ''
                };
              });
            },
            { pid: product, maxBandH: DETAIL.maxBandH }
          );
        }

        /**
         * 准备裁窗。y/x 保持浮点（Math.round(y) 会把底行内容截错）。
         * 每次先 rAF 双帧，避免 transform 首帧脏光栅。
         */
        async function prepareCropWindow(page, top, shotH) {
          return page.evaluate(
            ({ top, shotH, boost }) => {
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
              clipEl.style.height = Math.max(1, shotH) + 'px';
              if (!clipEl.style.width) {
                clipEl.style.width =
                  Math.round(clipEl.getBoundingClientRect().width || 1440) + 'px';
              }
              const ty = -Math.max(0, Math.round(Number(top) || 0));
              detail.style.transform =
                'matrix(' + b + ', 0, 0, ' + b + ', 0, ' + ty + ')';
              detail.style.transformOrigin = 'top left';
              try {
                clipEl.scrollIntoView({ block: 'start', inline: 'nearest' });
              } catch (_e) { /* ignore */ }
              return new Promise((resolve) => {
                requestAnimationFrame(() => {
                  requestAnimationFrame(() => {
                    const br = clipEl.getBoundingClientRect();
                    resolve({
                      ok: true,
                      x: br.x,
                      y: br.y,
                      w: Math.round(br.width),
                      h: br.height
                    });
                  });
                });
              });
            },
            { top, shotH, boost: 4 }
          );
        }

        async function screenshotClip(page, prep, height) {
          return page.screenshot({
            ...shotOpts(),
            clip: {
              x: prep.x,
              y: prep.y,
              width: Math.max(1, prep.w),
              height: Math.max(1, height)
            }
          });
        }

        /** 单段：过扫 + 浮点 clip + 丢弃首帧预热，再 extract 回 bandH */
        async function captureBandPng(page, bandTop, bandH) {
          await restoreDetailCrop(page);
          const shotH = bandH + CROP_OVERSCAN;
          let prep = await prepareCropWindow(page, bandTop, shotH);
          if (!prep || !prep.ok) throw new Error((prep && prep.error) || 'crop-prepare-fail');
          /* 预热：首帧裁窗光栅常脏（底行会错成亮条），丢弃后再截 */
          await screenshotClip(page, prep, Math.min(48, shotH));
          prep = await prepareCropWindow(page, bandTop, shotH);
          if (!prep || !prep.ok) throw new Error((prep && prep.error) || 'crop-prepare-fail-2');
          const raw = await screenshotClip(page, prep, shotH);
          const meta = await sharp(raw).metadata();
          const w = Math.max(1, Number(meta.width) || prep.w || 1440);
          const gotH = Math.max(0, Number(meta.height) || 0);
          if (gotH < bandH + 1) {
            throw new Error('crop-short want~' + shotH + ' got=' + gotH);
          }
          const topPad = 1;
          return sharp(raw)
            .extract({ left: 0, top: topPad, width: w, height: bandH })
            .png()
            .toBuffer();
        }

        /**
         * 连续区间：分块截取，块间 OVERLAP 行在拼接时丢掉下一块的重叠部分。
         * 拆段 a/b/c 必须走这条，再 sharp 切开——各段独立截再拼会在接缝出现亮度断层细线。
         */
        async function captureRangePng(page, top0, totalH) {
          const parts = [];
          let y = 0;
          while (y < totalH) {
            const h = Math.min(CROP_CHUNK_MAX, totalH - y);
            const bleed = y > 0 ? CROP_CHUNK_OVERLAP : 0;
            const shootTop = top0 + y - bleed;
            const shootH = h + bleed + CROP_OVERSCAN;
            await restoreDetailCrop(page);
            let prep = await prepareCropWindow(page, shootTop, shootH);
            if (!prep || !prep.ok) throw new Error((prep && prep.error) || 'range-prepare-fail');
            await screenshotClip(page, prep, Math.min(48, shootH));
            prep = await prepareCropWindow(page, shootTop, shootH);
            if (!prep || !prep.ok) throw new Error((prep && prep.error) || 'range-prepare-fail-2');
            const raw = await screenshotClip(page, prep, shootH);
            const meta = await sharp(raw).metadata();
            const w = Math.max(1, Number(meta.width) || prep.w || 1440);
            const gotH = Math.max(0, Number(meta.height) || 0);
            if (gotH < h + bleed + 1) {
              throw new Error(
                'range-chunk-short y=' + y + ' want~' + shootH + ' got=' + gotH
              );
            }
            /* 丢掉过扫顶 1px，再丢掉与上块重叠的 bleed 行 */
            const extractTop = 1 + bleed;
            const piece = await sharp(raw)
              .extract({ left: 0, top: extractTop, width: w, height: h })
              .png()
              .toBuffer();
            parts.push(piece);
            y += h;
          }
          if (parts.length === 1) return parts[0];
          const metas = await Promise.all(parts.map((p) => sharp(p).metadata()));
          const w = Math.max(1, Number(metas[0].width) || 1440);
          const H = metas.reduce((s, m) => s + Math.max(0, Number(m.height) || 0), 0);
          const raws = await Promise.all(
            parts.map((p) => sharp(p).ensureAlpha().raw().toBuffer())
          );
          const ch = 4;
          const outBuf = Buffer.alloc(w * H * ch);
          let off = 0;
          for (let i = 0; i < raws.length; i++) {
            raws[i].copy(outBuf, off);
            off += w * Math.max(0, Number(metas[i].height) || 0) * ch;
          }
          return sharp(outBuf, {
            raw: { width: w, height: H, channels: ch }
          })
            .png()
            .toBuffer();
        }

        async function writeZonePng(zid, buf, via, clipInfo) {
          /* 落盘前钳高：计划 2880 时截图像素偶发 2881（全品实踩），超官方高/宽≤2 */
          let safeBuf = buf;
          try {
            const meta = await sharp(buf).metadata();
            const w = Math.max(1, Number(meta.width) || 1440);
            const h = Math.max(0, Number(meta.height) || 0);
            const maxH = Math.min(DETAIL.maxBandH, Math.floor(w * 2));
            if (h > maxH) {
              console.warn('[bake] clamp-overheight', zid, w + 'x' + h, '->', w + 'x' + maxH, via || '');
              safeBuf = await sharp(buf)
                .extract({ left: 0, top: 0, width: w, height: maxH })
                .png()
                .toBuffer();
            }
          } catch (eClamp) {
            console.warn('[bake] clamp-skip', zid, eClamp && eClamp.message);
          }
          const written = await writeGuardedJpeg(dir, zid, safeBuf, {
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
          progDone += 1;
          emitProgress({
            phase: 'detail',
            current: zid,
            done: progDone,
            total: progTotal,
            message:
              '详情切区已完成 ' +
              progDone +
              '/' +
              zoneIds.length +
              ' · ' +
              zid
          });
        }

        /** 按 splitBase 组作业：拆段族一次连截再切开；普通区单截 */
        const allMetas = await listZoneMetas(sessions[0].page);
        const metaById = new Map(allMetas.map((z) => [z.id, z]));
        const jobs = [];
        const seen = new Set();
        for (let i = 0; i < zoneIds.length; i++) {
          const id = zoneIds[i];
          if (seen.has(id)) continue;
          const z = metaById.get(id);
          if (!z) {
            jobs.push({ type: 'missing', id });
            seen.add(id);
            continue;
          }
          if (z.splitBase) {
            const family = allMetas
              .filter((x) => x.splitBase === z.splitBase)
              .sort((p, q) => p.splitIdx - q.splitIdx || p.bandTop - q.bandTop);
            family.forEach((f) => seen.add(f.id));
            jobs.push({ type: 'split', zones: family });
          } else {
            seen.add(id);
            jobs.push({ type: 'single', zones: [z] });
          }
        }
        /* 拆段会连带写出同族未点名的段，进度总数跟实际写出条数对齐 */
        const jobZoneCount = jobs.reduce(
          (s, j) => s + (j.zones ? j.zones.length : 1),
          0
        );
        progTotal = jobZoneCount + (wantMains ? 10 : 0);

        let jobCursor = 0;
        async function shootDetailJob(page, job, jobIndex) {
          if (job.type === 'missing') {
            out.push({ id: job.id, ok: false, error: 'no-zone-meta' });
            progDone += 1;
            return;
          }
          const label = job.zones.map((z) => z.id).join(',');
          emitProgress({
            phase: 'detail',
            current: job.zones[0].id,
            message:
              '详情切区作业 ' +
              (jobIndex + 1) +
              '/' +
              jobs.length +
              ' · ' +
              label,
            done: progDone,
            total: progTotal
          });

          /* 等图 */
          await page.evaluate(async (ids) => {
            const root = document.querySelector('#detailFrame .detail');
            if (!root) return;
            const imgs = Array.from(root.querySelectorAll('img'));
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
          }, job.zones.map((z) => z.id));

          if (job.type === 'split' && job.zones.length > 1) {
            const top0 = job.zones[0].bandTop;
            const totalH = job.zones.reduce((s, z) => s + z.bandH, 0);
            const full = await captureRangePng(page, top0, totalH);
            const fullMeta = await sharp(full).metadata();
            const fw = Math.max(1, Number(fullMeta.width) || 1440);
            const fh = Math.max(0, Number(fullMeta.height) || 0);
            if (fh < totalH) {
              throw new Error(
                'split-range-short want=' + totalH + ' got=' + fh + ' · ' + label
              );
            }
            let offset = 0;
            for (let si = 0; si < job.zones.length; si++) {
              const z = job.zones[si];
              const part = await sharp(full)
                .extract({ left: 0, top: offset, width: fw, height: z.bandH })
                .png()
                .toBuffer();
              await writeZonePng(z.id, part, 'split-range-slice', {
                w: fw,
                h: z.bandH,
                bandTop: z.bandTop,
                bandH: z.bandH,
                splitBase: z.splitBase,
                rangeTop: top0,
                rangeH: totalH
              });
              offset += z.bandH;
            }
            return;
          }

          const z = job.zones[0];
          try {
            const buf = await captureBandPng(page, z.bandTop, z.bandH);
            await writeZonePng(z.id, buf, 'clip-crop-overscan', {
              w: 1440,
              h: z.bandH,
              bandTop: z.bandTop,
              bandH: z.bandH
            });
          } catch (eCap) {
            console.warn('[bake] overscan fail', z.id, eCap && eCap.message);
            /* 回退：旧 band-clip / per-el（无拆段时仍可用） */
            let clip = await clipDetailBand(page, product, z.id);
            let buf = null;
            let via = '';
            let clipInfo = null;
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
            }
            if (!buf) {
              const sel = '#detailFrame .detail [data-bake-id="' + z.id + '"]';
              const loc = page.locator(sel).first();
              if (!(await loc.count())) {
                out.push({
                  id: z.id,
                  ok: false,
                  error: (eCap && eCap.message) || 'missing-dom'
                });
                progDone += 1;
                return;
              }
              await loc.scrollIntoViewIfNeeded();
              await page.waitForTimeout(120);
              buf = await loc.screenshot(shotOpts());
              via = 'per-el-fallback';
            }
            await writeZonePng(z.id, buf, via, clipInfo);
          }
        }

        async function detailWorker(session) {
          const page = session.page;
          while (true) {
            const ji = jobCursor++;
            if (ji >= jobs.length) break;
            const job = jobs[ji];
            try {
              await shootDetailJob(page, job, ji);
            } catch (eZone) {
              const ids = (job.zones || [{ id: job.id }]).map((z) => z.id);
              console.warn('[bake] job fail', ids.join(','), eZone && eZone.message);
              for (let k = 0; k < ids.length; k++) {
                if (out.some((row) => row && row.id === ids[k])) continue;
                out.push({
                  id: ids[k],
                  ok: false,
                  error: (eZone && eZone.message) || String(eZone)
                });
                progDone += 1;
              }
              emitProgress({
                phase: 'detail',
                current: ids[0],
                done: progDone,
                total: progTotal,
                message:
                  '详情切区异常 ' +
                  progDone +
                  '/' +
                  zoneIds.length +
                  ' · ' +
                  ids.join(',')
              });
            }
          }
          await restoreDetailCrop(page);
        }

        await Promise.all(sessions.map((s) => detailWorker(s)));
      } finally {
        for (let si = 0; si < sessions.length; si++) {
          try {
            await sessions[si].context.close();
          } catch (_eClose) { /* ignore */ }
        }
      }
    }

    if (wantMains) {
      emitProgress({
        phase: 'open-mains',
        message: '另开真截浏览器进主图编辑（不是你眼前这页）…',
        done: progDone,
        total: Math.max(progTotal, progDone + 1)
      });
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

        /* 用真实主图张数修正总数（去掉先前占位 10） */
        const detailDone = wantDetail ? progDone : 0;
        progTotal = detailDone + mainKeys.length;
        if (!wantDetail) {
          progDone = 0;
          progTotal = mainKeys.length;
        }
        emitProgress({
          phase: 'mains',
          done: progDone,
          total: progTotal,
          message: '主图 0/' + mainKeys.length
        });

        for (let mi = 0; mi < mainKeys.length; mi++) {
          const mk = mainKeys[mi];
          const mKind = mk.kind === 'main34' ? 'main34' : 'main';
          const key = String(mk.key);
          emitProgress({
            phase: 'mains',
            current: mKind + '-' + key,
            done: progDone,
            total: progTotal,
            message:
              '主图 ' +
              (mi + 1) +
              '/' +
              mainKeys.length +
              ' · ' +
              mKind +
              ' #' +
              key
          });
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
            progDone += 1;
            emitProgress({
              phase: 'mains',
              done: progDone,
              total: progTotal,
              message: '主图失败 ' + progDone + '/' + progTotal
            });
            continue;
          }
          const hostSel = '[data-wysiwyg-main-host="' + prepared.hostId + '"]';
          try {
            /*
             * 用 attached 而非 visible：超大 fixed 宿主偶发「日志已 visible 仍等可见超时」。
             * 单张失败不拖垮整单，便于断点后续烤。
             */
            await page.waitForSelector(hostSel, {
              state: 'attached',
              timeout: 60000
            });
            await page.waitForTimeout(200);
            const buf = await page.locator(hostSel).first().screenshot(shotOpts());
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
            progDone += 1;
            emitProgress({
              phase: 'mains',
              current: bid,
              done: progDone,
              total: progTotal,
              message:
                '主图已完成 ' +
                (mi + 1) +
                '/' +
                mainKeys.length +
                ' · ' +
                bid
            });
          } catch (eMain) {
            console.warn(
              '[bake] main fail',
              mKind,
              key,
              eMain && eMain.message
            );
            try {
              await page.evaluate((hid) => {
                if (
                  window.__tbConfirmExport &&
                  typeof window.__tbConfirmExport.teardownMainBakeHost ===
                    'function'
                ) {
                  window.__tbConfirmExport.teardownMainBakeHost(hid);
                }
              }, prepared.hostId);
            } catch (_eTd) { /* ignore */ }
            out.push({
              id: prepared.bid || product + '-m-' + key,
              kind: mKind,
              key,
              ok: false,
              error: (eMain && eMain.message) || String(eMain)
            });
            progDone += 1;
            emitProgress({
              phase: 'mains',
              done: progDone,
              total: progTotal,
              message:
                '主图失败 ' +
                (mi + 1) +
                '/' +
                mainKeys.length +
                ' · ' +
                ((eMain && eMain.message) || 'error')
            });
          }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  emitProgress({
    phase: 'done',
    done: progTotal || progDone,
    total: progTotal || progDone || 1,
    pct: 100,
    message: '真截完成，正在回写对照…'
  });

  return {
    ok: true,
    product,
    kind,
    mode: 'per-zone-shot',
    zones: out
  };
}

module.exports = { bakeDetailWysiwyg, defaultPageUrl, ALLOWED, sanitizePid };
