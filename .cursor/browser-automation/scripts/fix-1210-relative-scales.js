/**
 * 1210：按真实 AABB 高度把各件缩到酒馆合理比例，并贴地。
 * 不加外接盒/助线。
 *
 * 用法：node scripts/fix-1210-relative-scales.js
 * 然后：node scripts/rebuild-geometry-index.js
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const PORT = process.env.PORT || '18080';
const GROUND_Y = 0;

/** 目标世界高度（米）：相对「人眼旁的静物」 */
const TARGET_H = {
  bar: 1.05,
  stool: 0.72,
  bottle: 0.28,
  mug: 0.16,
  miniBarrel: 0.42,
  crate: 0.55,
  sack: 0.48,
  barrel: 0.95
};

function roleOf(url) {
  const u = String(url || '');
  if (/吧台/.test(u)) return 'bar';
  if (/圆凳|亮木凳|木凳/.test(u)) return 'stool';
  if (/酒瓶/.test(u)) return 'bottle';
  if (/酒杯/.test(u)) return 'mug';
  if (/小木桶/.test(u)) return 'miniBarrel';
  if (/木箱|蔬果箱/.test(u)) return 'crate';
  if (/麻袋/.test(u)) return 'sack';
  if (/木桶/.test(u)) return 'barrel';
  return 'crate';
}

async function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1210_') && x.endsWith('.json'));
  if (!f) throw new Error('1210 missing');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));

  // temporarily force scale=1 for measure
  const backupScales = (data.items || []).map((it) => (it.scale ? it.scale.slice() : [1, 1, 1]));
  data.items.forEach((it) => {
    it.scale = [1, 1, 1];
    it.pos = [it.pos[0], 0, it.pos[2]];
  });
  fs.writeFileSync(full, JSON.stringify(data));
  // 索引必须同步，否则 Solid 仍读旧 scale
  {
    const { spawnSync } = require('child_process');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], {
      encoding: 'utf8'
    });
    if (r.status !== 0) throw new Error('rebuild failed: ' + (r.stderr || r.stdout));
  }

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(180000);
  await page.goto(`http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=1210&skipPerf=1&_=${Date.now()}`, {
    waitUntil: 'domcontentloaded',
    timeout: 120000
  });

  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n > 0 && String(st.uid) !== '1210') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1210')
      );
      if (idx >= 0) await page.evaluate(async (i) => window.switchScene(i), idx);
    }
    if (st.n > 0 && String(st.uid) === '1210' && !st.loading) break;
    await page.waitForTimeout(400);
  }
  for (let i = 0; i < 80; i++) {
    const st = await page.evaluate(() => {
      const host = window.__solidHost;
      const sg = host && host.getSceneGroup && host.getSceneGroup();
      let n = 0;
      if (sg) {
        sg.children.forEach((c) => {
          if (c && c.userData && c.userData.type === 'glb') n += 1;
        });
      }
      return { n, want: ((window.currentSceneData && window.currentSceneData.items) || []).length, loading: !!window.isLoadingScene };
    });
    if (!st.loading && st.n >= Math.max(1, st.want - 1)) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(1500);

  const measures = await page.evaluate(() => {
    const host = window.__solidHost;
    const THREE = (host && host.getTHREE && host.getTHREE()) || window.THREE;
    const group = host && host.getSceneGroup && host.getSceneGroup();
    if (!THREE || !group) return { ok: false, err: 'no host' };
    const out = [];
    group.children.forEach((h) => {
      if (!h || !h.userData || h.userData.type !== 'glb') return;
      const box = new THREE.Box3();
      h.updateWorldMatrix(true, true);
      h.traverse((c) => {
        if (!c.isMesh || !c.geometry) return;
        const u = c.userData || {};
        if (u.geometryAssistWire || u.geometryAssistRoot || u.geometryAssistLine || u.perspectiveGuides) return;
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        const bb = c.geometry.boundingBox;
        if (!bb || bb.isEmpty()) return;
        const b = bb.clone().applyMatrix4(c.matrixWorld);
        box.union(b);
      });
      if (box.isEmpty()) {
        out.push({ url: h.userData.url || null, empty: true });
        return;
      }
      const size = new THREE.Vector3();
      box.getSize(size);
      out.push({
        url: h.userData.url || null,
        empty: false,
        size: [size.x, size.y, size.z],
        minY: box.min.y,
        maxY: box.max.y
      });
    });
    return { ok: true, out };
  });
  await browser.close();

  if (!measures.ok) throw new Error(JSON.stringify(measures));

  // reload original file (we overwrote with scale1); use current data with scale1
  const pool = (measures.out || []).filter((x) => x && !x.empty);
  const used = new Set();
  function take(url) {
    for (let i = 0; i < pool.length; i++) {
      if (used.has(i)) continue;
      if (pool[i].url === url) {
        used.add(i);
        return pool[i];
      }
    }
    return null;
  }

  const report = [];
  data.items.forEach((it, idx) => {
    const m = take(it.url);
    const role = roleOf(it.url);
    const targetH = TARGET_H[role] || 0.5;
    if (!m) {
      // fallback: keep previous backup scale
      it.scale = backupScales[idx] || [1, 1, 1];
      report.push({ url: it.url, role, err: 'no-measure', scale: it.scale });
      return;
    }
    const h = Math.max(1e-4, m.size[1]);
    let s = targetH / h;
    // clamp extremes
    if (s > 40) s = 40;
    if (s < 0.15) s = 0.15;
    s = Number(s.toFixed(4));
    it.scale = [s, s, s];

    // ground: at scale1, minY was m.minY; after scale s around origin of host...
    // Solid hosts typically keep model with local origin; world height scales with s.
    // Approximate: sitY so scaled minY sits on ground.
    // With uniform scale about host origin (0,0,0) local: worldMinY ≈ pos.y + m.minY * s
    // if measure was at pos.y=0 scale1: m.minY is world min. After scale s: worldMin ≈ m.minY * s (if pivot at 0)
    // More robust: use size and assume bottom at center-based — use ratio of minY to height.
    const sitY = GROUND_Y - m.minY * s;
    it.pos = [Number(it.pos[0].toFixed(4)), Number(sitY.toFixed(4)), Number(it.pos[2].toFixed(4))];
    // strip assist if any
    delete it.geometryAssist;
    delete it.dashedLines;

    report.push({
      url: path.basename(it.url),
      role,
      rawH: Number(h.toFixed(4)),
      targetH,
      scale: s,
      posY: it.pos[1]
    });
  });

  fs.writeFileSync(full, JSON.stringify(data));
  console.log(JSON.stringify({ ok: true, file: f, report }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
