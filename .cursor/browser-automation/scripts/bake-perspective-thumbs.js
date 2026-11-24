/**
 * 把 perspective-qa 截图写入对应单课 thumbnail，并重建索引。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const dir = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const shotDir = path.join(__dirname, '..', 'runs', 'perspective-qa');

let n = 0;
for (const f of fs.readdirSync(dir)) {
  if (!/^12(0[1-9]|1[0-2])_/.test(f)) continue;
  const uid = f.slice(0, 4);
  const png = path.join(shotDir, uid + '.png');
  const alt = path.join(shotDir, uid + '-fixed.png');
  const src = fs.existsSync(png) ? png : (fs.existsSync(alt) ? alt : null);
  if (!src) {
    console.log('skip no shot', uid);
    continue;
  }
  const b64 = fs.readFileSync(src).toString('base64');
  const full = path.join(dir, f);
  const j = JSON.parse(fs.readFileSync(full, 'utf8'));
  j.thumbnail = 'data:image/png;base64,' + b64;
  fs.writeFileSync(full, JSON.stringify(j, null, 2));
  n++;
  console.log('thumb', uid);
}
const r = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  cwd: repoRoot,
  encoding: 'utf8'
});
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
if (r.status !== 0) process.exit(r.status || 1);
console.log(JSON.stringify({ ok: true, thumbs: n }));
