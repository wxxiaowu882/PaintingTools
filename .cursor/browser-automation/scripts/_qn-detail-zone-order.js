/**
 * 详情装图权威顺序：确认页切带 bandTop（视觉序），不是文件名数字序。
 *
 * 硬教训（jie 2026-12-29）：z021 视觉上在 z018 与 z019a 之间，
 * 按文件名排序会变成 …019a → 019b → 020 → 021，重要说明跑到开场/中段图前面。
 *
 * 用法：
 *   const order = require('./_qn-detail-zone-order');
 *   const zones = await order.resolveFillList({ product:'jie', detailDir, prefix:'jie' });
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const qn = require('./_qn-cdp');

function visualOrderPath(product) {
  return path.join(qn.productRunsDir(product), 'detail-zone-visual-order.json');
}

function loadVisualOrder(product) {
  const p = visualOrderPath(product);
  if (!fs.existsSync(p)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const order = Array.isArray(j.order) ? j.order.filter(Boolean) : [];
    if (!order.length) return null;
    return { path: p, at: j.at || null, source: j.source || 'file', order };
  } catch (_e) {
    return null;
  }
}

/**
 * 本地可装清单（宽 1440；同号有 a/b/c 则不装裸号），默认数字序（仅作兜底）。
 */
async function listLocalZones(detailDir, prefix) {
  const re = new RegExp('^' + prefix + '-z(\\d+)([a-z]?)\\.jpg$', 'i');
  const files = fs.readdirSync(detailDir).filter((f) => re.test(f));
  const byBase = new Map();
  for (const f of files) {
    const meta = await sharp(path.join(detailDir, f)).metadata();
    const m = f.match(re);
    const base = m[1];
    const suf = m[2] || '';
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push({ f, w: meta.width || 0, suf });
  }
  const keep = [];
  for (const base of [...byBase.keys()].sort((a, b) => +a - +b)) {
    const list = byBase.get(base).filter((x) => x.w === 1440);
    const withSuf = list.filter((x) => x.suf);
    const chosen = withSuf.length ? withSuf : list.filter((x) => !x.suf);
    for (const x of chosen) keep.push(x.f);
  }
  return keep.sort((a, b) => {
    const pa = a.match(re);
    const pb = b.match(re);
    const na = parseInt(pa[1], 10);
    const nb = parseInt(pb[1], 10);
    if (na !== nb) return na - nb;
    return (pa[2] || '').localeCompare(pb[2] || '');
  });
}

/**
 * 用视觉序重排本地清单；视觉序缺的本地文件 append 并报警；视觉有但本地无 → 列入 missing。
 */
function applyVisualOrder(localZones, visualOrder) {
  const set = new Set(localZones);
  const ordered = [];
  const missingInLocal = [];
  for (const name of visualOrder) {
    if (set.has(name)) {
      ordered.push(name);
      set.delete(name);
    } else {
      missingInLocal.push(name);
    }
  }
  const orphanLocal = [...set];
  // 孤儿（视觉序未收录）禁止默默尾插——会重演 geo 漏张尾插事故
  return { ordered, missingInLocal, orphanLocal };
}

async function resolveFillList({ product, detailDir, prefix, requireVisual = true }) {
  const local = await listLocalZones(detailDir, prefix);
  const vis = loadVisualOrder(product);
  if (!vis) {
    if (requireVisual) {
      throw new Error(
        'missing-visual-order:' +
          visualOrderPath(product) +
          ' — 先跑 node scripts/_qn-list-detail-zone-order.js --product=' +
          product +
          ' --slot=main'
      );
    }
    console.warn('[WARN] no visual order; falling back to filename sort — 易错序');
    return { zones: local, source: 'filename-sort', visualPath: null, orphanLocal: [], missingInLocal: [] };
  }
  const { ordered, missingInLocal, orphanLocal } = applyVisualOrder(local, vis.order);
  if (missingInLocal.length) {
    throw new Error('visual-zones-missing-locally:' + missingInLocal.join(','));
  }
  if (orphanLocal.length) {
    throw new Error(
      'local-zones-not-in-visual-order:' +
        orphanLocal.join(',') +
        ' — 禁止尾插；更新视觉序或移出品夹'
    );
  }
  // 与纯数字序不同则必须用视觉序
  const numeric = local.slice().sort((a, b) => {
    const re = new RegExp('^' + prefix + '-z(\\d+)([a-z]?)\\.jpg$', 'i');
    const pa = a.match(re);
    const pb = b.match(re);
    const na = parseInt(pa[1], 10);
    const nb = parseInt(pb[1], 10);
    if (na !== nb) return na - nb;
    return (pa[2] || '').localeCompare(pb[2] || '');
  });
  const differs = ordered.join(',') !== numeric.join(',');
  if (differs) {
    console.warn('[order] visual ≠ filename-sort — 采用视觉序（防 z021 掉到 z020 后）');
  }
  return {
    zones: ordered,
    source: 'bandTop-visual',
    visualPath: vis.path,
    visualAt: vis.at,
    differsFromFilenameSort: differs,
    orphanLocal,
    missingInLocal
  };
}

module.exports = {
  visualOrderPath,
  loadVisualOrder,
  listLocalZones,
  applyVisualOrder,
  resolveFillList
};
