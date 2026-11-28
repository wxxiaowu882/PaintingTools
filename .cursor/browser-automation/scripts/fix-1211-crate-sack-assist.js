/**
 * 1211 专项：
 * 1) 木箱单件原始 AABB 过大 → 按目标高度重标定 scale，避免「看不见的巨盒」仍贡献灭点
 * 2) 歪放麻袋：平行助线强制沿物体轴（局部 Y），与盒轴向一致
 * 3) 浏览器内重烤全场助线；灭点已跟 solidLines（PerspectiveGuides）
 *
 * 用法：PORT=18080 node scripts/fix-1211-crate-sack-assist.js
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { chromium } = require('playwright');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const PORT = process.env.PORT || '18080';
const DEG = Math.PI / 180;
const CRATE_TARGET_H = 0.55;
const PAD = 1.04;
const NEAR_RIGHT_DEG = 75;

function styleForYaw(yawRad) {
  const y = ((yawRad || 0) / DEG + 540) % 360 - 180;
  if (y >= 40) return { id: 'B', color: '#4db8e8' };
  if (y <= -20) return { id: 'C', color: '#ff4d12' };
  return { id: 'A', color: '#ffd400' };
}

function assistKind(url) {
  const u = String(url || '');
  if (/木桶|酒杯/.test(u)) return 'cylinder';
  if (/麻袋/.test(u)) return 'sack';
  return 'box';
}

async function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1211_') && x.endsWith('.json'));
  if (!f) throw new Error('1211 missing');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));

  // 清助线后刷新
  data.items.forEach((it) => {
    delete it.geometryAssist;
    delete it.dashedLines;
  });
  fs.writeFileSync(full, JSON.stringify(data));

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(180000);
  await page.goto(
    `http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=1211&skipPerf=1&_=${Date.now()}`,
    { waitUntil: 'domcontentloaded', timeout: 120000 }
  );
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n && String(st.uid) === '1211' && !st.loading) break;
    if (st.n && String(st.uid) !== '1211') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1211')
      );
      if (idx >= 0) await page.evaluate(async (i) => window.switchScene(i), idx);
    }
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(2000);

  // 1) 重标定巨木箱 scale
  const crateFix = await page.evaluate((targetH) => {
    const host = window.__solidHost;
    const THREE = host.getTHREE();
    const sg = host.getSceneGroup();
    const items = window.currentSceneData.items;
    const idx = items.findIndex((it) => /木箱单件01/.test(it.url || ''));
    if (idx < 0) return { ok: false, reason: 'no-crate' };
    let H = null;
    const url = items[idx].url;
    sg.children.forEach((h) => {
      if (h && h.userData && h.userData.url === url) H = h;
    });
    if (!H) return { ok: false, reason: 'no-host' };
    // 局部 AABB（相对宿主，scale=1 时）
    const box = new THREE.Box3();
    const inv = new THREE.Matrix4();
    const tmp = new THREE.Vector3();
    const oldScale = H.scale.x;
    H.scale.set(1, 1, 1);
    H.updateWorldMatrix(true, true);
    inv.copy(H.matrixWorld).invert();
    H.traverse((c) => {
      if (!c.isMesh || !c.geometry) return;
      const u = c.userData || {};
      if (u.geometryAssistWire || u.geometryAssistRoot || u.geometryAssistLine) return;
      if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
      const bb = c.geometry.boundingBox;
      if (!bb || bb.isEmpty()) return;
      const m = new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld);
      const min = bb.min;
      const max = bb.max;
      [
        [min.x, min.y, min.z],
        [max.x, min.y, min.z],
        [min.x, max.y, min.z],
        [max.x, max.y, min.z],
        [min.x, min.y, max.z],
        [max.x, min.y, max.z],
        [min.x, max.y, max.z],
        [max.x, max.y, max.z]
      ].forEach((p) => {
        tmp.set(p[0], p[1], p[2]).applyMatrix4(m);
        box.expandByPoint(tmp);
      });
    });
    H.scale.set(oldScale, oldScale, oldScale);
    H.updateWorldMatrix(true, true);
    if (box.isEmpty()) return { ok: false, reason: 'empty' };
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawH = Math.max(size.y, 1e-4);
    let s = targetH / rawH;
    if (s > 25) s = 25;
    if (s < 1e-4) s = 1e-4;
    s = Number(s.toFixed(4));
    return {
      ok: true,
      idx,
      rawSize: [size.x, size.y, size.z].map((v) => +v.toFixed(3)),
      oldScale,
      newScale: s
    };
  }, CRATE_TARGET_H);

  if (!crateFix.ok) {
    console.error(crateFix);
    process.exit(1);
  }
  data.items[crateFix.idx].scale = [crateFix.newScale, crateFix.newScale, crateFix.newScale];
  // 贴地：先写盘再刷新后量
  fs.writeFileSync(full, JSON.stringify(data));

  await page.goto(
    `http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=1211&skipPerf=1&_=${Date.now()}`,
    { waitUntil: 'domcontentloaded', timeout: 120000 }
  );
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n && String(st.uid) === '1211' && !st.loading) break;
    if (st.n && String(st.uid) !== '1211') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1211')
      );
      if (idx >= 0) await page.evaluate(async (i) => window.switchScene(i), idx);
    }
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(2000);

  // 贴地木箱
  const sit = await page.evaluate(() => {
    const host = window.__solidHost;
    const THREE = host.getTHREE();
    const sg = host.getSceneGroup();
    const items = window.currentSceneData.items;
    const idx = items.findIndex((it) => /木箱单件01/.test(it.url || ''));
    let H = null;
    const url = items[idx].url;
    sg.children.forEach((h) => {
      if (h && h.userData && h.userData.url === url) H = h;
    });
    if (!H) return null;
    const box = new THREE.Box3().setFromObject(H);
    const minY = box.min.y;
    const pos = items[idx].pos.slice();
    pos[1] = Number((0 - minY + (items[idx].pos[1] || 0) - (H.position.y || 0) + (H.position.y || 0)).toFixed(4));
    // simpler: world minY, host pos.y adjustment
    const dy = 0 - minY;
    pos[1] = Number(((items[idx].pos[1] || 0) + dy).toFixed(4));
    return { idx, pos, minY: +minY.toFixed(3), dy: +dy.toFixed(3) };
  });
  if (sit) data.items[sit.idx].pos = sit.pos;

  // 2) 浏览器内烘焙助线（麻袋强制 Y 轴）
  const itemMetas = data.items.map((it, idx) => {
    const style = styleForYaw(it.rot && it.rot[1]);
    return {
      idx,
      url: it.url,
      kind: assistKind(it.url),
      groupId: style.id,
      color: style.color,
      forceAxis: /麻袋/.test(it.url || '') ? 'y' : null
    };
  });

  fs.writeFileSync(full, JSON.stringify(data));
  await page.goto(
    `http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=1211&skipPerf=1&_=${Date.now()}`,
    { waitUntil: 'domcontentloaded', timeout: 120000 }
  );
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n && String(st.uid) === '1211' && !st.loading) break;
    if (st.n && String(st.uid) !== '1211') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1211')
      );
      if (idx >= 0) await page.evaluate(async (i) => window.switchScene(i), idx);
    }
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(2000);

  const baked = await page.evaluate(
    ({ itemMetas, PAD, NEAR_RIGHT_DEG }) => {
      const hostApi = window.__solidHost;
      const THREE = hostApi.getTHREE();
      const group = hostApi.getSceneGroup();
      const cam = hostApi.getCamera();
      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      const camPos = cam.position.clone();
      const hosts = [];
      group.children.forEach((h) => {
        if (h && h.userData && h.userData.type === 'glb') hosts.push(h);
      });
      const used = new Set();
      function take(url) {
        for (let i = 0; i < hosts.length; i++) {
          if (used.has(i)) continue;
          if (hosts[i].userData.url === url) {
            used.add(i);
            return hosts[i];
          }
        }
        return null;
      }
      function measureLocalAABB(h) {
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
            u.geometryAssistLine ||
            u.geometryAssistStick
          )
            return;
          if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
          const bb = c.geometry.boundingBox;
          if (!bb || bb.isEmpty()) return;
          const m = new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld);
          const min = bb.min;
          const max = bb.max;
          [
            [min.x, min.y, min.z],
            [max.x, min.y, min.z],
            [min.x, max.y, min.z],
            [max.x, max.y, min.z],
            [min.x, min.y, max.z],
            [max.x, min.y, max.z],
            [min.x, max.y, max.z],
            [max.x, max.y, max.z]
          ].forEach((p) => {
            tmp.set(p[0], p[1], p[2]).applyMatrix4(m);
            box.expandByPoint(tmp);
          });
        });
        if (box.isEmpty()) return null;
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        return { center: [center.x, center.y, center.z], size: [size.x, size.y, size.z] };
      }
      function edgePairs(hx, hy, hz, axis) {
        if (axis === 'x')
          return [
            { a: [-hx, -hy, -hz], b: [hx, -hy, -hz] },
            { a: [-hx, -hy, hz], b: [hx, -hy, hz] },
            { a: [-hx, hy, -hz], b: [hx, hy, -hz] },
            { a: [-hx, hy, hz], b: [hx, hy, hz] }
          ];
        if (axis === 'y')
          return [
            { a: [-hx, -hy, -hz], b: [-hx, hy, -hz] },
            { a: [hx, -hy, -hz], b: [hx, hy, -hz] },
            { a: [-hx, -hy, hz], b: [-hx, hy, hz] },
            { a: [hx, -hy, hz], b: [hx, hy, hz] }
          ];
        return [
          { a: [-hx, -hy, -hz], b: [-hx, -hy, hz] },
          { a: [hx, -hy, -hz], b: [hx, -hy, hz] },
          { a: [-hx, hy, -hz], b: [-hx, hy, hz] },
          { a: [hx, hy, -hz], b: [hx, hy, hz] }
        ];
      }

      const out = [];
      itemMetas.forEach((meta) => {
        const h = take(meta.url);
        const m = h && measureLocalAABB(h);
        if (!h || !m) {
          out.push({ i: meta.idx, err: 'measure' });
          return;
        }
        const cx = m.center[0];
        const cy = m.center[1];
        const cz = m.center[2];
        let size;
        let wbRot = [0, 0, 0];
        if (meta.kind === 'cylinder') {
          const p0 = camPos.clone();
          const p1 = camPos.clone().add(fwd);
          h.worldToLocal(p0);
          h.worldToLocal(p1);
          const fwdLocal = p1.sub(p0).normalize();
          const N = new THREE.Vector3(0, 1, 0);
          let minor = fwdLocal.clone().addScaledVector(N, -fwdLocal.dot(N));
          if (minor.lengthSq() < 1e-10) minor.set(1, 0, 0);
          minor.normalize();
          const major = new THREE.Vector3().crossVectors(N, minor).normalize();
          const alpha = Math.atan2(-major.z, major.x);
          wbRot = [0, alpha, 0];
          const radial = Math.max(m.size[0], m.size[2], 0.05) * PAD;
          size = [radial, Math.max(m.size[1], 0.05) * PAD, radial];
        } else {
          size = [
            Math.max(0.05, m.size[0]) * PAD,
            Math.max(0.05, m.size[1]) * PAD,
            Math.max(0.05, m.size[2]) * PAD
          ];
        }
        const wbQuat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(wbRot[0], wbRot[1], wbRot[2], 'XYZ')
        );
        const axes = [
          { axis: 'x', v: new THREE.Vector3(1, 0, 0) },
          { axis: 'y', v: new THREE.Vector3(0, 1, 0) },
          { axis: 'z', v: new THREE.Vector3(0, 0, 1) }
        ];
        const scored = axes.map((a) => {
          const hostDir = a.v.clone().applyQuaternion(wbQuat).normalize();
          const worldDir = hostDir.clone().transformDirection(h.matrixWorld).normalize();
          const ang =
            (Math.acos(Math.min(1, Math.max(0, Math.abs(worldDir.dot(fwd))))) * 180) / Math.PI;
          return { axis: a.axis, ang, hostDir, worldDir };
        });
        let best;
        if (meta.forceAxis) {
          best = scored.find((s) => s.axis === meta.forceAxis) || scored[0];
        } else {
          best = scored.slice().sort((a, b) => a.ang - b.ang)[0];
        }
        const wb = {
          id: 'wb_1211_' + meta.groupId + '_i' + meta.idx,
          center: [+cx.toFixed(5), +cy.toFixed(5), +cz.toFixed(5)],
          size: size.map((v) => +v.toFixed(5)),
          rotation: wbRot.map((v) => +v.toFixed(5)),
          lineRadius: 0.004,
          color: meta.color,
          visible: true
        };
        let solidLines = [];
        let reason = null;
        // 麻袋强制轴向：即使夹角偏大也画（用户指定与轴向一致）
        const allowFar = !!meta.forceAxis;
        if (!allowFar && best.ang > NEAR_RIGHT_DEG) {
          reason = 'near-right-' + Math.round(best.ang);
        } else {
          const hx = size[0] * 0.5;
          const hy = size[1] * 0.5;
          const hz = size[2] * 0.5;
          const pairs = edgePairs(hx, hy, hz, best.axis);
          const worldR = 0.004;
          const worldExtend = 48;
          const avgScale =
            (Math.abs(h.scale.x) + Math.abs(h.scale.y) + Math.abs(h.scale.z)) / 3 || 1;
          const liftLocal = (worldR * 1.35 + 0.004) / avgScale;
          let vpDirW = best.worldDir.clone();
          if (vpDirW.dot(fwd) < 0) vpDirW.negate();
          for (let pi = 0; pi < pairs.length; pi++) {
            const ea = new THREE.Vector3(...pairs[pi].a).applyQuaternion(wbQuat);
            const eb = new THREE.Vector3(...pairs[pi].b).applyQuaternion(wbQuat);
            ea.x += cx;
            ea.y += cy;
            ea.z += cz;
            eb.x += cx;
            eb.y += cy;
            eb.z += cz;
            const wa = ea.clone().applyMatrix4(h.matrixWorld);
            const wbW = eb.clone().applyMatrix4(h.matrixWorld);
            let nearL = ea;
            let farL = eb;
            if (wa.distanceToSquared(camPos) > wbW.distanceToSquared(camPos)) {
              nearL = eb;
              farL = ea;
            }
            const edgeDirL = farL.clone().sub(nearL);
            const edgeLenL = edgeDirL.length();
            if (edgeLenL < 1e-8) continue;
            edgeDirL.multiplyScalar(1 / edgeLenL);
            const edgeDirW = edgeDirL.clone().transformDirection(h.matrixWorld).normalize();
            if (edgeDirW.dot(vpDirW) < 0) {
              const tmp = nearL;
              nearL = farL;
              farL = tmp;
              edgeDirL.negate();
            }
            const worldPerLocal = Math.max(
              1e-6,
              edgeDirL.clone().transformDirection(h.matrixWorld).length()
            );
            const extendLocal = worldExtend / worldPerLocal;
            const mid = nearL.clone().add(farL).multiplyScalar(0.5);
            const outward = mid.clone().addScaledVector(edgeDirL, -mid.dot(edgeDirL));
            if (outward.lengthSq() > 1e-12) outward.normalize().multiplyScalar(liftLocal);
            else outward.set(0, 0, 0);
            const pStart = nearL.clone().add(outward);
            const pEnd = pStart.clone().addScaledVector(edgeDirL, edgeLenL + extendLocal);
            solidLines.push({
              id: 'sl_' + meta.groupId + '_i' + meta.idx + '_' + (pi + 1),
              a: [+pStart.x.toFixed(5), +pStart.y.toFixed(5), +pStart.z.toFixed(5)],
              b: [+pEnd.x.toFixed(5), +pEnd.y.toFixed(5), +pEnd.z.toFixed(5)],
              lineRadius: worldR,
              lineHaloRadius: worldR * 1.7,
              color: meta.color,
              visible: true
            });
          }
        }
        out.push({
          i: meta.idx,
          kind: meta.kind,
          forceAxis: meta.forceAxis,
          axis: best.axis,
          angleGaze: +best.ang.toFixed(1),
          scored: scored.map((s) => ({ axis: s.axis, ang: +s.ang.toFixed(1) })),
          lines: solidLines.length,
          reason,
          geometryAssist: { wireBoxes: [wb], solidLines }
        });
      });
      return { ok: true, out, crateFixHint: true };
    },
    { itemMetas, PAD, NEAR_RIGHT_DEG }
  );

  await browser.close();
  if (!baked.ok) {
    console.error(baked);
    process.exit(1);
  }

  baked.out.forEach((row) => {
    const item = data.items[row.i];
    if (!item) return;
    if (row.geometryAssist) item.geometryAssist = row.geometryAssist;
  });

  if (data.meta && data.meta.perspectiveGuides) {
    data.meta.perspectiveGuides._note =
      '1211：灭点跟平行助线；歪放麻袋助线沿物体轴(Y)；木箱已重标定比例';
  }

  fs.writeFileSync(full, JSON.stringify(data));
  spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
    encoding: 'utf8'
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        crateFix,
        sit,
        report: baked.out.map((r) => ({
          i: r.i,
          kind: r.kind,
          axis: r.axis,
          forceAxis: r.forceAxis,
          angleGaze: r.angleGaze,
          scored: r.scored,
          lines: r.lines,
          reason: r.reason
        }))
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
