/**
 * 1204：把透视插件动态「平行边延长线」改写为 item.geometryAssist.solidLines，
 * 并关闭 meta.perspectiveGuides.showEdges（保留视平线/主点/灭点叠层）。
 *
 * 线段口径与 Plugin_PerspectiveGuides.rebuildEdgeSticks 一致：
 *   近端点（贴棱）→ 远端 → 再向灭点方向延长；绝不越过近端朝相机伸出。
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
function distSq(a, b) {
  const d = sub(a, b);
  return d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
}

/** Three.js Euler 'XYZ'：先 Rx 再 Ry 再 Rz */
function rotateXYZ(v, rx, ry, rz) {
  let x = v[0], y = v[1], z = v[2];
  let y1 = y * Math.cos(rx) - z * Math.sin(rx);
  let z1 = y * Math.sin(rx) + z * Math.cos(rx);
  let x1 = x;
  let x2 = x1 * Math.cos(ry) + z1 * Math.sin(ry);
  let z2 = -x1 * Math.sin(ry) + z1 * Math.cos(ry);
  let y2 = y1;
  let x3 = x2 * Math.cos(rz) - y2 * Math.sin(rz);
  let y3 = x2 * Math.sin(rz) + y2 * Math.cos(rz);
  let z3 = z2;
  return [x3, y3, z3];
}

function localToWorldPoint(item, local) {
  const s = item.scale || [1, 1, 1];
  const r = item.rot || [0, 0, 0];
  const p = item.pos || [0, 0, 0];
  const scaled = [local[0] * s[0], local[1] * s[1], local[2] * s[2]];
  const rot = rotateXYZ(scaled, r[0] || 0, r[1] || 0, r[2] || 0);
  return [rot[0] + p[0], rot[1] + p[1], rot[2] + p[2]];
}

/** 方向：含非均匀缩放（对齐 matrixWorld.transformDirection） */
function localToWorldDir(item, d) {
  const s = item.scale || [1, 1, 1];
  const r = item.rot || [0, 0, 0];
  const scaled = [d[0] * s[0], d[1] * s[1], d[2] * s[2]];
  return rotateXYZ(scaled, r[0] || 0, r[1] || 0, r[2] || 0);
}

function buildSolidLinesForItem(item, guides, itemIndex, camPos, camFwd) {
  const axis = (guides && guides.edgeGroup) || 'z';
  const pairs = edgePairsLocal(axis);
  const worldR = (typeof guides.lineRadius === 'number') ? guides.lineRadius : 0.018;
  // 与 1201 透视贴棱同色同描边口径
  const color = guides.lineColor || '#ffe566';
  const haloR = (typeof guides.lineHaloRadius === 'number') ? guides.lineHaloRadius : 0.034;
  const worldExtend = (typeof guides.extendLength === 'number') ? guides.extendLength : 56;
  const sc = Array.isArray(item.scale) ? item.scale : [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;

  // 灭点方向：局部轴 → 世界，并朝画面深处（与透视插件一致）
  const axisLocal = axis === 'x' ? [1, 0, 0] : (axis === 'y' ? [0, 1, 0] : [0, 0, 1]);
  let vpDirW = norm(localToWorldDir(item, axisLocal));
  if (dot(vpDirW, camFwd) < 0) vpDirW = scale(vpDirW, -1);

  const lines = [];
  let n = 0;
  for (const e of pairs) {
    const wa = localToWorldPoint(item, e.a);
    const wb = localToWorldPoint(item, e.b);
    const da = distSq(wa, camPos);
    const db = distSq(wb, camPos);
    let nearL = da <= db ? e.a.slice() : e.b.slice();
    let farL = da <= db ? e.b.slice() : e.a.slice();
    let edgeDirL = norm(sub(farL, nearL));
    if (len(edgeDirL) < 1e-8) continue;

    let edgeDirW = norm(localToWorldDir(item, edgeDirL));
    if (dot(edgeDirW, vpDirW) < 0) {
      const tmp = nearL;
      nearL = farL;
      farL = tmp;
      edgeDirL = scale(edgeDirL, -1);
      edgeDirW = scale(edgeDirW, -1);
    }

    const edgeLenL = len(sub(farL, nearL));
    const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
    const extendLocal = worldExtend / worldPerLocal;

    // 略偏出体面（局部）
    const m = mid(nearL, farL);
    let outward = m.slice();
    outward = sub(outward, scale(edgeDirL, dot(outward, edgeDirL)));
    if (len(outward) > 1e-8) outward = scale(norm(outward), liftLocal);
    else outward = [0, 0, 0];

    // 近端贴棱 → 远端 → 再延长；不越过近端
    const p0 = add(nearL, outward);
    const p1 = add(p0, scale(edgeDirL, edgeLenL + extendLocal));

    n += 1;
    lines.push({
      id: 'sl_1204_i' + itemIndex + '_' + n,
      a: p0,
      b: p1,
      lineRadius: worldR,
      lineHaloRadius: haloR,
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

const camPos = (data.camera && data.camera.pos) || [0, 6, 22];
const camTarget = (data.camera && data.camera.target) || [0, 6, 0];
const camFwd = norm(sub(camTarget, camPos));

let lineCount = 0;
let itemCount = 0;
data.items.forEach((item, idx) => {
  if (!(item && item.type === 'builtin' && item.shape === 'cube')) return;
  const solidLines = buildSolidLinesForItem(item, guides, idx, camPos, camFwd);
  item.geometryAssist = { solidLines: solidLines };
  lineCount += solidLines.length;
  itemCount += 1;
});

if (!data.meta) data.meta = {};
if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
data.meta.perspectiveGuides.showEdges = false;
data.meta.perspectiveGuides._note = '平行边已改 item.geometryAssist.solidLines（近端贴棱→灭点延长）；叠层仍用本配置';

fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  ok: true,
  file: filePath,
  cubes: itemCount,
  solidLines: lineCount,
  showEdges: data.meta.perspectiveGuides.showEdges,
  camPos: camPos,
  mode: 'near-to-far+extend'
}, null, 2));
