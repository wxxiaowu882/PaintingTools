/**
 * 约画主品夹：从 export/custom/detail 按前缀分拣拷到 09约画/{主图/m1,主图/m34,详情}
 * （export 曾把主图也落在 detail 夹，按文件名分流）
 *
 *   node scripts/_qn-custom-refresh-local.js
 *   node scripts/_qn-custom-refresh-local.js --only=detail
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const repoRoot = path.resolve(qn.baRoot, '..', '..');
const exportDir = path.join(
  repoRoot,
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts',
  'export',
  'custom',
  'detail'
);
const localRoot = path.join(
  repoRoot,
  '自用工具文件_不部署',
  '设计方案确认',
  '淘宝各品切图',
  '09约画'
);

const JOBS = {
  m1: { dir: path.join(localRoot, '主图', 'm1'), re: /^custom-m1-\d+\.jpg$/i },
  m34: { dir: path.join(localRoot, '主图', 'm34'), re: /^custom-m34-\d+\.jpg$/i },
  detail: { dir: path.join(localRoot, '详情'), re: /^custom-z\d+[a-z]?\.jpg$/i }
};

function unlinkSafe(abs) {
  try {
    fs.unlinkSync(abs);
    return true;
  } catch (_e) {
    try {
      const bak = abs + '.del';
      fs.renameSync(abs, bak);
      fs.unlinkSync(bak);
      return true;
    } catch (e2) {
      console.error('[del-fail]', abs, e2.message);
      return false;
    }
  }
}

function main() {
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7) || 'all';
  if (!fs.existsSync(exportDir)) throw new Error('export-missing:' + exportDir);
  const all = fs.readdirSync(exportDir);
  const keys = only === 'all' ? Object.keys(JOBS) : [only];
  const report = {};
  for (const key of keys) {
    const job = JOBS[key];
    if (!job) throw new Error('unknown-only:' + key);
    fs.mkdirSync(job.dir, { recursive: true });
    const old = fs.readdirSync(job.dir).filter((f) => job.re.test(f));
    for (const f of fs.readdirSync(job.dir)) {
      if (job.re.test(f) || /^custom-/i.test(f)) unlinkSafe(path.join(job.dir, f));
    }
    const neu = all.filter((f) => job.re.test(f)).sort();
    if (!neu.length) throw new Error('export-empty-for:' + key);
    for (const f of neu) {
      fs.copyFileSync(path.join(exportDir, f), path.join(job.dir, f));
    }
    const now = fs.readdirSync(job.dir).filter((f) => job.re.test(f)).sort();
    report[key] = { cleared: old.length, copied: neu.length, now: now.length, files: now };
    if (now.length !== neu.length) throw new Error('copy-mismatch:' + key);
  }
  console.log(JSON.stringify(report, null, 2));
}

main();
