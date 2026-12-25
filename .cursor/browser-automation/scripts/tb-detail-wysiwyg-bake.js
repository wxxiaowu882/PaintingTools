/**
 * 详情确认页 · 真截（Playwright）落盘。
 * 先只允许 geo（静物写生室）：详情区 + 主图 1:1 / 3:4。
 * 对齐首页：逐块 locator.screenshot → PNG；勿 html2canvas。
 */
'use strict';

const fs = require('fs');
const path = require('path');

require('./_playwright-browsers-path');
const { chromium } = require('@playwright/test');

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

/** 试点品；展开前硬拦其它 pid */
const ALLOWED = new Set(['geo']);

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

/** 真截落盘：高质 JPG（体积远小于 PNG；删同 id 旧 png 避免 hydrate 捡糊/大图） */
const BAKE_JPEG_QUALITY = 95;

function writeJpeg(dir, id, buf) {
  const fileName = id + '.jpg';
  const abs = path.join(dir, fileName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(abs, buf);
  for (const legacy of [id + '.png', id + '.jpeg']) {
    const p = path.join(dir, legacy);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (_e) { /* ignore */ }
  }
  return { fileName, abs, bytes: buf.length };
}

function shotOpts() {
  return {
    type: 'jpeg',
    quality: BAKE_JPEG_QUALITY,
    animations: 'disabled',
    caret: 'hide'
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
   * 详情手机壳 CSS 宽 360 → 默认 dpr=4 → 出图宽 1440（对齐官方建议 ≥1440）。
   * 主图宿主已是 1440 逻辑像素，默认 1×。
   */
  const dprDetail = clampDpr(opts.dpr, 4, 5);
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
      /* 切带最高 1200，视口要够高才能整带 clip */
      viewport: { width: 1100, height: 1680 },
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

    const phoneBtn = page.getByRole('button', { name: '手机', exact: true }).first();
    if (await phoneBtn.count()) {
      await phoneBtn.click();
      await page.waitForTimeout(400);
    }

    if (mode === 'detail') {
      const previewBtn = page.locator(
        'button:has-text("预览详情"), #btnPreviewDetail'
      );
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
        const twin = document.getElementById('bakeTwinPhone');
        if (twin) twin.style.visibility = 'hidden';
        document.querySelectorAll('.edit-hit,.mb-chrome,.mb-add,.draft-badge').forEach((el) => {
          el.style.visibility = 'hidden';
        });
      });
    } else {
      /* mains：若 URL/状态误进了预览，先退出 */
      const inPreview = await page.evaluate(() =>
        document.body.classList.contains('preview-detail')
      );
      if (inPreview) {
        const exitBtn = page.getByRole('button', { name: /退出预览/ }).first();
        if (await exitBtn.count()) {
          await exitBtn.click();
          await page.waitForTimeout(800);
        } else {
          await page.evaluate(() => {
            document.body.classList.remove('preview-detail');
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

  /** 把详情切带滚进视口，返回 page.screenshot 可用的 clip（CSS 像素） */
  async function clipDetailBand(page, product, zid) {
    return page.evaluate(
      ({ pid, id }) => {
        const detail = document.querySelector('#detailFrame .detail');
        if (!detail) return { ok: false, error: 'no-detail' };
        const list =
          (window.__tbConfirmExport &&
            window.__tbConfirmExport.listDetailZones &&
            window.__tbConfirmExport.listDetailZones(pid)) ||
          [];
        const z = list.find((x) => x && x.id === id);
        if (!z) return { ok: false, error: 'no-zone-meta' };
        const bandTop = Math.max(0, Math.round(Number(z.bandTop) || 0));
        const bandH = Math.max(1, Math.round(Number(z.bandH) || 1));

        const scrollDeltaTo = (targetTop) => {
          const dr = detail.getBoundingClientRect();
          const want = dr.top + bandTop;
          const delta = want - targetTop;
          if (Math.abs(delta) < 1) return;
          let el = detail.parentElement;
          let scrolled = false;
          while (el && el !== document.body) {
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

        /* 带顶贴近视口上方留白，保证整带落在视口内 */
        const pad = 72;
        scrollDeltaTo(pad);
        /* 再校正一次（嵌套滚动常见） */
        scrollDeltaTo(pad);

        const dr2 = detail.getBoundingClientRect();
        const x = Math.round(dr2.left);
        const y = Math.round(dr2.top + bandTop);
        const width = Math.max(1, Math.round(dr2.width));
        const height = bandH;
        const vh = window.innerHeight || 800;
        const vw = window.innerWidth || 1100;
        if (y < 0 || y + height > vh + 2 || x < 0 || x + width > vw + 2) {
          return {
            ok: false,
            error: 'clip-out-of-viewport',
            x,
            y,
            width,
            height,
            vh,
            vw
          };
        }
        return { ok: true, x, y, width, height, bandTop, bandH };
      },
      { pid: product, id: zid }
    );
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

          let clip = await clipDetailBand(page, product, zid);
          if (!clip || !clip.ok) {
            /* 回退：截区内 DOM（可能缺切带留白，但优于全黑） */
            const sel =
              '#detailFrame .detail [data-bake-id="' + zid + '"]';
            const loc = page.locator(sel).first();
            if (!(await loc.count())) {
              out.push({
                id: zid,
                ok: false,
                error: (clip && clip.error) || 'missing-dom'
              });
              continue;
            }
            await loc.scrollIntoViewIfNeeded();
            await page.waitForTimeout(120);
            const bufFb = await loc.screenshot(shotOpts());
            const writtenFb = writeJpeg(dir, zid, bufFb);
            out.push({
              id: zid,
              kind: 'detail',
              fileName: writtenFb.fileName,
              url:
                URL_PREFIX +
                '/' +
                encodeURIComponent(product) +
                '/detail/' +
                encodeURIComponent(writtenFb.fileName),
              bytes: writtenFb.bytes,
              via: 'per-el-fallback',
              warn: clip && clip.error
            });
            continue;
          }

          await page.waitForTimeout(80);
          const buf = await page.screenshot({
            ...shotOpts(),
            clip: {
              x: clip.x,
              y: clip.y,
              width: clip.width,
              height: clip.height
            }
          });
          const written = writeJpeg(dir, zid, buf);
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
            via: 'band-clip-shot',
            clip: {
              w: clip.width,
              h: clip.height,
              bandTop: clip.bandTop,
              bandH: clip.bandH
            }
          });
        }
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
          const written = writeJpeg(dir, bid, buf);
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

module.exports = { bakeDetailWysiwyg, defaultPageUrl, ALLOWED };
