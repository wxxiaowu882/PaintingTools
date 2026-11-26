/**
 * 1208：三大情况总览 — 只改场景几何，保留 meta.keyPoints / keyPointsRich / detail。
 *
 * 现场景：
 *  A 同向     — 灭点≈主点；深灰 + 金线
 *  B 偏左     — 灭点在视平线左侧（偏远）；深蓝 + 青线
 *  C 偏右     — 灭点在视平线右侧（偏近·不对称）；暖砖红 + 橙线
 *  D 偏右上   — 灭点在主点右上方；墨绿 + 叶绿线
 *  E 垂直不收 — 单只贴地，前景空地；紫 + 浅紫 X 短助线（不碰到其它图形）
 *
 * 盒子更小、尺度可不同；拉开间距；若干贴地；组色偏饱和易辨。
 *
 * 用法：node scripts/fix-1208-three-cases-spatial.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const HALF = 1.5;
const DEG = Math.PI / 180;
const EYE_Y = 6;
const GROUND_Y = 0;

const GROUP_A = {
  id: 'A',
  case: '同向',
  rot: [0, 0, 0],
  color: '#4a4a4a',
  lineColor: '#e0b700',
  edgeAxis: 'z',
  converge: true
};
// 偏左角更大 → 灭点离主点更远（与右侧不对称）
const GROUP_B = {
  id: 'B',
  case: '偏左',
  rot: [0, 16 * DEG, 0],
  color: '#2f6f9e',
  lineColor: '#4db8e8',
  edgeAxis: 'z',
  converge: true
};
// 偏右角更小 → 灭点离主点更近
const GROUP_C = {
  id: 'C',
  case: '偏右',
  rot: [0, -7 * DEG, 0],
  color: '#c45c2a',
  lineColor: '#f0a060',
  edgeAxis: 'z',
  converge: true
};
// 偏右上：pitch+ / yaw- → 灭点在主点右上方（不钻地）
const GROUP_D = {
  id: 'D',
  case: '偏右上',
  rot: [12 * DEG, -9 * DEG, 0],
  color: '#2f7a4a',
  lineColor: '#6fd68a',
  edgeAxis: 'z',
  converge: true
};
// 垂直·不收：贴画面走的边（X）双向短延长，互不汇聚；单独一组
const GROUP_E = {
  id: 'E',
  case: '垂直·不收',
  rot: [0, 0, 0],
  color: '#7a3d9e',
  lineColor: '#d4a0f0',
  edgeAxis: 'x',
  converge: false,
  worldExtend: 1.0 // 极短助线（世界单位），避免扫到其它盒子
};

function groundSitY(scaleY) {
  return GROUND_Y + HALF * scaleY;
}

/**
 * 布局：小盒 + 疏距 + 可贴地；竖屏可框住。
 * D 组不做贴地（有 pitch，底面不贴地）。
 */
const LAYOUT = [
  // —— A 同向 ——
  { g: GROUP_A, scale: [0.42, 0.42, 1.05], xz: [-5.2, 2.2], sit: true },
  { g: GROUP_A, scale: [0.38, 0.5, 1.15], xz: [1.2, -3.4], sit: true },
  { g: GROUP_A, scale: [0.36, 0.36, 0.95], xz: [-0.8, -0.6], y: 9.8 },
  // —— B 偏左（视平线左 · 较远）——
  { g: GROUP_B, scale: [0.4, 0.4, 1.1], xz: [-5.6, -2.8], sit: true },
  { g: GROUP_B, scale: [0.34, 0.34, 0.9], xz: [-6.0, 0.2], y: 8.6 },
  { g: GROUP_B, scale: [0.45, 0.38, 1.2], xz: [-3.2, 3.6], y: 4.0 },
  // —— C 偏右（视平线右 · 较近）——
  { g: GROUP_C, scale: [0.4, 0.4, 1.1], xz: [5.4, 2.0], sit: true },
  { g: GROUP_C, scale: [0.36, 0.36, 1.0], xz: [4.6, -3.2], y: 5.2 },
  // —— D 偏右上 ——
  { g: GROUP_D, scale: [0.38, 0.38, 1.05], xz: [5.0, -0.8], y: 9.4 },
  { g: GROUP_D, scale: [0.44, 0.36, 1.2], xz: [2.6, 3.2], y: 3.6 },
  { g: GROUP_D, scale: [0.34, 0.34, 0.9], xz: [3.8, -2.2], y: 7.4 },
  // —— E 垂直·不收（前景地面空处，单只）——
  { g: GROUP_E, scale: [0.48, 0.4, 0.85], xz: [0.15, 5.4], sit: true }
];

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
function scaleV(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function mid(a, b) { return scaleV(add(a, b), 0.5); }
function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
function norm(a) {
  const L = len(a);
  if (L < 1e-12) return [0, 0, 0];
  return scaleV(a, 1 / L);
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function distSq(a, b) {
  const d = sub(a, b);
  return d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
}

function rotateXYZ(v, rx, ry, rz) {
  let x = v[0];
  let y = v[1];
  let z = v[2];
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

function localToWorldDir(item, d) {
  const s = item.scale || [1, 1, 1];
  const r = item.rot || [0, 0, 0];
  const scaled = [d[0] * s[0], d[1] * s[1], d[2] * s[2]];
  return rotateXYZ(scaled, r[0] || 0, r[1] || 0, r[2] || 0);
}

function liftOutward(nearL, farL, edgeDirL, liftLocal) {
  const m = mid(nearL, farL);
  let outward = m.slice();
  outward = sub(outward, scaleV(edgeDirL, dot(outward, edgeDirL)));
  if (len(outward) > 1e-8) return scaleV(norm(outward), liftLocal);
  return [0, 0, 0];
}

function buildSolidLinesForItem(item, opts, itemIndex, camPos, camFwd) {
  const pairs = edgePairsLocal(opts.edgeAxis);
  const worldR = 0.014;
  const haloR = 0.026;
  const worldExtend = typeof opts.worldExtend === 'number' ? opts.worldExtend : 48;
  const color = opts.lineColor;
  const sc = Array.isArray(item.scale) ? item.scale : [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;

  const lines = [];
  let n = 0;

  // 垂直·不收：沿边双向短延长，互不汇聚
  if (!opts.converge) {
    for (const e of pairs) {
      const a = e.a.slice();
      const b = e.b.slice();
      let edgeDirL = norm(sub(b, a));
      if (len(edgeDirL) < 1e-8) continue;
      const edgeLenL = len(sub(b, a));
      const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
      const extendLocal = worldExtend / worldPerLocal;
      const outward = liftOutward(a, b, edgeDirL, liftLocal);
      const m = mid(a, b);
      const half = edgeLenL * 0.5;
      const p0 = add(add(m, outward), scaleV(edgeDirL, -(half + extendLocal)));
      const p1 = add(add(m, outward), scaleV(edgeDirL, +(half + extendLocal)));
      n += 1;
      lines.push({
        id: 'sl_1208_' + opts.id + '_i' + itemIndex + '_' + n,
        a: p0,
        b: p1,
        lineRadius: worldR,
        lineHaloRadius: haloR,
        color,
        visible: true
      });
    }
    return lines;
  }

  let vpDirW = norm(
    localToWorldDir(
      item,
      opts.edgeAxis === 'x' ? [1, 0, 0] : opts.edgeAxis === 'y' ? [0, 1, 0] : [0, 0, 1]
    )
  );
  if (dot(vpDirW, camFwd) < 0) vpDirW = scaleV(vpDirW, -1);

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
      edgeDirL = scaleV(edgeDirL, -1);
      edgeDirW = scaleV(edgeDirW, -1);
    }

    const edgeLenL = len(sub(farL, nearL));
    const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
    const extendLocal = worldExtend / worldPerLocal;
    const outward = liftOutward(nearL, farL, edgeDirL, liftLocal);
    const p0 = add(nearL, outward);
    const p1 = add(p0, scaleV(edgeDirL, edgeLenL + extendLocal));
    n += 1;
    lines.push({
      id: 'sl_1208_' + opts.id + '_i' + itemIndex + '_' + n,
      a: p0,
      b: p1,
      lineRadius: worldR,
      lineHaloRadius: haloR,
      color,
      visible: true
    });
  }
  return lines;
}

function resolvePos(slot) {
  const sc = slot.scale;
  const x = slot.xz[0];
  const z = slot.xz[1];
  const y = slot.sit ? groundSitY(sc[1]) : slot.y;
  return [x, y, z];
}

function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1208_') && x.endsWith('.json'));
  if (!f) throw new Error('1208 not found');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));

  const keepKp = data.meta && data.meta.keyPoints;
  const keepKpRich = data.meta && data.meta.keyPointsRich;
  const keepDetail = data.meta && data.meta.detail;
  const keepName = data.name;

  if (!data.camera) data.camera = {};
  data.camera.pos = [0, EYE_Y, 24];
  data.camera.target = [0, EYE_Y, 0];
  data.camera.zoom = 0.7;
  data.camera.fov = 56;

  if (!data.env) data.env = {};
  data.env.hasWall = false;
  data.env.groundColor = '#241C31';
  data.env.skyColor = '#528CBC';
  data.env.groundHorizonStart = 0.36;
  data.env.groundHorizonSoft = 0.83;
  data.env.skyLightScale = 0.1;

  if (!data.light) data.light = {};
  data.light.type = 'dir';
  data.light.azimuth = 118;
  data.light.elevation = 55;
  data.light.distance = 20;
  data.light.temp = 42;
  data.light.size = 1.5;
  data.light.intensity = 4.6;

  const camPos = data.camera.pos;
  const camTarget = data.camera.target;
  const camFwd = norm(sub(camTarget, camPos));

  let lineCount = 0;
  let sitCount = 0;
  const items = LAYOUT.map((slot, idx) => {
    const g = slot.g;
    const sc = slot.scale.slice();
    const pos = resolvePos(slot);
    if (slot.sit) sitCount += 1;
    const item = {
      type: 'builtin',
      shape: 'cube',
      pos: pos.map((v) => Number(v.toFixed(4))),
      rot: g.rot.map((v) => Number(v.toFixed(6))),
      scale: sc.map((v) => Number(v.toFixed(4))),
      color: g.color,
      mat: 'origin',
      annotations: []
    };
    item.geometryAssist = {
      solidLines: buildSolidLinesForItem(item, g, idx, camPos, camFwd)
    };
    lineCount += item.geometryAssist.solidLines.length;
    return item;
  });

  data.items = items;
  data.name = keepName || data.name;
  if (!data.meta) data.meta = {};
  if (keepDetail != null) data.meta.detail = keepDetail;
  if (keepKp != null) data.meta.keyPoints = keepKp;
  if (keepKpRich != null) data.meta.keyPointsRich = keepKpRich;
  data.meta.category = data.meta.category || '透视';

  if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
  const pg = data.meta.perspectiveGuides;
  pg.enabled = true;
  pg.showHorizon = true;
  pg.showGaze = true;
  pg.showVp = true;
  pg.showVpLabel = false; // 本场只留主点/视平线字；灭点圆点保留、不要「灭点」文案
  pg.edgeGroup = 'z';
  pg.extendMode = 'all';
  pg.extendLength = 48;
  pg.lineRadius = 0.014;
  pg.lineHaloRadius = 0.026;
  pg.lineColor = '#e0b700';
  pg.lineHaloColor = '#000000';
  pg.outlineColor = '#000000';
  pg.outlineRadius = 0.028;
  pg.showEdges = false;
  pg.boxOpacity = 1;
  pg._note =
    '疏距小盒：A同向 / B偏左(远) / C偏右(近) / D偏右上 / E垂直不收(前景短X线)；浓色；若干贴地；解析未改';

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(
    JSON.stringify(
      {
        ok: true,
        file: f,
        boxes: items.length,
        sit: sitCount,
        lines: lineCount,
        groups: {
          A: { color: GROUP_A.color, case: GROUP_A.case },
          B: { color: GROUP_B.color, case: GROUP_B.case, yawDeg: 16 },
          C: { color: GROUP_C.color, case: GROUP_C.case, yawDeg: -7 },
          D: { color: GROUP_D.color, case: GROUP_D.case, pitchDeg: 12, yawDeg: -9 },
          E: { color: GROUP_E.color, case: GROUP_E.case, axis: 'x', extend: GROUP_E.worldExtend }
        },
        kpPreserved: !!(keepKp && keepKpRich)
      },
      null,
      2
    )
  );
}

main();
