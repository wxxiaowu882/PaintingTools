/**
 * port 详情切图：清空品夹详情 → 从 drafts/export/port/detail 整夹拷贝
 * （重装前本地半步；淘宝侧用 upload-safe --clear）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const qn = require('./_qn-cdp');

const repoRoot = path.resolve(qn.baRoot, '..', '..');
const exportDir = path.join(repoRoot, '自用工具文件_不部署', '设计方案确认', 'drafts', 'export', 'port', 'detail');
const localDir = path.join(repoRoot, '自用工具文件_不部署', '设计方案确认', '淘宝各品切图', '02肖像写生室', '详情');

function listJpg(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^port-z\d+[a-z]?\.jpg$/i.test(f)).sort();
}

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
  fs.mkdirSync(localDir, { recursive: true });
  const old = listJpg(localDir);
  // 也清残留 .del / 非清单杂文件名里带 port-z 的
  for (const f of fs.readdirSync(localDir)) {
    if (/^port-z/i.test(f)) unlinkSafe(path.join(localDir, f));
  }
  const neu = listJpg(exportDir);
  if (!neu.length) throw new Error('export-empty:' + exportDir);
  for (const f of neu) {
    fs.copyFileSync(path.join(exportDir, f), path.join(localDir, f));
  }
  const after = listJpg(localDir);
  console.log(JSON.stringify({ cleared: old.length, copied: neu.length, now: after.length, files: after }, null, 2));
  if (after.length !== neu.length) process.exit(2);
}

main();
