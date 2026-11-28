/**
 * 1209：在用户已调好的外接盒上，只追加 geometryAssist.solidLines。
 * 不改 pos/rot/scale/wireBoxes。
 *
 * 用法：node scripts/fix-1209-bake-solid-lines-only.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const DEG = Math.PI / 180;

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
  let outward = sub(m, scaleV(edgeDirL, dot(m, edgeDirL)));
  if (len(outward) > 1e-8) return scaleV(norm(outward), liftLocal);
  return [0, 0, 0];
}
function edgePairsLocal(hx, hy, hz, axis) {
  if (String(axis || 'z').toLowerCase() === 'x') {
    return [
      { a: [-hx, -hy, -hz], b: [hx, -hy, -hz] },
      { a: [-hx, -hy, hz], b: [hx, -hy, hz] },
      { a: [-hx, hy, -hz], b: [hx, hy, -hz] },
      { a: [-hx, hy, hz], b: [hx, hy, hz] }
    ];
  }
  return [
    { a: [-hx, -hy, -hz], b: [-hx, -hy, hz] },
    { a: [hx, -hy, -hz], b: [hx, -hy, hz] },
    { a: [-hx, hy, -hz], b: [-hx, hy, hz] },
    { a: [hx, hy, -hz], b: [hx, hy, hz] }
  ];
}

/** 按 yaw 分灭点组配色（与朝向聚类一致） */
function lineStyleForYaw(yawRad) {
  const yawDeg = (yawRad || 0) / DEG;
  if (yawDeg > 8) return { id: 'B', color: '#4db8e8' }; // 偏左：马
  if (yawDeg < -5) return { id: 'C', color: '#ff4d12' }; // 偏右：阿努比斯
  return { id: 'A', color: '#ffd400' }; // 同向：房+箱
}

function buildSolidLines(item, wb, style, idx, camPos, camFwd) {
  const cx = Number(wb.center[0]) || 0;
  const cy = Number(wb.center[1]) || 0;
  const cz = Number(wb.center[2]) || 0;
  const sx = Math.max(0.05, Number(wb.size[0]) || 1);
  const sy = Math.max(0.05, Number(wb.size[1]) || 1);
  const sz = Math.max(0.05, Number(wb.size[2]) || 1);
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const pairs = edgePairsLocal(hx, hy, hz, 'z');
  const worldR = typeof wb.lineRadius === 'number' ? Math.max(0.003, wb.lineRadius) : 0.004;
  const haloR = worldR * 1.7;
  const worldExtend = 48;
  const color = style.color;
  const sc = item.scale || [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.004) / avgScale;

  let vpDirW = norm(localToWorldDir(item, [0, 0, 1]));
  if (dot(vpDirW, camFwd) < 0) vpDirW = scaleV(vpDirW, -1);

  const lines = [];
  let n = 0;
  for (const e of pairs) {
    // 边在外接盒局部（相对 wire center）
    const a0 = [e.a[0] + cx, e.a[1] + cy, e.a[2] + cz];
    const b0 = [e.b[0] + cx, e.b[1] + cy, e.b[2] + cz];
    const wa = localToWorldPoint(item, a0);
    const wbW = localToWorldPoint(item, b0);
    const da = distSq(wa, camPos);
    const db = distSq(wbW, camPos);
    let nearL = da <= db ? a0.slice() : b0.slice();
    let farL = da <= db ? b0.slice() : a0.slice();
    let edgeDirL = norm(sub(farL, nearL));
    if (len(edgeDirL) < 1e-8) continue;
    let edgeDirW = norm(localToWorldDir(item, edgeDirL));
    if (dot(edgeDirW, vpDirW) < 0) {
      const tmp = nearL;
      nearL = farL;
      farL = tmp;
      edgeDirL = scaleV(edgeDirL, -1);
    }
    const edgeLenL = len(sub(farL, nearL));
    const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
    const extendLocal = worldExtend / worldPerLocal;
    const outward = liftOutward(nearL, farL, edgeDirL, liftLocal);
    const p0 = add(nearL, outward);
    const p1 = add(p0, scaleV(edgeDirL, edgeLenL + extendLocal));
    n += 1;
    lines.push({
      id: 'sl_1209_' + style.id + '_i' + idx + '_' + n,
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
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1209_') && x.endsWith('.json'));
  if (!f) throw new Error('1209 not found');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!Array.isArray(data.items) || !data.items.length) throw new Error('no items');

  const camPos = (data.camera && data.camera.pos) || [0, 6, 26];
  const camTarget = (data.camera && data.camera.target) || [0, 5, 0];
  const camFwd = norm(sub(camTarget, camPos));

  let lined = 0;
  let hosts = 0;
  data.items.forEach((item, idx) => {
    if (!item.geometryAssist || !Array.isArray(item.geometryAssist.wireBoxes) || !item.geometryAssist.wireBoxes.length) {
      console.warn('skip no wireBox', idx, item.url);
      return;
    }
    const wb = item.geometryAssist.wireBoxes[0];
    const style = lineStyleForYaw(item.rot && item.rot[1]);
    const lines = buildSolidLines(item, wb, style, idx, camPos, camFwd);
    item.geometryAssist.solidLines = lines;
    hosts += 1;
    lined += lines.length;
  });

  if (!data.meta) data.meta = {};
  if (!data.meta.perspectiveGuides) data.meta.perspectiveGuides = {};
  const pg = data.meta.perspectiveGuides;
  pg.enabled = true;
  pg.showHorizon = true;
  pg.showGaze = true;
  pg.showVp = true;
  pg.showVpLabel = true;
  pg.showEdges = false;
  pg._note = '用户手调外接盒后烘焙 solidLines；A房+箱 / B马 / C阿努比斯';

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(
    JSON.stringify(
      {
        ok: true,
        file: f,
        hosts,
        lines: lined,
        items: data.items.map((it) => ({
          name: (it.url || '').split('/').pop(),
          yaw: Math.round(((it.rot && it.rot[1]) || 0) / DEG),
          wb: !!(it.geometryAssist && it.geometryAssist.wireBoxes && it.geometryAssist.wireBoxes.length),
          sl: (it.geometryAssist && it.geometryAssist.solidLines && it.geometryAssist.solidLines.length) || 0,
          color: it.geometryAssist && it.geometryAssist.solidLines && it.geometryAssist.solidLines[0] && it.geometryAssist.solidLines[0].color
        }))
      },
      null,
      2
    )
  );
}

main();
