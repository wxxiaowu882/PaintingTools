/**
 * 重命名 1207：文件名 + 课内 name（场景标题）。
 * 用法：node .cursor/browser-automation/scripts/rename-perspective-1207.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = path.resolve(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');
const NEW_NAME = '【透视】与视线垂直 · 无灭点';
const NEW_FILE = '1207_' + NEW_NAME + '.json';

const oldFile = fs.readdirSync(dir).find((x) => x.startsWith('1207_') && x.endsWith('.json'));
if (!oldFile) throw new Error('missing 1207');
const oldPath = path.join(dir, oldFile);
const data = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
data.name = NEW_NAME;
data.meta = data.meta || {};
// 场景说明副题与课名对齐（正文知识点不动）
const detail = String(data.meta.detail || '');
if (/<b>[^<]*<\/b>/.test(detail)) {
  data.meta.detail = detail.replace(/<b>[^<]*<\/b>/, '<b>与视线垂直 · 无灭点</b>');
} else {
  data.meta.detail = '<b>与视线垂直 · 无灭点</b>\n\n' + detail.trim();
}

const newPath = path.join(dir, NEW_FILE);
fs.writeFileSync(oldPath, JSON.stringify(data));
if (path.resolve(oldPath) !== path.resolve(newPath)) {
  if (fs.existsSync(newPath)) fs.unlinkSync(newPath);
  fs.renameSync(oldPath, newPath);
}

const rb = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  encoding: 'utf8'
});
if (rb.status !== 0) {
  console.error(rb.stdout || '', rb.stderr || '');
  process.exit(rb.status || 1);
}
console.log(
  JSON.stringify(
    {
      from: oldFile,
      to: NEW_FILE,
      name: data.name,
      detailHead: String(data.meta.detail).split('\n')[0],
      rebuild: JSON.parse(rb.stdout)
    },
    null,
    2
  )
);
