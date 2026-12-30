/**
 * 从已收口品克隆兑换码建品脚本套件（避免手改残留上一品 json/阶段名）
 *
 *   node scripts/_qn-clone-product-scripts.js --from=mu --to=vb --folder=06视觉领悟·基础 --title=... --series=... --price=168
 */
'use strict';

const fs = require('fs');
const path = require('path');

function arg(name, def) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
}

const from = arg('from', 'mu');
const to = arg('to', 'vb');
const folder = arg('folder', '');
const title = arg('title', '');
const series = arg('series', '');
const price = arg('price', '78');
const stock = arg('stock', '1000');

if (!folder || !title || !series) {
  console.error('need --folder= --title= --series=');
  process.exit(1);
}

const dir = __dirname;
const names = [
  'refresh-local',
  'draft-bootstrap',
  'commit-m1',
  'commit-m34',
  'fill-detail-zones',
  'verify-detail-order'
];

const fromFolderGuess = {
  se: '04晓色',
  mu: '05晓摹',
  vb: '06视觉领悟·基础',
  vp: '07视觉领悟·人像',
  pro: '08Pro',
  custom: '09约画',
  customDep: '10约画定金',
  jie: '03晓阶',
  port: '02肖像写生室',
  geo: '01静物写生室'
};

const srcFolder = fromFolderGuess[from] || '';

for (const n of names) {
  const src = path.join(dir, `_qn-${from}-${n}.js`);
  const dst = path.join(dir, `_qn-${to}-${n}.js`);
  if (!fs.existsSync(src)) throw new Error('missing ' + src);
  let c = fs.readFileSync(src, 'utf8');

  // order matters: longer tokens first
  const pairs = [
    [`_qn-${from}-`, `_qn-${to}-`],
    [`${from}.json`, `${to}.json`],
    [`${from}_draft_`, `${to}_draft_`],
    [`${from}_mains_`, `${to}_mains_`],
    [`${from}_detail_`, `${to}_detail_`],
    [`${from}_m34_`, `${to}_m34_`],
    [`'${from}'`, `'${to}'`],
    [`"${from}"`, `"${to}"`],
    [`--product=${from}`, `--product=${to}`],
    [`export/${from}`, `export/${to}`],
    [`/${from}/`, `/${to}/`],
    [`${from}-m1-`, `${to}-m1-`],
    [`${from}-m34-`, `${to}-m34-`],
    [`${from}-z`, `${to}-z`],
    [`/^${from}-`, `/^${to}-`],
    [`prefix: '${from}'`, `prefix: '${to}'`],
    [`PRODUCT = '${from}'`, `PRODUCT = '${to}'`],
    [`const PRODUCT = '${from}'`, `const PRODUCT = '${to}'`]
  ];
  if (srcFolder) {
    pairs.unshift([srcFolder, folder]);
  }
  for (const [a, b] of pairs) c = c.split(a).join(b);

  c = c.replace(/const TITLE = '[^']*';/, `const TITLE = '${title.replace(/'/g, "\\'")}';`);
  c = c.replace(/const SERIES = '[^']*';/, `const SERIES = '${series.replace(/'/g, "\\'")}';`);
  c = c.replace(/const PRICE = '[^']*';/, `const PRICE = '${price}';`);
  c = c.replace(/const STOCK = '[^']*';/, `const STOCK = '${stock}';`);
  c = c.replace(/const CAT_FOLDER = '[^']*';/, `const CAT_FOLDER = '${folder.replace(/'/g, "\\'")}';`);
  c = c.replace(/const FOLDER = '[^']*';/, `const FOLDER = '${folder.replace(/'/g, "\\'")}';`);
  // new product: no stale draft id
  c = c.replace(/process\.env\.TB_QN_DRAFT_ID \|\| '[0-9]+'/, "process.env.TB_QN_DRAFT_ID || ''");

  // leftover hardcodes from older templates
  c = c.replace(/se\.json/g, `${to}.json`);
  c = c.replace(/se_draft_/g, `${to}_draft_`);
  c = c.replace(/se_mains_/g, `${to}_mains_`);
  c = c.replace(/se_detail_/g, `${to}_detail_`);
  c = c.replace(/se_m34_/g, `${to}_m34_`);

  fs.writeFileSync(dst, c, 'utf8');
  console.log('[wrote]', path.basename(dst), c.length);
}

console.log('[done] cloned', from, '->', to);
