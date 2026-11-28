/**
 * 重命名 1209～1212 文件名 + 课内 name，并刷新 detail 副题。
 * 用法：node .cursor/browser-automation/scripts/rename-perspective-1209-1212.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = path.resolve(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');

const MAP = {
  '1209': {
    name: '【透视】装进盒子',
    detailTitle: '装进盒子',
    keepDetailBody: true
  },
  '1210': {
    name: '【透视】综合解析例1',
    detailTitle: '综合解析例1',
    keepDetailBody: true
  },
  '1211': {
    name: '【透视】综合解析例2',
    detailTitle: '综合解析例2',
    keepDetailBody: true
  },
  '1212': {
    name: '【透视】综合解析例3',
    detailTitle: '综合解析例3',
    keepDetailBody: true
  }
};

function findUid(uid) {
  const f = fs.readdirSync(dir).find((x) => x.startsWith(uid + '_') && x.endsWith('.json'));
  if (!f) throw new Error('missing ' + uid);
  return path.join(dir, f);
}

function setDetailTitle(detail, title) {
  const raw = String(detail == null ? '' : detail);
  if (/<b>[^<]*<\/b>/.test(raw)) {
    return raw.replace(/<b>[^<]*<\/b>/, '<b>' + title + '</b>');
  }
  // 无 bold：整段前插标题
  const body = raw.replace(/^\s*<b>[^<]*<\/b>\s*/i, '').trim();
  return body ? '<b>' + title + '</b>\n\n' + body : '<b>' + title + '</b>';
}

const log = [];
for (const uid of Object.keys(MAP)) {
  const cfg = MAP[uid];
  const oldPath = findUid(uid);
  const data = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
  data.name = cfg.name;
  data.meta = data.meta || {};
  data.meta.detail = setDetailTitle(data.meta.detail, cfg.detailTitle);
  const newPath = path.join(dir, uid + '_' + cfg.name + '.json');
  fs.writeFileSync(oldPath, JSON.stringify(data));
  if (path.resolve(oldPath) !== path.resolve(newPath)) {
    if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
    fs.renameSync(oldPath, newPath);
  }
  log.push({ uid, from: path.basename(oldPath), to: path.basename(newPath), name: data.name });
}

const rb = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  encoding: 'utf8'
});
if (rb.status !== 0) {
  console.error(rb.stdout || '', rb.stderr || '');
  process.exit(rb.status || 1);
}
console.log(JSON.stringify({ log, rebuild: JSON.parse(rb.stdout) }, null, 2));
