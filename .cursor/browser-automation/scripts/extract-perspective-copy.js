'use strict';
const fs = require('fs');
const path = require('path');

const dir = path.resolve(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');
const outPath = path.resolve(__dirname, '..', 'runs', 'perspective-qa', 'copy-1201-1212.json');

function plain(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const out = [];
for (let uid = 1201; uid <= 1212; uid++) {
  const f = fs
    .readdirSync(dir)
    .find((x) => x.startsWith(uid + '_') && x.endsWith('.json') && !x.includes('bake'));
  if (!f) {
    out.push({ uid: String(uid), missing: true });
    continue;
  }
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const m = j.meta || {};
  out.push({
    uid: String(uid),
    file: f,
    name: j.name,
    detail: plain(m.detail),
    keyPoints: plain(m.keyPoints),
    keyPointsRich: plain(m.keyPointsRich),
    category: m.category,
    note: (m.perspectiveGuides && m.perspectiveGuides._note) || ''
  });
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

out.forEach((o) => {
  console.log('\n======== ' + o.uid + ' ' + (o.name || '') + ' ========');
  if (o.missing) {
    console.log('MISSING');
    return;
  }
  console.log('--- detail ---');
  console.log(o.detail);
  console.log('--- keyPoints ---');
  console.log(o.keyPoints);
  console.log('--- keyPointsRich ---');
  console.log(o.keyPointsRich);
});
