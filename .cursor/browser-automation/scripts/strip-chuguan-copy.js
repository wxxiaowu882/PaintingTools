/**
 * 去掉 1209～1212 用户可见文案里的「出馆」字样（场景说明 bold 等）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = path.resolve(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');
const log = [];

function scrub(s) {
  return String(s == null ? '' : s)
    .replace(/出馆·/g, '')
    .replace(/出馆喜剧场[：:]?/g, '')
    .replace(/出馆口径[：:]?/g, '')
    .replace(/出馆/g, '');
}

for (const uid of ['1209', '1210', '1211', '1212']) {
  const f = fs.readdirSync(dir).find((x) => x.startsWith(uid + '_') && x.endsWith('.json'));
  if (!f) throw new Error('missing ' + uid);
  const full = path.join(dir, f);
  const j = JSON.parse(fs.readFileSync(full, 'utf8'));
  const m = j.meta || (j.meta = {});
  const before = JSON.stringify({
    detail: m.detail,
    kp: m.keyPoints,
    rich: m.keyPointsRich,
    note: m.perspectiveGuides && m.perspectiveGuides._note
  });
  m.detail = scrub(m.detail);
  m.keyPoints = scrub(m.keyPoints);
  m.keyPointsRich = scrub(m.keyPointsRich);
  if (m.perspectiveGuides && m.perspectiveGuides._note != null) {
    m.perspectiveGuides._note = scrub(m.perspectiveGuides._note);
  }
  const after = JSON.stringify({
    detail: m.detail,
    kp: m.keyPoints,
    rich: m.keyPointsRich,
    note: m.perspectiveGuides && m.perspectiveGuides._note
  });
  fs.writeFileSync(full, JSON.stringify(j));
  log.push({ uid, file: f, changed: before !== after, detail: String(m.detail || '').slice(0, 60) });
}

const rb = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
  encoding: 'utf8'
});
if (rb.status !== 0) {
  console.error(rb.stdout, rb.stderr);
  process.exit(rb.status || 1);
}
console.log(JSON.stringify({ log, rebuild: JSON.parse(rb.stdout) }, null, 2));
