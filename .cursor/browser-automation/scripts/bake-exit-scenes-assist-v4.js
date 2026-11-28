/**
 * 1210～1212 助线烘焙 v4：在浏览器内用真实 THREE.matrixWorld 选轴
 * （修复 Node 欧拉与 Three.js 不一致 → 灭点远近选反的问题）
 *
 * 规则：
 * - 不改 pos/rot/scale/camera
 * - 圆柱/桶/杯：外接盒绕轴旋转，端面方框对齐椭圆长短轴
 * - 平行助线：在盒三轴中选与视线夹角最小者（灭点最靠近主点）
 * - 夹角 > 75°：只装盒不加助线
 *
 * 用法：UIDS=1210,1211,1212 PORT=18080 node scripts/bake-exit-scenes-assist-v4.js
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
const UIDS = String(process.env.UIDS || '1210,1211,1212')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const RULE_NOTE =
  '代入段口径：有棱件与圆柱皆装盒；圆截面椭圆贴端面方框中点（短轴顺轴、长轴垂直短轴）；平行助线选灭点更近主点的棱；近直角不加助线；球不装盒。';

const RULE_HTML =
  '<br><br><strong style="color: rgb(255, 217, 102);">本场助线规则</strong><br>' +
  '1. 有棱的箱子/凳/动物等：外接盒 + 平行助线（同色≈可共灭点）。<br>' +
  '2. <strong>圆柱 / 圆桶 / 酒杯</strong>（立着或躺着都一样）：<strong>都要外接盒</strong>。端面透视方框画圆：椭圆<strong>贴住四边中点</strong>；' +
  '<strong>短轴顺着桶轴</strong>，<strong>长轴在画面上与短轴垂直</strong>。<br>' +
  '3. 平行助线选<strong>灭点更靠近主点</strong>的那组棱（与视线夹角更小）；夹角接近直角则不必画。<br>' +
  '4. 球体无棱无朝向，不装外接盒。';

const RULE_PLAIN =
  '助线规则：有棱件与圆柱皆装盒；圆截面椭圆贴端面方框中点，短轴顺轴、长轴垂直短轴；平行助线选灭点更近主点的棱；近直角不加；球不装盒。';

function assistKind(url) {
  const u = String(url || '');
  if (/球体|圆球/.test(u)) return 'sphere';
  if (/木桶|酒杯/.test(u)) return 'cylinder';
  if (/麻袋/.test(u)) return 'sack'; // 歪放时助线沿物体轴 Y
  return 'box';
}

function styleForYaw(yawRad) {
  const y = ((yawRad || 0) / DEG + 540) % 360 - 180;
  if (y >= 40) return { id: 'B', color: '#4db8e8' };
  if (y <= -20) return { id: 'C', color: '#ff4d12' };
  return { id: 'A', color: '#ffd400' };
}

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
  }
}

async function switchToUid(page, uid) {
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
}

/**
 * 在页面内：量 AABB + 定向圆柱盒 + 按真实 matrixWorld 选灭点最近主点的轴 + 写 solidLines
 */
async function bakeInBrowser(page, uid, itemMetas) {
  return page.evaluate(
    ({ uid, itemMetas, PAD, NEAR_RIGHT_DEG }) => {
      const hostApi = window.__solidHost;
      const THREE = (hostApi && hostApi.getTHREE && hostApi.getTHREE()) || window.THREE;
      const group = hostApi && hostApi.getSceneGroup && hostApi.getSceneGroup();
      const cam = hostApi && hostApi.getCamera && hostApi.getCamera();
      if (!THREE || !group || !cam) return { ok: false, err: 'no THREE/scene/cam' };

      const fwd = new THREE.Vector3();
      cam.getWorldDirection(fwd);
      const camPos = cam.position.clone();

      // 收集 glb 宿主（按 scene 子节点顺序）
      const hosts = [];
      group.children.forEach((h) => {
        if (h && h.userData && (h.userData.type === 'glb' || h.userData.type === 'builtin')) {
          hosts.push(h);
        }
      });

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
        if (box.isEmpty()) return null;
        const center = new THREE.Vector3();
        const size = new THREE.Vector3();
        box.getCenter(center);
        box.getSize(size);
        return {
          center: [center.x, center.y, center.z],
          size: [size.x, size.y, size.z]
        };
      }

      function edgePairs(hx, hy, hz, axis) {
        if (axis === 'x') {
          return [
            { a: [-hx, -hy, -hz], b: [hx, -hy, -hz] },
            { a: [-hx, -hy, hz], b: [hx, -hy, hz] },
            { a: [-hx, hy, -hz], b: [hx, hy, -hz] },
            { a: [-hx, hy, hz], b: [hx, hy, hz] }
          ];
        }
        if (axis === 'y') {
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

      const used = new Set();
      function takeHost(url) {
        for (let i = 0; i < hosts.length; i++) {
          if (used.has(i)) continue;
          if ((hosts[i].userData && hosts[i].userData.url) === url) {
            used.add(i);
            return hosts[i];
          }
        }
        return null;
      }

      const out = [];
      for (let idx = 0; idx < itemMetas.length; idx++) {
        const meta = itemMetas[idx];
        const h = takeHost(meta.url);
        if (meta.kind === 'sphere') {
          out.push({ i: idx, kind: 'sphere', geometryAssist: null, reason: 'sphere-no-box' });
          continue;
        }
        if (!h) {
          out.push({ i: idx, kind: meta.kind, err: 'no-host' });
          continue;
        }
        const m = measureLocalAABB(h);
        if (!m) {
          out.push({ i: idx, kind: meta.kind, err: 'empty-aabb' });
          continue;
        }

        const cx = m.center[0];
        const cy = m.center[1];
        const cz = m.center[2];
        let size;
        let wbRot = [0, 0, 0];

        // 视线转到宿主局部
        const p0 = camPos.clone();
        const p1 = camPos.clone().add(fwd);
        h.worldToLocal(p0);
        h.worldToLocal(p1);
        const fwdLocal = p1.sub(p0).normalize();

        if (meta.kind === 'cylinder') {
          const N = new THREE.Vector3(0, 1, 0);
          let minor = fwdLocal.clone().addScaledVector(N, -fwdLocal.dot(N));
          if (minor.lengthSq() < 1e-10) {
            minor.set(1, 0, 0);
          }
          minor.normalize();
          const major = new THREE.Vector3().crossVectors(N, minor).normalize();
          // rotateY(α)·X = major => [cosα,0,-sinα]=major
          const alpha = Math.atan2(-major.z, major.x);
          wbRot = [0, alpha, 0];
          const radial = Math.max(m.size[0], m.size[2], 0.05) * PAD;
          const height = Math.max(m.size[1], 0.05) * PAD;
          size = [radial, height, radial];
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

        // 三轴：wire 局部 → host 局部 → world，选与视线夹角最小（灭点最近主点）
        const axes = [
          { axis: 'x', v: new THREE.Vector3(1, 0, 0) },
          { axis: 'y', v: new THREE.Vector3(0, 1, 0) },
          { axis: 'z', v: new THREE.Vector3(0, 0, 1) }
        ];
        const scored = [];
        for (let a = 0; a < axes.length; a++) {
          const hostDir = axes[a].v.clone().applyQuaternion(wbQuat).normalize();
          const worldDir = hostDir.clone().transformDirection(h.matrixWorld).normalize();
          const ang =
            (Math.acos(Math.min(1, Math.max(0, Math.abs(worldDir.dot(fwd))))) * 180) / Math.PI;
          scored.push({
            axis: axes[a].axis,
            ang,
            hostDir: hostDir.clone(),
            worldDir: worldDir.clone()
          });
        }
        // 麻袋等：强制沿物体轴；其余选夹角最小（灭点近主点）
        let best = null;
        if (meta.forceAxis) {
          best = scored.find((s) => s.axis === meta.forceAxis) || scored[0];
        } else {
          best = scored.slice().sort((a, b) => a.ang - b.ang)[0];
        }
        const axisReport = scored.map((s) => ({ axis: s.axis, ang: +s.ang.toFixed(1) }));

        const wb = {
          id: 'wb_' + uid + '_' + meta.groupId + '_i' + idx,
          center: [+cx.toFixed(5), +cy.toFixed(5), +cz.toFixed(5)],
          size: size.map((v) => +v.toFixed(5)),
          rotation: wbRot.map((v) => +v.toFixed(5)),
          lineRadius: 0.004,
          color: meta.color,
          visible: true
        };

        let solidLines = [];
        let reason = null;
        const allowFar = !!meta.forceAxis; // 轴向强制时允许近直角仍画
        if (!best || (!allowFar && best.ang > NEAR_RIGHT_DEG)) {
          reason = 'near-right-angle-' + Math.round((best && best.ang) || 90);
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

            // outward lift
            const mid = nearL.clone().add(farL).multiplyScalar(0.5);
            const outward = mid.clone().addScaledVector(edgeDirL, -mid.dot(edgeDirL));
            if (outward.lengthSq() > 1e-12) outward.normalize().multiplyScalar(liftLocal);
            else outward.set(0, 0, 0);

            const pStart = nearL.clone().add(outward);
            const pEnd = pStart.clone().addScaledVector(edgeDirL, edgeLenL + extendLocal);
            solidLines.push({
              id: 'sl_' + meta.groupId + '_i' + idx + '_' + (pi + 1),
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
          i: idx,
          kind: meta.kind,
          groupId: meta.groupId,
          color: meta.color,
          axis: best && best.axis,
          angleGaze: best ? +best.ang.toFixed(1) : null,
          axisReport,
          wbYawDeg: +((wbRot[1] * 180) / Math.PI).toFixed(1),
          lines: solidLines.length,
          reason,
          geometryAssist: { wireBoxes: [wb], solidLines }
        });
      }
      return { ok: true, fwd: [fwd.x, fwd.y, fwd.z], out };
    },
    { uid, itemMetas, PAD: 1.04, NEAR_RIGHT_DEG: 75 }
  );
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
    const f = fs
      .readdirSync(DIR)
      .find((x) => x.startsWith(uid + '_') && x.endsWith('.json') && !x.includes('bake-plan'));
    if (!f) {
      all.push({ uid, ok: false, reason: 'file-missing' });
      continue;
    }
    const full = path.join(DIR, f);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));

    // 先清掉旧助线并写盘，硬刷新进场景，避免旧 wire/助线残留
    (data.items || []).forEach((it) => {
      delete it.geometryAssist;
      delete it.dashedLines;
    });
    fs.writeFileSync(full, JSON.stringify(data));
    await page.goto(
      `http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=${uid}&skipPerf=1&_=${Date.now()}`,
      { waitUntil: 'domcontentloaded', timeout: 120000 }
    );
    for (let i = 0; i < 90; i++) {
      const n = await page.evaluate(() => (window.customScenes || []).length);
      if (n > 0) break;
      await page.waitForTimeout(500);
    }
    await switchToUid(page, uid);

    const itemMetas = (data.items || []).map((it, idx) => {
      const style = styleForYaw(it.rot && it.rot[1]);
      const kind = assistKind(it.url);
      return {
        idx,
        url: it.url,
        kind,
        groupId: style.id,
        color: style.color,
        forceAxis: kind === 'sack' ? 'y' : null
      };
    });

    const baked = await bakeInBrowser(page, uid, itemMetas);
    if (!baked || !baked.ok) {
      all.push({ uid, ok: false, reason: 'bake', baked });
      continue;
    }

    let wired = 0;
    let lined = 0;
    let skippedNearRight = 0;
    const report = [];
    baked.out.forEach((row) => {
      const item = data.items[row.i];
      if (!item) return;
      if (row.geometryAssist) {
        item.geometryAssist = row.geometryAssist;
        wired += 1;
        lined += row.lines || 0;
        if (row.reason) skippedNearRight += 1;
      } else {
        delete item.geometryAssist;
      }
      report.push({
        i: row.i,
        name: path.basename((item.url || '').split('?')[0]),
        kind: row.kind,
        axis: row.axis,
        angleGaze: row.angleGaze,
        axisReport: row.axisReport,
        wbYawDeg: row.wbYawDeg,
        lines: row.lines || 0,
        reason: row.reason || row.err || null
      });
    });

    patchCopy(data);
    fs.writeFileSync(full, JSON.stringify(data));
    all.push({ uid, ok: true, file: f, wired, lined, skippedNearRight, report });
    console.log('[bake]', uid, { wired, lined, skippedNearRight });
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
