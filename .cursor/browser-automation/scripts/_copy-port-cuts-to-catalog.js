'use strict';
/**
 * 把 port 现行烤图拷到「淘宝各品切图/02肖像写生室」
 *   主图/m1  → port-m1-*.jpg
 *   主图/m34 → port-m34-*.jpg
 *   详情     → port-z*.jpg（+ manifest/sequence 若有）
 */
const fs = require('fs');
const path = require('path');

const srcDetail = path.join(
  __dirname,
  '../../../自用工具文件_不部署/设计方案确认/drafts/export/port/detail'
);
const destRoot = path.join(
  __dirname,
  '../../../自用工具文件_不部署/设计方案确认/淘宝各品切图/02肖像写生室'
);
const destM1 = path.join(destRoot, '主图', 'm1');
const destM34 = path.join(destRoot, '主图', 'm34');
const destDetail = path.join(destRoot, '详情');

for (const d of [destM1, destM34, destDetail]) fs.mkdirSync(d, { recursive: true });

const copied = { m1: [], m34: [], z: [], meta: [], skipped: [] };

function copyTo(srcName, destDir, bucket) {
  const from = path.join(srcDetail, srcName);
  const to = path.join(destDir, srcName);
  fs.copyFileSync(from, to);
  const st = fs.statSync(to);
  copied[bucket].push({ name: srcName, bytes: st.size });
}

for (const name of fs.readdirSync(srcDetail)) {
  if (/^port-m1-\d+\.jpg$/i.test(name)) copyTo(name, destM1, 'm1');
  else if (/^port-m34-\d+\.jpg$/i.test(name)) copyTo(name, destM34, 'm34');
  else if (/^port-z\d+[a-z]?\.jpg$/i.test(name)) copyTo(name, destDetail, 'z');
  else if (name === 'manifest.json' || name === 'sequence.json') copyTo(name, destDetail, 'meta');
  else copied.skipped.push(name);
}

const report = {
  destRoot,
  counts: {
    m1: copied.m1.length,
    m34: copied.m34.length,
    detailZones: copied.z.length,
    meta: copied.meta.length,
    skipped: copied.skipped.length
  },
  tree: {
    '主图/m1': fs.readdirSync(destM1),
    '主图/m34': fs.readdirSync(destM34),
    详情: fs.readdirSync(destDetail)
  },
  skipped: copied.skipped
};
console.log(JSON.stringify(report, null, 2));
process.exit(copied.m1.length + copied.m34.length + copied.z.length > 0 ? 0 : 1);
