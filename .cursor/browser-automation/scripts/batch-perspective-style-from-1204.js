/**
 * 以 1204 为风格模板，统一透视课（沙盒_几何体静物 12xx）的：
 * - env：天空/地面/墙色、天光、融起/融尽
 * - camera.fov（沿视线补偿距离，尽量保住主体大小）
 * - 内置几何体颜色 / mat
 * - meta.perspectiveGuides 线色与线径
 * - item.geometryAssist.solidLines 线色与线径
 *
 * 不改：机位目标点以外的构图语义、助线几何端点、课名/解析文案、缩略图（需另 bake）。
 *
 * 用法：
 *   node scripts/batch-perspective-style-from-1204.js
 *   DRY_RUN=0 node scripts/batch-perspective-style-from-1204.js
 * 写完后：node scripts/rebuild-geometry-index.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(repoRoot, 'docs', 'json', '沙盒_几何体静物');
const DRY = process.env.DRY_RUN !== '0';
const TEMPLATE_UID = '1204';

const STYLE = {
  env: {
    wallColor: '#6A7A90',
    groundColor: '#241C31',
    skyColor: '#528CBC',
    skyLightScale: 0.1,
    groundHorizonStart: 0.36,
    groundHorizonSoft: 0.83
  },
  fov: 56,
  itemColor: '#636363',
  itemMat: 'origin',
  guideVisual: {
    lineRadius: 0.018,
    lineHaloRadius: 0.034,
    lineColor: '#e0b700',
    lineHaloColor: '#000000',
    outlineColor: '#000000',
    outlineRadius: 0.032
  },
  solidLineVisual: {
    lineRadius: 0.018,
    lineHaloRadius: 0.034,
    color: '#e0b700'
  }
};

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function applyFovWithDolly(cam, newFov) {
  if (!cam || !Array.isArray(cam.pos) || cam.pos.length < 3) {
    return { fov: newFov };
  }
  const oldFov = Number(cam.fov);
  const next = { ...cam, fov: newFov };
  if (!Number.isFinite(oldFov) || Math.abs(oldFov - newFov) < 1e-4) return next;
  const tx = Array.isArray(cam.target) ? Number(cam.target[0]) : 0;
  const ty = Array.isArray(cam.target) ? Number(cam.target[1]) : 0;
  const tz = Array.isArray(cam.target) ? Number(cam.target[2]) : 0;
  const ox = Number(cam.pos[0]) - tx;
  const oy = Number(cam.pos[1]) - ty;
  const oz = Number(cam.pos[2]) - tz;
  const dist = Math.sqrt(ox * ox + oy * oy + oz * oz);
  if (!(dist > 1e-4)) return next;
  const oldHalf = ((oldFov * Math.PI) / 180) * 0.5;
  const newHalf = ((newFov * Math.PI) / 180) * 0.5;
  const scale = Math.tan(oldHalf) / Math.tan(newHalf);
  next.pos = [
    Number((tx + ox * scale).toFixed(3)),
    Number((ty + oy * scale).toFixed(3)),
    Number((tz + oz * scale).toFixed(3))
  ];
  return next;
}

function patchScene(data) {
  const changes = [];
  if (!data.env) data.env = {};
  const env = data.env;
  for (const [k, v] of Object.entries(STYLE.env)) {
    if (env[k] !== v) {
      changes.push(`env.${k}: ${JSON.stringify(env[k])} → ${JSON.stringify(v)}`);
      env[k] = v;
    }
  }
  // 旧一滑块字段不再写入；若存在则删掉，避免消费端误读
  if (env.groundHorizonBlend != null) {
    changes.push('env.groundHorizonBlend: removed');
    delete env.groundHorizonBlend;
  }

  const oldFov = data.camera && data.camera.fov;
  data.camera = applyFovWithDolly(data.camera || {}, STYLE.fov);
  if (oldFov !== STYLE.fov) {
    changes.push(`camera.fov: ${oldFov} → ${STYLE.fov} (dolly)`);
  }

  (data.items || []).forEach((it, i) => {
    if (!it || it.type !== 'builtin') return;
    if (it.color !== STYLE.itemColor) {
      changes.push(`items[${i}].color: ${it.color} → ${STYLE.itemColor}`);
      it.color = STYLE.itemColor;
    }
    if (it.mat !== STYLE.itemMat) {
      changes.push(`items[${i}].mat: ${it.mat} → ${STYLE.itemMat}`);
      it.mat = STYLE.itemMat;
    }
    const lines = it.geometryAssist && it.geometryAssist.solidLines;
    if (Array.isArray(lines)) {
      lines.forEach((ln, j) => {
        if (!ln || typeof ln !== 'object') return;
        for (const [k, v] of Object.entries(STYLE.solidLineVisual)) {
          if (ln[k] !== v) {
            changes.push(`items[${i}].solidLines[${j}].${k}: ${ln[k]} → ${v}`);
            ln[k] = v;
          }
        }
      });
    }
  });

  if (!data.meta) data.meta = {};
  if (!data.meta.perspectiveGuides || typeof data.meta.perspectiveGuides !== 'object') {
    data.meta.perspectiveGuides = { enabled: true };
    changes.push('meta.perspectiveGuides: created');
  }
  const g = data.meta.perspectiveGuides;
  for (const [k, v] of Object.entries(STYLE.guideVisual)) {
    if (g[k] !== v) {
      changes.push(`perspectiveGuides.${k}: ${g[k]} → ${v}`);
      g[k] = v;
    }
  }

  return changes;
}

function main() {
  const files = fs
    .readdirSync(DIR)
    .filter((f) => /^12\d{2}_.*\.json$/i.test(f))
    .sort();
  console.log(DRY ? '[DRY_RUN] 只报表不写盘' : '[WRITE] 将写入单课 JSON');
  let touched = 0;
  for (const f of files) {
    const full = path.join(DIR, f);
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    const uid = String(data.uid || f.slice(0, 4));
    if (uid === TEMPLATE_UID) {
      console.log(`skip template ${uid} ${f}`);
      continue;
    }
    const changes = patchScene(data);
    console.log(`\n${uid} ${data.name || f}`);
    if (!changes.length) {
      console.log('  (already matches)');
      continue;
    }
    changes.forEach((c) => console.log('  -', c));
    touched += 1;
    if (!DRY) {
      fs.writeFileSync(full, JSON.stringify(data));
    }
  }
  console.log(`\nDone. scenes changed: ${touched}/${files.length - 1} (excl. template)`);
  if (DRY) {
    console.log('正式写入：DRY_RUN=0 node scripts/batch-perspective-style-from-1204.js');
    console.log('然后：node scripts/rebuild-geometry-index.js');
  }
}

main();
