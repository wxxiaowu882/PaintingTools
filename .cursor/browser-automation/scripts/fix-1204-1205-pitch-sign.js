/**
 * 纠正 1204/1205 竖直夹角符号：
 * 产品口径：偏上 = 灭点在主点上方；偏下 = 灭点在主点下方。
 * 现网 pitch 符号与画面相反，本脚本对两课 item.rot[0] 取反（助线在物体局部，随转一起对）。
 *
 * 用法：node scripts/fix-1204-1205-pitch-sign.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');

function patchFile(uid) {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith(uid + '_') && x.endsWith('.json'));
  if (!f) throw new Error('missing ' + uid);
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  let n = 0;
  (data.items || []).forEach((it) => {
    if (!it || !Array.isArray(it.rot) || it.rot.length < 1) return;
    const old = Number(it.rot[0]);
    if (!Number.isFinite(old) || Math.abs(old) < 1e-8) return;
    it.rot[0] = -old;
    n += 1;
  });
  fs.writeFileSync(full, JSON.stringify(data));
  console.log(uid, f, 'flipped rot.x on', n, 'items; sample', data.items[0] && data.items[0].rot);
}

patchFile('1204');
patchFile('1205');
console.log('done');
