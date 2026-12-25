/**
 * 字距改后：重烤 geo/port/jie（详情+主图）并拷入「淘宝各品切图」对应夹。
 * 走主稿 hydrate（无 ?slot=qa）；只写 export JPG + 品夹，不往主稿塞探针。
 *
 *   node .cursor/browser-automation/scripts/_rebake-and-copy-geo-port-jie.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { bakeDetailWysiwyg } = require('./tb-detail-wysiwyg-bake');

const ROOT = path.resolve(__dirname, '../../..');
const EXPORT = path.join(ROOT, '自用工具文件_不部署/设计方案确认/drafts/export');
const CATALOG = path.join(ROOT, '自用工具文件_不部署/设计方案确认/淘宝各品切图');

const JOBS = [
  { pid: 'geo', folder: '01静物写生室', re: { m1: /^geo-m1-\d+\.jpg$/i, m34: /^geo-m34-\d+\.jpg$/i, z: /^geo-z\d+[a-z]?\.jpg$/i } },
  { pid: 'port', folder: '02肖像写生室', re: { m1: /^port-m1-\d+\.jpg$/i, m34: /^port-m34-\d+\.jpg$/i, z: /^port-z\d+[a-z]?\.jpg$/i } },
  { pid: 'jie', folder: '03晓阶', re: { m1: /^jie-m1-\d+\.jpg$/i, m34: /^jie-m34-\d+\.jpg$/i, z: /^jie-z\d+[a-z]?\.jpg$/i } },
];

function copyProduct(job) {
  const srcDetail = path.join(EXPORT, job.pid, 'detail');
  if (!fs.existsSync(srcDetail)) throw new Error('missing export: ' + srcDetail);
  const destRoot = path.join(CATALOG, job.folder);
  const destM1 = path.join(destRoot, '主图', 'm1');
  const destM34 = path.join(destRoot, '主图', 'm34');
  const destDetail = path.join(destRoot, '详情');
  for (const d of [destM1, destM34, destDetail]) fs.mkdirSync(d, { recursive: true });

  const counts = { m1: 0, m34: 0, z: 0, meta: 0, skipped: [] };
  for (const name of fs.readdirSync(srcDetail)) {
    let dest = null;
    let bucket = null;
    if (job.re.m1.test(name)) {
      dest = destM1;
      bucket = 'm1';
    } else if (job.re.m34.test(name)) {
      dest = destM34;
      bucket = 'm34';
    } else if (job.re.z.test(name)) {
      dest = destDetail;
      bucket = 'z';
    } else if (name === 'manifest.json' || name === 'sequence.json') {
      dest = destDetail;
      bucket = 'meta';
    } else {
      counts.skipped.push(name);
      continue;
    }
    fs.copyFileSync(path.join(srcDetail, name), path.join(dest, name));
    counts[bucket] += 1;
  }
  return { folder: job.folder, counts, files: {
    m1: fs.readdirSync(destM1),
    m34: fs.readdirSync(destM34),
    detail: fs.readdirSync(destDetail),
  }};
}

(async () => {
  const report = { baked: [], copied: [] };
  for (const job of JOBS) {
    console.log('[rebake]', job.pid, 'start');
    const t0 = Date.now();
    try {
      const res = await bakeDetailWysiwyg({
        product: job.pid,
        kind: 'all',
        dpr: 1,
        /* 不带 slot → 确认页读磁盘主稿 */
        port: 18080,
      });
      const zones = (res && res.zones) || [];
      const okN = zones.filter((z) => z && z.ok !== false && z.bytes > 0).length;
      const mains = zones.filter((z) => /-m1-\d+$/.test(z.id) || /-m34-\d+$/.test(z.id)).length;
      const detail = zones.filter((z) => /^[a-z]+-z/i.test(z.id)).length;
      report.baked.push({
        pid: job.pid,
        ok: !!(res && res.ok),
        ms: Date.now() - t0,
        zones: zones.length,
        okN,
        mains,
        detail,
      });
      console.log('[rebake]', job.pid, 'done', { okN, mains, detail, ms: Date.now() - t0 });
    } catch (e) {
      report.baked.push({ pid: job.pid, ok: false, error: String(e && e.message ? e.message : e) });
      console.error('[rebake]', job.pid, 'FAIL', e);
      process.exitCode = 2;
    }
  }

  for (const job of JOBS) {
    try {
      const c = copyProduct(job);
      report.copied.push(c);
      console.log('[copy]', job.pid, c.counts);
    } catch (e) {
      report.copied.push({ folder: job.folder, ok: false, error: String(e && e.message ? e.message : e) });
      console.error('[copy]', job.pid, 'FAIL', e);
      process.exitCode = 2;
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (process.exitCode && process.exitCode !== 0) process.exit(process.exitCode);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
