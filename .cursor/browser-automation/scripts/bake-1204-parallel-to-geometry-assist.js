/**
 * 1204：把透视插件动态「平行边延长线」改写为 item.geometryAssist.solidLines，
 * 并关闭 meta.perspectiveGuides.showEdges（保留视平线/主点/灭点叠层）。
 *
 * 用法：node .cursor/browser-automation/scripts/bake-1204-parallel-to-geometry-assist.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const filePath = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物', '1204_【透视】九宫 · 竖直偏上.json');
const HALF = 1.5;

function edgePairsLocal(axis) {
  const a = String(axis || 'z').toLowerCase();
  const h = HALF;
  if (a === 'x') {
    return [
      { a: [-h, -h, -h], b: [h, -h, -h] },
      { a: [-h, -h, h], b: [h, -h, h] },
      { a: [-h, h, -h], b: [h, h, -h] },
      { a: [-h, h, h], b: [h, h, h] }
    ];
  }
  if (a === 'y') {
    return [
      { a: [-h, -h, -h], b: [-h, h, -h] },
      { a: [h, -h, -h], b: [h, h, -h] },
      { a: [-h, -h, h], b: [-h, h, h] },
      { a: [h, -h, h], b: [h, h, h] }
    ];
  }
  return [
    { a: [-h, -h, -h], b: [-h, -h, h] },
    { a: [h, -h, -h], b: [h, -h, h] },
    { a: [-h, h, -h], b: [-h, h, h] },
    { a: [h, h, -h], b: [h, h, h] }
  ];
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function mid(a, b) { return scale(add(a, b), 0.5); }
function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
function norm(a) {
  const L = len(a);
  if (L < 1e-12) return [0, 0, 0];
  return scale(a, 1 / L);
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

function buildSolidLinesForItem(item, guides, itemIndex) {
  const axis = (guides && guides.edgeGroup) || 'z';
  const pairs = edgePairsLocal(axis);
  const worldR = (typeof guides.lineRadius === 'number') ? guides.lineRadius : 0.018;
  const color = guides.lineColor || '#ffe566';
  const worldExtend = (typeof guides.extendLength === 'number') ? guides.extendLength : 56;
  const sc = Array.isArray(item.scale) ? item.scale : [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  // 世界延长 → 局部；略短于插件默认，避免线过长抢戏，仍足够看出灭点方向
  const extendLocal = Math.max(8, (worldExtend * 0.55) / avgScale);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;

  const lines = [];
  let n = 0;
  for (const e of pairs) {
    const dir = norm(sub(e.b, e.a));
    if (len(dir) < 1e-8) continue;
    const m = mid(e.a, e.b);
    let outward = m.slice();
    const along = dot(outward, dir);
    outward = sub(outward, scale(dir, along));
    const oLen = len(outward);
    if (oLen > 1e-8) outward = scale(norm(outward), liftLocal);
    else outward = [0, 0, 0];

    const halfEdge = HALF;
    const span = halfEdge + extendLocal;
    const a = add(add(m, outward), scale(dir, -span));
    const b = add(add(m, outward), scale(dir, span));
    n += 1;
    lines.push({
      id: 'sl_1204_i' + itemIndex + '_' + n,
      a: a,
      b: b,
      lineRadius: worldR,
      color: color,
      visible: true
    });
  }
  return lines;
}

const raw = fs.readFileSync(filePath, 'utf8');
const data = JSON.parse(raw);
const guides = (data.meta && data.meta.perspectiveGuides) || {};
if (!Array.isArray(data.items)) {
  console.error('no items');
  process.exit(1);
}

let lineCount = 0;
let itemCount = 0;
data.items.forEach((item, idx) => {
  if (!(item && item.type === 'builtin' && item.shape === 'cube')) return;
  const solidLines = buildSolidLinesForItem(item, guides, idx);
  item.geometryAssist = { solidLines: solidLines };
  lineCount += solidLines.length;
  itemCount += 1;
});

if (!data.meta) data.meta = {};
if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
data.meta.perspectiveGuides.showEdges = false;
data.meta.perspectiveGuides._note = '平行边已改 item.geometryAssist.solidLines；叠层仍用本配置';

fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  ok: true,
  file: filePath,
  cubes: itemCount,
  solidLines: lineCount,
  showEdges: data.meta.perspectiveGuides.showEdges
}, null, 2));
