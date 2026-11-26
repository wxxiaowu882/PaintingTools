/**
 * 1206：保持 3×3 九宫格占位，从九格中分出两组。
 * - 组 A（5 只）：偏左下，中灰 + 金赭助线
 * - 组 B（4 只）：偏右上，青灰 + 浅青助线
 * 每只盒子烘焙完整 solidLines；showEdges=false（避免 corners 漏画）
 *
 * 用法：node scripts/fix-1206-two-vp-groups.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const HALF = 1.5;
const DEG = Math.PI / 180;
const GAP = 4.4;
const EYE_Y = 6;
const BOX_SCALE = [0.7225, 0.7225, 2.15];

const GROUP_A = {
  id: 'A',
  rot: [-14 * DEG, 10 * DEG, 0],
  color: '#636363',
  lineColor: '#e0b700',
  label: '偏左下'
};
const GROUP_B = {
  id: 'B',
  rot: [14 * DEG, -10 * DEG, 0],
  color: '#6b8499',
  lineColor: '#7ec8e3',
  label: '偏右上'
};

/** 九宫 index：底行 0 1 2，中行 3 4 5，上行 6 7 8 */
const GROUP_A_INDEX = new Set([0, 1, 3, 6, 7]); // 偏左 5 只
const GROUP_B_INDEX = new Set([2, 4, 5, 8]); // 偏右（含中心）4 只

function nineGridPositions() {
  const out = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out.push([
        (col - 1) * GAP,
        EYE_Y + (row - 1) * GAP,
        0
      ]);
    }
  }
  return out;
}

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

function buildSolidLinesForItem(item, opts, itemIndex, camPos, camFwd) {
  const pairs = edgePairsLocal('z');
  const worldR = 0.018;
  const haloR = 0.034;
  const worldExtend = 56;
  const color = opts.lineColor;
  const sc = Array.isArray(item.scale) ? item.scale : [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;

  let vpDirW = norm(localToWorldDir(item, [0, 0, 1]));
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

    const m = mid(nearL, farL);
    let outward = m.slice();
    outward = sub(outward, scale(edgeDirL, dot(outward, edgeDirL)));
    if (len(outward) > 1e-8) outward = scale(norm(outward), liftLocal);
    else outward = [0, 0, 0];

    const p0 = add(nearL, outward);
    const p1 = add(p0, scale(edgeDirL, edgeLenL + extendLocal));
    n += 1;
    lines.push({
      id: 'sl_1206_' + opts.id + '_i' + itemIndex + '_' + n,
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

function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1206_') && x.endsWith('.json'));
  if (!f) throw new Error('1206 not found');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));

  const positions = nineGridPositions();
  const items = positions.map((pos, idx) => {
    const g = GROUP_A_INDEX.has(idx) ? GROUP_A : GROUP_B;
    return {
      type: 'builtin',
      shape: 'cube',
      pos: [
        Number(pos[0].toFixed(3)),
        Number(pos[1].toFixed(3)),
        Number(pos[2].toFixed(3))
      ],
      rot: g.rot.map((v) => Number(v.toFixed(6))),
      scale: BOX_SCALE.slice(),
      color: g.color,
      mat: 'origin',
      annotations: []
    };
  });

  // 九宫常用机位（与其它透视九宫接近）
  if (!data.camera) data.camera = {};
  data.camera.pos = [0, 6, 18.5];
  data.camera.target = [0, 6, 0];
  data.camera.zoom = 0.78;
  data.camera.fov = 56;

  const camPos = data.camera.pos;
  const camTarget = data.camera.target;
  const camFwd = norm(sub(camTarget, camPos));

  let lineCount = 0;
  items.forEach((item, idx) => {
    const g = GROUP_A_INDEX.has(idx) ? GROUP_A : GROUP_B;
    item.geometryAssist = {
      solidLines: buildSolidLinesForItem(item, g, idx, camPos, camFwd)
    };
    lineCount += item.geometryAssist.solidLines.length;
  });

  data.items = items;
  if (!data.meta) data.meta = {};
  if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
  const pg = data.meta.perspectiveGuides;
  pg.enabled = true;
  pg.showHorizon = true;
  pg.showGaze = true;
  pg.showVp = true; // 两组朝向 → 插件按方向聚类标两个灭点（同符号）
  pg.edgeGroup = 'z';
  pg.extendMode = 'all';
  pg.extendLength = 56;
  pg.lineRadius = 0.018;
  pg.lineHaloRadius = 0.034;
  pg.lineColor = '#e0b700';
  pg.lineHaloColor = '#000000';
  pg.outlineColor = '#000000';
  pg.outlineRadius = 0.032;
  pg.showEdges = false;
  pg.boxOpacity = 1;
  pg._note =
    '九宫格分两组：A(0,1,3,6,7)偏左下金线 / B(2,4,5,8)偏右上青线；助线为 geometryAssist.solidLines';

  data.meta.detail =
    '<b>九宫两组 · 两个灭点</b>\n\n' +
    '同一九宫格里：中灰一组朝<strong>左下</strong>偏，青灰一组朝<strong>右上</strong>偏；组内共灭点，两组灭点不同。';

  data.meta.keyPoints =
    '【透视】夹角可斜 · 灭点跟着偏。\n\n' +
    '前面是单一朝向的标本。现实里常见好几组朝向。\n\n' +
    '本场仍是九宫格，但拆成两组：灰组进深边偏左下，青灰组偏右上。\n' +
    '请看助线：同组汇到同一个灭点，两组灭点不共用。\n\n' +
    '请牢记：平行共灭点；朝向不同，灭点也不同。';
  data.meta.keyPointsRich =
    '<strong style="color: rgb(255, 217, 102);">【透视】夹角可斜 · 灭点跟着偏</strong>。<br><br>' +
    '前面是单一朝向的标本。现实里常见<strong style="color: rgb(255, 217, 102);">好几组朝向</strong>。<br><br>' +
    '本场仍是九宫格，但拆成两组：灰组进深边<strong style="color: rgb(255, 217, 102);">偏左下</strong>，青灰组<strong style="color: rgb(255, 217, 102);">偏右上</strong>。<br>' +
    '请看助线：同组汇到<strong style="color: rgb(255, 217, 102);">同一个灭点</strong>，两组灭点<strong style="color: rgb(255, 217, 102);">不共用</strong>。<br><br>' +
    '请牢记：<strong style="color: rgb(255, 217, 102);">平行共灭点；朝向不同，灭点也不同</strong>。';

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(
    JSON.stringify(
      {
        ok: true,
        file: f,
        boxes: items.length,
        lines: lineCount,
        groupAIndex: [...GROUP_A_INDEX],
        groupBIndex: [...GROUP_B_INDEX],
        groupA: GROUP_A,
        groupB: GROUP_B
      },
      null,
      2
    )
  );
}

main();
