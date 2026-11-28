/**
 * 1210～1212：量局部 AABB → 贴地 → 写 wireBoxes + solidLines（不改 yaw / 不强制统一体量）。
 * 组色来自同目录 {uid}_bake-plan.json。
 *
 * 用法：UIDS=1210,1211,1212 node scripts/bake-exit-scenes-assist.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const PAD = 1.04;
const GROUND_Y = 0;
const PORT = process.env.PORT || '18080';
const UIDS = String(process.env.UIDS || '1210,1211,1212')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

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
function edgePairsLocal(hx, hy, hz) {
  return [
    { a: [-hx, -hy, -hz], b: [-hx, -hy, hz] },
    { a: [hx, -hy, -hz], b: [hx, -hy, hz] },
    { a: [-hx, hy, -hz], b: [-hx, hy, hz] },
    { a: [hx, hy, -hz], b: [hx, hy, hz] }
  ];
}

function buildSolidLines(item, half, meta, idx) {
  const hx = half[0];
  const hy = half[1];
  const hz = half[2];
  const pairs = edgePairsLocal(hx, hy, hz);
  const worldR = 0.004;
  const haloR = 0.0068;
  const worldExtend = 48;
  const color = meta.lineColor || '#e0b700';
  const sc = item.scale || [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;
  const lines = [];
  let n = 0;
  for (const pair of pairs) {
    const nearL = pair.a;
    const farL = pair.b;
    const edgeDirL = norm(sub(farL, nearL));
    if (len(edgeDirL) < 1e-8) continue;
    const edgeLenL = len(sub(farL, nearL));
    const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
    const extendLocal = worldExtend / worldPerLocal;
    const outward = liftOutward(nearL, farL, edgeDirL, liftLocal);
    const p0 = add(nearL, outward);
    const p1 = add(p0, scaleV(edgeDirL, edgeLenL + extendLocal));
    n += 1;
    lines.push({
      id: 'sl_' + meta.uid + '_' + (meta.groupId || 'g') + '_i' + idx + '_' + n,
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

async function measureUid(page, uid) {
  const idx = await page.evaluate(
    (u) => (window.customScenes || []).findIndex((s) => s && String(s.uid) === String(u)),
    uid
  );
  if (idx < 0) throw new Error('scene not found ' + uid);
  await page.evaluate(async (i) => {
    await window.switchScene(i);
  }, idx);
  for (let i = 0; i < 120; i++) {
    const st = await page.evaluate((u) => ({
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }), uid);
    if (!st.loading && String(st.uid) === String(uid)) break;
    await page.waitForTimeout(400);
  }
  for (let i = 0; i < 80; i++) {
    const st = await page.evaluate(() => {
      const host = window.__solidHost;
      const sg = host && host.getSceneGroup && host.getSceneGroup();
      let n = 0;
      if (sg) {
        sg.children.forEach((c) => {
          if (c && c.userData && (c.userData.type === 'glb' || c.userData.type === 'builtin')) n += 1;
        });
      }
      return {
        n,
        want: ((window.currentSceneData && window.currentSceneData.items) || []).length,
        loading: !!window.isLoadingScene
      };
    });
    if (!st.loading && st.n >= Math.max(1, st.want - 1)) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(1200);

  return page.evaluate(() => {
    const host = window.__solidHost;
    const THREE = (host && host.getTHREE && host.getTHREE()) || window.THREE;
    const group = (host && host.getSceneGroup && host.getSceneGroup()) || window.sceneGroup;
    if (!THREE || !group) return { ok: false, err: 'no THREE/sceneGroup' };
    const out = [];
    const kids = group.children || [];
    for (let i = 0; i < kids.length; i++) {
      const h = kids[i];
      if (!h || !h.userData) continue;
      if (h.userData.type !== 'glb' && h.userData.type !== 'builtin') continue;
      const box = new THREE.Box3();
      const inv = new THREE.Matrix4();
      const tmp = new THREE.Vector3();
      h.updateWorldMatrix(true, true);
      inv.copy(h.matrixWorld).invert();
      h.traverse((c) => {
        if (!c.isMesh || !c.geometry) return;
        const u = c.userData || {};
        if (
          u.geometryAssistWire ||
          u.geometryAssistRoot ||
          u.geometryAssistProxy ||
          u.geometryAssistStick ||
          u.geometryAssistLine ||
          u.perspectiveGuideStick ||
          u.perspectiveGuides
        ) {
          return;
        }
        const g = c.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        const bb = g.boundingBox;
        if (!bb || bb.isEmpty()) return;
        const m = new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld);
        const min = bb.min;
        const max = bb.max;
        const pts = [
          [min.x, min.y, min.z],
          [max.x, min.y, min.z],
          [min.x, max.y, min.z],
          [max.x, max.y, min.z],
          [min.x, min.y, max.z],
          [max.x, min.y, max.z],
          [min.x, max.y, max.z],
          [max.x, max.y, max.z]
        ];
        for (let p = 0; p < pts.length; p++) {
          tmp.set(pts[p][0], pts[p][1], pts[p][2]).applyMatrix4(m);
          box.expandByPoint(tmp);
        }
      });
      if (box.isEmpty()) {
        out.push({ empty: true, url: h.userData.url || null });
        continue;
      }
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      out.push({
        empty: false,
        url: h.userData.url || null,
        center: [center.x, center.y, center.z],
        size: [size.x, size.y, size.z]
      });
    }
    return { ok: true, n: out.length, out };
  });
}

function applyBake(uid, data, measures, bakePlan) {
  const tags = (bakePlan && bakePlan.items) || [];
  const pool = (measures.out || []).filter((x) => x && !x.empty);
  const used = new Set();
  function take(url) {
    for (let k = 0; k < pool.length; k++) {
      if (used.has(k)) continue;
      if (pool[k].url === url) {
        used.add(k);
        return pool[k];
      }
    }
    return null;
  }

  let wired = 0;
  let lined = 0;
  data.items.forEach((item, idx) => {
    const m = take(item.url);
    if (!m) {
      console.warn(uid, 'no measure', item.url);
      return;
    }
    const meta = Object.assign({ uid: String(uid), groupId: 'g', lineColor: '#e0b700' }, tags[idx] || {});
    const cx = Number(m.center[0].toFixed(5));
    const cy = Number(m.center[1].toFixed(5));
    const cz = Number(m.center[2].toFixed(5));
    const rawSx = Math.max(0.05, m.size[0]);
    const rawSy = Math.max(0.05, m.size[1]);
    const rawSz = Math.max(0.05, m.size[2]);
    const sx = Number((rawSx * PAD).toFixed(5));
    const sy = Number((rawSy * PAD).toFixed(5));
    const sz = Number((rawSz * PAD).toFixed(5));

    const hx = rawSx * 0.5;
    const hy = rawSy * 0.5;
    const hz = rawSz * 0.5;
    const corners = [];
    for (const ox of [-1, 1]) {
      for (const oy of [-1, 1]) {
        for (const oz of [-1, 1]) {
          corners.push([cx + ox * hx, cy + oy * hy, cz + oz * hz]);
        }
      }
    }
    const probe = {
      scale: item.scale,
      rot: item.rot,
      pos: [item.pos[0], 0, item.pos[2]]
    };
    let minWorldY = Infinity;
    for (let c = 0; c < corners.length; c++) {
      const w = localToWorldPoint(probe, corners[c]);
      if (w[1] < minWorldY) minWorldY = w[1];
    }
    item.pos = [
      Number(item.pos[0].toFixed(4)),
      Number((GROUND_Y - minWorldY).toFixed(4)),
      Number(item.pos[2].toFixed(4))
    ];

    const wb = {
      id: 'wb_' + uid + '_' + (meta.groupId || 'g') + '_i' + idx,
      center: [cx, cy, cz],
      size: [sx, sy, sz],
      rotation: [0, 0, 0],
      lineRadius: 0.004,
      color: meta.lineColor || '#e0b700',
      visible: true
    };
    const half = [sx * 0.5, sy * 0.5, sz * 0.5];
    const linesRaw = buildSolidLines(item, half, meta, idx);
    const lines = linesRaw.map((ln) => ({
      ...ln,
      a: [ln.a[0] + cx, ln.a[1] + cy, ln.a[2] + cz],
      b: [ln.b[0] + cx, ln.b[1] + cy, ln.b[2] + cz]
    }));
    item.geometryAssist = { wireBoxes: [wb], solidLines: lines };
    wired += 1;
    lined += lines.length;
  });

  if (data.meta && data.meta.perspectiveGuides) {
    data.meta.perspectiveGuides._note =
      '出馆喜剧场：贴地+外接盒+Z向平行助线；组色 A黄/B青/C橙';
  }
  return { wired, lined };
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(180000);
  await page.goto(`http://127.0.0.1:${PORT}/Solid?sandbox=geometry&skipPerf=1&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });
  for (let i = 0; i < 90; i++) {
    const n = await page.evaluate(() => (window.customScenes || []).length);
    if (n > 0) break;
    await page.waitForTimeout(500);
  }

  const report = [];
  for (const uid of UIDS) {
    const f = fs.readdirSync(DIR).find((x) => x.startsWith(uid + '_') && x.endsWith('.json') && !x.includes('bake-plan'));
    if (!f) {
      report.push({ uid, ok: false, reason: 'file-missing' });
      continue;
    }
    const full = path.join(DIR, f);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    const planPath = path.join(
      repoRoot,
      '.cursor',
      'browser-automation',
      'runs',
      'perspective-exit',
      uid + '_bake-plan.json'
    );
    const bakePlan = fs.existsSync(planPath)
      ? JSON.parse(fs.readFileSync(planPath, 'utf8'))
      : { items: [] };

    const measures = await measureUid(page, uid);
    if (!measures || !measures.ok) {
      report.push({ uid, ok: false, reason: 'measure', measures });
      continue;
    }
    const stats = applyBake(uid, data, measures, bakePlan);
    fs.writeFileSync(full, JSON.stringify(data));
    report.push({ uid, ok: true, file: f, measured: measures.n, ...stats });
    console.log('[bake]', uid, stats);
  }

  await browser.close();
  console.log(JSON.stringify({ ok: report.every((r) => r.ok), report }, null, 2));
  if (!report.every((r) => r.ok)) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
