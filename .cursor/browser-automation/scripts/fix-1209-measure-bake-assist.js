/**
 * 1209 第二步：进 Solid 量各 GLB 局部 AABB → 贴地 → 写 wireBoxes + solidLines
 * 前置：已跑 fix-1209-boxed-shapes.js
 *
 * 用法：node scripts/fix-1209-measure-bake-assist.js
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

function buildSolidLines(item, half, meta, idx, camPos, camFwd) {
  const hx = half[0] * PAD;
  const hy = half[1] * PAD;
  const hz = half[2] * PAD;
  const pairs = edgePairsLocal(hx, hy, hz, meta.edgeAxis);
  const worldR = 0.007;
  const haloR = 0.012;
  const worldExtend = typeof meta.worldExtend === 'number' ? meta.worldExtend : 48;
  const color = meta.lineColor || '#e0b700';
  const sc = item.scale || [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.006) / avgScale;
  const lines = [];
  let n = 0;

  if (!meta.converge) {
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
      const halfLen = edgeLenL * 0.5;
      const p0 = add(add(m, outward), scaleV(edgeDirL, -(halfLen + extendLocal)));
      const p1 = add(add(m, outward), scaleV(edgeDirL, +(halfLen + extendLocal)));
      n += 1;
      lines.push({
        id: 'sl_1209_' + (meta.groupId || 'g') + '_i' + idx + '_' + n,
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
    localToWorldDir(item, meta.edgeAxis === 'x' ? [1, 0, 0] : [0, 0, 1])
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
    }
    const edgeLenL = len(sub(farL, nearL));
    const worldPerLocal = Math.max(1e-6, len(localToWorldDir(item, edgeDirL)));
    const extendLocal = worldExtend / worldPerLocal;
    const outward = liftOutward(nearL, farL, edgeDirL, liftLocal);
    const p0 = add(nearL, outward);
    const p1 = add(p0, scaleV(edgeDirL, edgeLenL + extendLocal));
    n += 1;
    lines.push({
      id: 'sl_1209_' + (meta.groupId || 'g') + '_i' + idx + '_' + n,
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

async function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1209_') && x.endsWith('.json'));
  if (!f) throw new Error('1209 not found');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!Array.isArray(data.items) || !data.items.length) throw new Error('no items');

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(120000);
  const url = 'http://127.0.0.1:18080/Solid?sandbox=geometry&uid=1209&_=' + Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });

  for (let i = 0; i < 90; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n > 0 && String(st.uid) === '1209' && !st.loading) break;
    if (st.n > 0 && String(st.uid) !== '1209') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1209')
      );
      if (idx >= 0) {
        await page.evaluate(async (i) => {
          await window.switchScene(i);
        }, idx);
      }
    }
    await page.waitForTimeout(800);
  }
  // GLB 解密加载较慢：等到场景里 glb 数对齐
  for (let i = 0; i < 60; i++) {
    const st = await page.evaluate(() => {
      const host = window.__solidHost;
      const sg = host && host.getSceneGroup && host.getSceneGroup();
      let n = 0;
      if (sg) {
        sg.children.forEach((c) => {
          if (c && c.userData && (c.userData.type === 'glb' || c.userData.type === 'builtin')) n += 1;
        });
      }
      return { n, want: (window.currentSceneData && window.currentSceneData.items || []).length, loading: !!window.isLoadingScene };
    });
    if (!st.loading && st.n >= Math.max(1, st.want - 1)) break;
    await page.waitForTimeout(1000);
  }
  await page.waitForTimeout(1500);

  const measures = await page.evaluate(() => {
    const host = window.__solidHost;
    const THREE = (host && host.getTHREE && host.getTHREE()) || window.THREE;
    const group = (host && host.getSceneGroup && host.getSceneGroup()) || window.sceneGroup;
    if (!THREE || !group) return { ok: false, err: 'no THREE/sceneGroup', hasHost: !!host };
    const out = [];
    const kids = group.children || [];
    for (let i = 0; i < kids.length; i++) {
      const host = kids[i];
      if (!host || !host.userData) continue;
      if (host.userData.type !== 'glb' && host.userData.type !== 'builtin') continue;

      // 局部 AABB（相对 host，与 GeometryAssist.localAABBOfObject 同口径）
      const box = new THREE.Box3();
      const inv = new THREE.Matrix4();
      const tmp = new THREE.Vector3();
      host.updateWorldMatrix(true, true);
      inv.copy(host.matrixWorld).invert();
      host.traverse((c) => {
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
        out.push({ i, empty: true, url: host.userData.url || null });
        continue;
      }
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);

      // 世界底/顶：只用主体局部 AABB 八角，不把助线/代理算进去
      const min = box.min;
      const max = box.max;
      const corners = [
        [min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [max.x, max.y, min.z],
        [min.x, min.y, max.z], [max.x, min.y, max.z], [min.x, max.y, max.z], [max.x, max.y, max.z]
      ];
      let worldMinY = Infinity;
      let worldMaxY = -Infinity;
      const w = new THREE.Vector3();
      for (let c = 0; c < corners.length; c++) {
        w.set(corners[c][0], corners[c][1], corners[c][2]).applyMatrix4(host.matrixWorld);
        if (w.y < worldMinY) worldMinY = w.y;
        if (w.y > worldMaxY) worldMaxY = w.y;
      }
      out.push({
        i,
        empty: false,
        url: host.userData.url || null,
        center: [center.x, center.y, center.z],
        size: [size.x, size.y, size.z],
        worldMinY,
        worldMaxY,
        pos: host.position.toArray()
      });
    }
    return { ok: true, n: out.length, out };
  });

  await browser.close();

  if (!measures || !measures.ok) {
    throw new Error('measure failed: ' + JSON.stringify(measures));
  }

  const camPos = (data.camera && data.camera.pos) || [0, 6, 24];
  const camTarget = (data.camera && data.camera.target) || [0, 6, 0];
  const camFwd = norm(sub(camTarget, camPos));

  let wired = 0;
  let lined = 0;
  // GLB 异步进场，sceneGroup 顺序不一定等于 items；按 url 出现次序一一配对
  const pool = (measures.out || []).filter((x) => x && !x.empty);
  const used = new Set();
  function takeMeasureFor(url) {
    for (let k = 0; k < pool.length; k++) {
      if (used.has(k)) continue;
      if (pool[k].url === url) {
        used.add(k);
        return pool[k];
      }
    }
    console.warn('no exact url measure for', url);
    return null;
  }

  data.items.forEach((item, idx) => {
    const m = takeMeasureFor(item.url);
    if (!m) {
      console.warn('skip empty aabb', idx, item.url);
      return;
    }

    const meta = item._layout || {};
    const cx = Number(m.center[0].toFixed(5));
    const cy = Number(m.center[1].toFixed(5));
    const cz = Number(m.center[2].toFixed(5));
    // 局部 AABB 为 host 未缩放空间；按最长边目标世界尺寸反推统一 scale
    const rawSx = Math.max(0.05, m.size[0]);
    const rawSy = Math.max(0.05, m.size[1]);
    const rawSz = Math.max(0.05, m.size[2]);
    const localMax = Math.max(rawSx, rawSy, rawSz);
    const TARGET_WORLD =
      typeof meta.targetWorld === 'number' && meta.targetWorld > 0.2
        ? meta.targetWorld
        : 2.0;
    const sNew = Number((TARGET_WORLD / localMax).toFixed(4));
    item.scale = [sNew, sNew, sNew];

    const sx = Number((rawSx * PAD).toFixed(5));
    const sy = Number((rawSy * PAD).toFixed(5));
    const sz = Number((rawSz * PAD).toFixed(5));

    // 贴地：只用局部 AABB + 新 scale/yaw，假定 pos.y=0 时算世界最低点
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
    const sitY = GROUND_Y - minWorldY;
    item.pos = [
      Number(item.pos[0].toFixed(4)),
      Number(sitY.toFixed(4)),
      Number(item.pos[2].toFixed(4))
    ];

    if (meta.skipAssist) {
      // 布置阶段：只贴地+比例，外接盒/助线留给人工
      if (item.geometryAssist) delete item.geometryAssist;
      if (item.dashedLines) delete item.dashedLines;
      delete item._layout;
      return;
    }

    const wb = {
      id: 'wb_1209_' + (meta.groupId || 'g') + '_i' + idx,
      center: [cx, cy, cz],
      size: [sx, sy, sz],
      rotation: [0, 0, 0],
      lineRadius: 0.007,
      color: meta.wireColor || '#c9a227',
      visible: true
    };

    // solidLines 在宿主局部：半轴相对 wire center
    const half = [sx * 0.5, sy * 0.5, sz * 0.5];
    // buildSolidLines 假设中心在原点，需把边平移到 center
    const linesRaw = buildSolidLines(
      item,
      half,
      meta,
      idx,
      camPos,
      camFwd
    );
    const lines = linesRaw.map((ln) => ({
      ...ln,
      a: [ln.a[0] + cx, ln.a[1] + cy, ln.a[2] + cz],
      b: [ln.b[0] + cx, ln.b[1] + cy, ln.b[2] + cz]
    }));

    item.geometryAssist = { wireBoxes: [wb], solidLines: lines };
    wired += 1;
    lined += lines.length;
    // 生产字段清理
    delete item._layout;
    if (item.dashedLines) delete item.dashedLines;
  });

  if (data.meta && data.meta.perspectiveGuides) {
    const anyAssist = (data.items || []).some(
      (it) => it.geometryAssist && (
        (it.geometryAssist.wireBoxes && it.geometryAssist.wireBoxes.length) ||
        (it.geometryAssist.solidLines && it.geometryAssist.solidLines.length)
      )
    );
    data.meta.perspectiveGuides._note = anyAssist
      ? '装盒子：GLB贴地 pitch0；灭点在视平线；wireBoxes/solidLines 已烘焙'
      : '装盒子布置阶段：仅模型贴地+比例；无 wireBoxes/solidLines；灭点按宿主朝向标';
  }

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(
    JSON.stringify(
      {
        ok: true,
        step: 'measure-bake',
        file: f,
        measured: measures.n,
        wired,
        lined,
        sample: data.items[0] && {
          url: data.items[0].url,
          pos: data.items[0].pos,
          wb: data.items[0].geometryAssist && data.items[0].geometryAssist.wireBoxes[0]
        }
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
