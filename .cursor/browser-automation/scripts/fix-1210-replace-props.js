/**
 * 1210：去掉拆坏的酒馆碎件，换成比例正常的单件；按高度标定 + 限制水平占地。
 * 不加外接盒/助线。
 *
 * 用法：node scripts/fix-1210-replace-props.js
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
const PORT = process.env.PORT || '18080';
const DEG = Math.PI / 180;
const GROUND_Y = 0;

function mk(url, pos, yawDeg) {
  return {
    type: 'glb',
    url,
    pos: pos.slice(),
    rot: [0, yawDeg * DEG, 0],
    scale: [1, 1, 1],
    color: '#3f3f3f',
    annotations: []
  };
}

/** 目标高度 + 最大水平边（米） */
const SPEC = {
  barrel: { h: 0.9, maxXY: 0.75 },
  crate: { h: 0.55, maxXY: 0.7 },
  produce: { h: 0.4, maxXY: 0.7 },
  sack: { h: 0.5, maxXY: 0.55 },
  // 低模圆凳 mesh 偏扁宽：优先高度，水平放宽到 0.85
  stool: { h: 0.55, maxXY: 0.85 },
  mug: { h: 0.18, maxXY: 0.16 },
  plankCrate: { h: 0.5, maxXY: 0.65 }
};

function roleOf(url) {
  const u = String(url || '');
  if (/蔬果/.test(u)) return 'produce';
  if (/木条箱/.test(u)) return 'plankCrate';
  if (/木箱/.test(u)) return 'crate';
  if (/麻袋/.test(u)) return 'sack';
  if (/圆凳/.test(u)) return 'stool';
  if (/酒杯/.test(u)) return 'mug';
  if (/木桶/.test(u)) return 'barrel';
  return 'crate';
}

async function main() {
  const f = fs.readdirSync(DIR).find((x) => x.startsWith('1210_') && x.endsWith('.json'));
  if (!f) throw new Error('1210 missing');
  const full = path.join(DIR, f);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));

  // 新摆位：全中世纪/低模单件，喜剧打烊感，无助线
  data.items = [
    mk('/docs/m/静物_其它_中世纪低模木桶01_opt.png', [-3.4, 0, 2.4], 12),
    mk('/docs/m/静物_其它_低模圆凳01_opt.png', [-1.8, 0, 3.8], 48),
    mk('/docs/m/静物_其它_中世纪低模酒杯01_opt.png', [-0.9, 0, 4.3], 8),
    mk('/docs/m/静物_其它_中世纪蔬果箱01_opt.png', [0.4, 0, 3.2], -32),
    mk('/docs/m/静物_其它_中世纪木箱单件01_opt.png', [2.0, 0, 3.6], 26),
    mk('/docs/m/静物_其它_中世纪麻袋单件01_opt.png', [3.4, 0, 2.2], -18),
    mk('/docs/m/静物_其它_木条箱01_opt.png', [1.6, 0, 1.5], 55),
    // 第二只桶：同一「中世纪低模木桶」模型（勿用木桶单件01，该件原始 AABB 数百米会撑爆场景）
    mk('/docs/m/静物_其它_中世纪低模木桶01_opt.png', [3.8, 0, 3.8], -22)
  ];

  data.meta = data.meta || {};
  data.meta.detail =
    '<b>综合解析例1</b>\n\n圆凳、酒杯、蔬果箱、木桶、木条箱、木箱。复习三步法；当前俯视；圆筒外接盒侧面朝向可随意（常让一面朝向观测者）。';
  data.name = '【透视】综合解析例1';
  // 拉远默认机位，避免贴脸；手调可再改
  data.camera = { pos: [1.0, 6, 18], target: [0, 6, 2], zoom: 0.68, fov: 56 };
  if (data.meta.perspectiveGuides) {
    data.meta.perspectiveGuides._note =
      '布置阶段：比例已按 AABB 标定；无 wireBoxes/solidLines，手调后再烘焙';
  }
  // 刷新解析一句
  if (data.meta.keyPointsRich && !/已换比例正常单件/.test(data.meta.keyPointsRich)) {
    data.meta.keyPointsRich = String(data.meta.keyPointsRich).replace(
      /本场状态<\/strong>：[^<]*/,
      '本场状态</strong>：已去掉拆坏的酒馆碎件，改用比例正常的单件桶/箱/袋/凳/杯。外接盒与助线仍未添加——你先手调。'
    );
    data.meta.keyPoints = String(data.meta.keyPoints || '').replace(
      /本场状态：[\s\S]*?加助线。/,
      '本场状态：已去掉拆坏的酒馆碎件，改用比例正常的单件。外接盒与助线仍未添加——你先手调。'
    );
  }

  fs.writeFileSync(full, JSON.stringify(data));
  spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], { encoding: 'utf8' });

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(180000);
  await page.goto(
    `http://127.0.0.1:${PORT}/Solid?sandbox=geometry&uid=1210&skipPerf=1&_=${Date.now()}`,
    { waitUntil: 'domcontentloaded', timeout: 120000 }
  );
  for (let i = 0; i < 100; i++) {
    const st = await page.evaluate(() => ({
      n: (window.customScenes || []).length,
      uid: window.currentSceneData && window.currentSceneData.uid,
      loading: !!window.isLoadingScene
    }));
    if (st.n && String(st.uid) !== '1210') {
      const idx = await page.evaluate(
        () => (window.customScenes || []).findIndex((s) => s && String(s.uid) === '1210')
      );
      if (idx >= 0) await page.evaluate(async (i) => window.switchScene(i), idx);
    }
    if (st.n && String(st.uid) === '1210' && !st.loading) break;
    await page.waitForTimeout(400);
  }
  for (let i = 0; i < 80; i++) {
    const st = await page.evaluate(() => {
      const host = window.__solidHost;
      const sg = host && host.getSceneGroup && host.getSceneGroup();
      let n = 0;
      if (sg) sg.children.forEach((c) => { if (c && c.userData && c.userData.type === 'glb') n++; });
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
    if (!THREE || !group) return { ok: false };
    const out = [];
    group.children.forEach((h) => {
      if (!h || !h.userData || h.userData.type !== 'glb') return;
      const box = new THREE.Box3();
      h.updateWorldMatrix(true, true);
      h.traverse((c) => {
        if (!c.isMesh || !c.geometry) return;
        if (!c.geometry.boundingBox) c.geometry.computeBoundingBox();
        const bb = c.geometry.boundingBox;
        if (!bb || bb.isEmpty()) return;
        box.union(bb.clone().applyMatrix4(c.matrixWorld));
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
        minY: box.min.y
      });
    });
    return { ok: true, out };
  });
  await browser.close();
  if (!measures.ok) throw new Error('measure failed');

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
  data.items.forEach((it) => {
    const m = take(it.url);
    const role = roleOf(it.url);
    const spec = SPEC[role] || SPEC.crate;
    if (!m) {
      report.push({ url: it.url, err: 'no-measure' });
      return;
    }
    const rawH = Math.max(1e-4, m.size[1]);
    const rawXY = Math.max(m.size[0], m.size[2], 1e-4);
    let sH = spec.h / rawH;
    let sXY = spec.maxXY / rawXY;
    let s = Math.min(sH, sXY);
    if (s > 25) s = 25;
    // 允许极小 scale：个别未归一化模型 AABB 可达数百米
    if (s < 1e-4) s = 1e-4;
    s = Number(s.toFixed(4));
    it.scale = [s, s, s];
    const sitY = GROUND_Y - m.minY * s;
    it.pos = [Number(it.pos[0].toFixed(4)), Number(sitY.toFixed(4)), Number(it.pos[2].toFixed(4))];
    delete it.geometryAssist;
    delete it.dashedLines;
    report.push({
      name: path.basename(it.url),
      role,
      raw: m.size.map((v) => Number(v.toFixed(3))),
      scale: s,
      worldH: Number((rawH * s).toFixed(3)),
      worldXY: Number((rawXY * s).toFixed(3))
    });
  });

  fs.writeFileSync(full, JSON.stringify(data));
  spawnSync(process.execPath, [path.join(__dirname, 'rebuild-geometry-index.js')], { encoding: 'utf8' });
  console.log(JSON.stringify({ ok: true, file: f, n: data.items.length, report }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
