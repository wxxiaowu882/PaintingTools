/**
 * 1210～1212：按出馆口径烘焙外接盒 + 平行助线。
 * - 不改 pos / rot / scale / camera（保留手调）
 * - 球：不装盒（无棱无朝向）
 * - 圆柱/圆桶/酒杯（立或躺）：一律装外接盒——端面透视方框作画圆脚手架；椭圆贴四边中点，短轴顺桶轴、长轴垂直短轴
 * - 平行边与视线水平夹角 > 75°：只装盒、不加 solidLines（灭点太远无意义）
 * - 有棱物件：AABB 外接盒 + 沿更「进深」轴的平行助线；组色按 yaw
 *
 * 用法：UIDS=1210,1211,1212 PORT=18080 node scripts/bake-exit-scenes-assist-v3.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const PAD = 1.04;
const PORT = process.env.PORT || '18080';
const DEG = Math.PI / 180;
const NEAR_RIGHT_DEG = 75; // 夹角超过此值 → 不加平行助线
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
/** 世界方向 → 宿主局部方向（逆欧拉 rz→ry→rx） */
function worldToHostDir(item, w) {
  const r = item.rot || [0, 0, 0];
  const rx = r[0] || 0;
  const ry = r[1] || 0;
  const rz = r[2] || 0;
  let x = w[0];
  let y = w[1];
  let z = w[2];
  // inv rz
  let x1 = x * Math.cos(rz) + y * Math.sin(rz);
  let y1 = -x * Math.sin(rz) + y * Math.cos(rz);
  let z1 = z;
  // inv ry
  let x2 = x1 * Math.cos(ry) - z1 * Math.sin(ry);
  let z2 = x1 * Math.sin(ry) + z1 * Math.cos(ry);
  let y2 = y1;
  // inv rx
  let y3 = y2 * Math.cos(rx) + z2 * Math.sin(rx);
  let z3 = -y2 * Math.sin(rx) + z2 * Math.cos(rx);
  let x3 = x2;
  return [x3, y3, z3];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function liftOutward(nearL, farL, edgeDirL, liftLocal) {
  const m = mid(nearL, farL);
  let outward = sub(m, scaleV(edgeDirL, dot(m, edgeDirL)));
  if (len(outward) > 1e-8) return scaleV(norm(outward), liftLocal);
  return [0, 0, 0];
}
/** 三维夹角（0=与视线平行，90=垂直）——选助线棱用这个，不用只看水平 */
function angleToGazeDeg(dirW, camFwd) {
  const e = norm(dirW);
  const g = norm(camFwd);
  if (len(e) < 1e-8 || len(g) < 1e-8) return 90;
  const d = Math.min(1, Math.max(0, Math.abs(dot(e, g))));
  return Math.acos(d) / DEG;
}
function edgePairsLocal(hx, hy, hz, axis) {
  const a = String(axis || 'z').toLowerCase();
  if (a === 'x') {
    return [
      { a: [-hx, -hy, -hz], b: [hx, -hy, -hz] },
      { a: [-hx, -hy, hz], b: [hx, -hy, hz] },
      { a: [-hx, hy, -hz], b: [hx, hy, -hz] },
      { a: [-hx, hy, hz], b: [hx, hy, hz] }
    ];
  }
  if (a === 'y') {
    return [
      { a: [-hx, -hy, -hz], b: [-hx, hy, -hz] },
      { a: [hx, -hy, -hz], b: [hx, hy, -hz] },
      { a: [-hx, -hy, hz], b: [-hx, hy, hz] },
      { a: [hx, -hy, hz], b: [hx, hy, hz] }
    ];
  }
  return [
    { a: [-hx, -hy, -hz], b: [-hx, -hy, hz] },
    { a: [hx, -hy, -hz], b: [hx, -hy, hz] },
    { a: [-hx, hy, -hz], b: [-hx, hy, hz] },
    { a: [hx, hy, -hz], b: [hx, hy, hz] }
  ];
}

/** 球不装盒；圆柱/桶/杯与有棱件一律装盒 */
function assistKind(url) {
  const u = String(url || '');
  if (/球体|圆球/.test(u)) return 'sphere';
  if (/木桶|酒杯/.test(u)) return 'cylinder';
  return 'box';
}

function styleForYaw(yawRad) {
  const y = ((yawRad || 0) / DEG + 540) % 360 - 180;
  if (y >= 40) return { id: 'B', color: '#4db8e8' };
  if (y <= -20) return { id: 'C', color: '#ff4d12' };
  return { id: 'A', color: '#ffd400' };
}

/**
 * 圆柱外接盒：绕桶轴旋转，使端面方框对齐椭圆长短轴。
 * 短轴（minor）= 视线在端面内的投影；长轴（major）= 轴 × minor。
 * 模型轴默认局部 Y（立/躺都由 item.rot 带到世界）。
 */
function orientCylinderWireBox(item, camFwd, center, size) {
  const N = [0, 1, 0]; // 宿主局部桶轴
  const fwdH = worldToHostDir(item, camFwd);
  let minor = sub(fwdH, scaleV(N, dot(fwdH, N)));
  if (len(minor) < 1e-6) {
    const rightW = norm(cross(camFwd, [0, 1, 0]));
    const fallback = len(rightW) > 1e-6 ? rightW : [1, 0, 0];
    minor = worldToHostDir(item, fallback);
    minor = sub(minor, scaleV(N, dot(minor, N)));
  }
  minor = norm(minor);
  let major = cross(N, minor);
  if (len(major) < 1e-6) major = [1, 0, 0];
  major = norm(major);
  // 右手系：X=major, Y=N, Z=minor → 纯绕 Y 的欧拉
  // rotateY(α)·[1,0,0] = [cosα, 0, -sinα] = major
  const mx = major[0];
  const mz = major[2];
  const alpha = Math.atan2(-mz, mx);
  const radial = Math.max(size[0], size[2], 0.05);
  const height = Math.max(size[1], 0.05);
  return {
    rotation: [0, Number(alpha.toFixed(5)), 0],
    size: [
      Number((radial * PAD).toFixed(5)),
      Number((height * PAD).toFixed(5)),
      Number((radial * PAD).toFixed(5))
    ],
    center: center.slice(),
    major,
    minor,
    axisLocal: N
  };
}

/** 在外接盒局部三轴中，选与视线三维夹角最小的 */
function pickAxisFromWire(item, wb, camFwd) {
  const wr = wb.rotation || [0, 0, 0];
  const axes = [
    { axis: 'x', local: rotateXYZ([1, 0, 0], wr[0], wr[1], wr[2]) },
    { axis: 'y', local: rotateXYZ([0, 1, 0], wr[0], wr[1], wr[2]) },
    { axis: 'z', local: rotateXYZ([0, 0, 1], wr[0], wr[1], wr[2]) }
  ];
  let best = null;
  for (const a of axes) {
    const ang = angleToGazeDeg(localToWorldDir(item, a.local), camFwd);
    if (!best || ang < best.angle) best = { axis: a.axis, angle: ang, local: a.local };
  }
  return best;
}

function buildSolidLines(item, wb, style, idx, camPos, camFwd, axis) {
  const cx = Number(wb.center[0]) || 0;
  const cy = Number(wb.center[1]) || 0;
  const cz = Number(wb.center[2]) || 0;
  const wr = wb.rotation || [0, 0, 0];
  const sx = Math.max(0.05, Number(wb.size[0]) || 1);
  const sy = Math.max(0.05, Number(wb.size[1]) || 1);
  const sz = Math.max(0.05, Number(wb.size[2]) || 1);
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const pairs = edgePairsLocal(hx, hy, hz, axis);
  const worldR = typeof wb.lineRadius === 'number' ? Math.max(0.003, wb.lineRadius) : 0.004;
  const haloR = worldR * 1.7;
  const worldExtend = 48;
  const color = style.color;
  const sc = item.scale || [1, 1, 1];
  const avgScale = Math.max(1e-6, (Math.abs(sc[0]) + Math.abs(sc[1]) + Math.abs(sc[2])) / 3);
  const liftLocal = (worldR * 1.35 + 0.004) / avgScale;

  function wireToHost(rel) {
    const rw = rotateXYZ(rel, wr[0] || 0, wr[1] || 0, wr[2] || 0);
    return [rw[0] + cx, rw[1] + cy, rw[2] + cz];
  }

  const axisRel =
    axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
  const axisHost = rotateXYZ(axisRel, wr[0] || 0, wr[1] || 0, wr[2] || 0);
  let vpDirW = norm(localToWorldDir(item, axisHost));
  if (dot(vpDirW, camFwd) < 0) vpDirW = scaleV(vpDirW, -1);

  const lines = [];
  let n = 0;
  for (const e of pairs) {
    const a0 = wireToHost(e.a);
    const b0 = wireToHost(e.b);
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
      id: 'sl_' + style.id + '_i' + idx + '_' + n,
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

const RULE_NOTE =
  '出馆口径：有棱件与圆柱/圆桶皆装盒+助线；圆截面用端面透视方框画椭圆（贴四边中点；短轴顺轴、长轴垂直短轴）；近直角不加平行助线；球不装盒。';

const RULE_HTML =
  '<br><br><strong style="color: rgb(255, 217, 102);">本场助线规则</strong><br>' +
  '1. 有棱的箱子/凳/动物等：外接盒 + 平行助线（同色≈可共灭点）。<br>' +
  '2. <strong>圆柱 / 圆桶 / 酒杯</strong>（立着或躺着都一样）：<strong>都要外接盒</strong>。侧面虽无「前后」偏好，但盒的端面是透视正方形（或矩形），用来画圆截面：椭圆<strong>贴住四边中点</strong>；' +
  '<strong>短轴顺着桶轴</strong>（画面上穿过圆心的那条方向），<strong>长轴在画面上与短轴垂直</strong>——这是透视压扁，不是随便画的。<br>' +
  '3. 平行边和视线夹角很大（接近直角）时，灭点飞出画面——<strong>不必画平行助线</strong>。<br>' +
  '4. 球体无棱无朝向，不装外接盒。';

const RULE_PLAIN =
  '助线规则：有棱件与圆柱/圆桶皆装盒；圆截面——椭圆贴端面方框四边中点，短轴顺桶轴、长轴垂直短轴；近直角不加平行助线；球不装盒。';

function patchCopy(data) {
  data.meta = data.meta || {};
  if (data.meta.perspectiveGuides) {
    data.meta.perspectiveGuides.enabled = true;
    data.meta.perspectiveGuides.showHorizon = true;
    data.meta.perspectiveGuides.showGaze = true;
    data.meta.perspectiveGuides.showVp = true;
    data.meta.perspectiveGuides.showVpLabel = true;
    data.meta.perspectiveGuides.showEdges = false;
    data.meta.perspectiveGuides._note = RULE_NOTE;
  }
  let rich = String(data.meta.keyPointsRich || '');
  if (/本场助线规则/.test(rich)) {
    rich = rich.replace(
      /<br><br><strong[^>]*>本场助线规则<\/strong><br>[\s\S]*?(?=<br><br><strong[^>]*>复习三步<\/strong>|$)/,
      RULE_HTML
    );
  } else {
    const replaced = rich.replace(
      /(<strong[^>]*>本场状态<\/strong>：[\s\S]*?)(<br><br><strong[^>]*>复习三步<\/strong>)/,
      '$1' + RULE_HTML + '$2'
    );
    rich = replaced === rich ? rich + RULE_HTML : replaced;
  }
  data.meta.keyPointsRich = rich;

  let plain = String(data.meta.keyPoints || '');
  if (/助线规则/.test(plain)) {
    plain = plain.replace(/\n*\n助线规则：[\s\S]*$/, '\n\n' + RULE_PLAIN);
  } else {
    plain = plain + '\n\n' + RULE_PLAIN;
  }
  data.meta.keyPoints = plain;

  const d = String(data.meta.detail || '');
  if (!/助线已加/.test(d)) {
    data.meta.detail = d.replace(/（单件布置中）/, '（助线已加）').replace(/无助线，先手调。/, '已按口径加外接盒/助线。');
    if (!/助线已加/.test(String(data.meta.detail || ''))) {
      data.meta.detail = (data.meta.detail || '') + '\n助线已加。';
    }
  }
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

function applyBake(uid, data, measures) {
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

  const camPos = (data.camera && data.camera.pos) || [0, 6, 18];
  const camTarget = (data.camera && data.camera.target) || [0, 6, 2];
  const camFwd = norm(sub(camTarget, camPos));

  const report = [];
  let wired = 0;
  let lined = 0;
  let skippedCyl = 0;
  let skippedNearRight = 0;

  data.items.forEach((item, idx) => {
    const kind = assistKind(item.url);
    delete item.geometryAssist;
    delete item.dashedLines;

    if (kind === 'sphere') {
      skippedCyl += 1;
      report.push({
        i: idx,
        name: path.basename(item.url || ''),
        kind,
        wire: false,
        lines: 0,
        reason: 'sphere-no-box'
      });
      return;
    }

    const m = take(item.url);
    if (!m) {
      report.push({ i: idx, name: path.basename(item.url || ''), err: 'no-measure' });
      return;
    }

    const style = styleForYaw(item.rot && item.rot[1]);
    const cx = Number(m.center[0].toFixed(5));
    const cy = Number(m.center[1].toFixed(5));
    const cz = Number(m.center[2].toFixed(5));
    const center = [cx, cy, cz];
    const rawSize = [
      Math.max(0.05, m.size[0]),
      Math.max(0.05, m.size[1]),
      Math.max(0.05, m.size[2])
    ];

    let wb;
    if (kind === 'cylinder') {
      const ori = orientCylinderWireBox(item, camFwd, center, rawSize);
      wb = {
        id: 'wb_' + uid + '_' + style.id + '_i' + idx,
        center: ori.center,
        size: ori.size,
        rotation: ori.rotation,
        lineRadius: 0.004,
        color: style.color,
        visible: true
      };
    } else {
      wb = {
        id: 'wb_' + uid + '_' + style.id + '_i' + idx,
        center,
        size: [
          Number((rawSize[0] * PAD).toFixed(5)),
          Number((rawSize[1] * PAD).toFixed(5)),
          Number((rawSize[2] * PAD).toFixed(5))
        ],
        rotation: [0, 0, 0],
        lineRadius: 0.004,
        color: style.color,
        visible: true
      };
    }

    const pick = pickAxisFromWire(item, wb, camFwd);
    let lines = [];
    let skipReason = null;
    if (!pick || pick.angle > NEAR_RIGHT_DEG) {
      skippedNearRight += 1;
      skipReason = 'near-right-angle-' + Math.round((pick && pick.angle) || 90) + 'deg';
    } else {
      lines = buildSolidLines(item, wb, style, idx, camPos, camFwd, pick.axis);
      lined += lines.length;
    }

    item.geometryAssist = { wireBoxes: [wb], solidLines: lines };
    wired += 1;
    report.push({
      i: idx,
      name: path.basename(item.url || ''),
      kind,
      group: style.id,
      color: style.color,
      yaw: Math.round(((item.rot && item.rot[1]) || 0) / DEG),
      wbYawDeg: Math.round(((wb.rotation && wb.rotation[1]) || 0) / DEG),
      axis: pick && pick.axis,
      angleGaze: pick ? Math.round(pick.angle) : null,
      wire: true,
      lines: lines.length,
      reason: skipReason
    });
  });

  patchCopy(data);
  return { wired, lined, skippedCyl, skippedNearRight, report };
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

  const all = [];
  for (const uid of UIDS) {
    const f = fs.readdirSync(DIR).find((x) => x.startsWith(uid + '_') && x.endsWith('.json') && !x.includes('bake-plan'));
    if (!f) {
      all.push({ uid, ok: false, reason: 'file-missing' });
      continue;
    }
    const full = path.join(DIR, f);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    const measures = await measureUid(page, uid);
    if (!measures || !measures.ok) {
      all.push({ uid, ok: false, reason: 'measure', measures });
      continue;
    }
    const stats = applyBake(uid, data, measures);
    fs.writeFileSync(full, JSON.stringify(data));
    all.push({ uid, ok: true, file: f, measured: measures.n, ...stats });
    console.log('[bake]', uid, {
      wired: stats.wired,
      lined: stats.lined,
      skippedCyl: stats.skippedCyl,
      skippedNearRight: stats.skippedNearRight
    });
  }

  await browser.close();

  const rebuild = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
    encoding: 'utf8'
  });
  if (rebuild.status !== 0) {
    console.error(rebuild.stderr || rebuild.stdout);
    process.exit(1);
  }

  console.log(JSON.stringify({ ok: all.every((r) => r.ok), report: all }, null, 2));
  if (!all.every((r) => r.ok)) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
