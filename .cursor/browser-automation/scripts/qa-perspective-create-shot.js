/**
 * 生产端 SolidCreate：加载透视课 JSON，确认实体辅助线出现。
 * PORT=18080 UID=1201 node scripts/qa-perspective-create-shot.js
 */
require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = process.env.PORT || '18080';
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const UID = String(process.env.UID || '1201');
const outDir = path.join(__dirname, '..', 'runs', 'perspective-qa');
const createSegs = ['自用工具文件_不部署', '石膏人像沙盒场景生成', 'Solid_Portrait_Create'];
const createUrl = `${BASE}/${createSegs.map(encodeURIComponent).join('/')}`;
const jsonDir = path.join(__dirname, '..', '..', '..', 'docs', 'json', '沙盒_几何体静物');

function findJsonFile(uid) {
  for (const f of fs.readdirSync(jsonDir)) {
    if (f.startsWith(uid + '_') && f.endsWith('.json') && !f.includes('沙盒_几何体静物.json')) {
      return path.join(jsonDir, f);
    }
  }
  return null;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = findJsonFile(UID);
  if (!jsonPath) throw new Error('no json for uid=' + UID);
  const sceneData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  page.setDefaultTimeout(180000);

  await page.goto(createUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => {
    return !!(
      window.PluginManager &&
      window.PerspectiveGuidesManager &&
      window.__solidHost &&
      typeof window.applySceneDataToEditor === 'function'
    );
  }, null, { timeout: 120000 });
  await page.waitForTimeout(1200);

  await page.evaluate(async (data) => {
    window.__solidCreateHasExplicitScene = true;
    await window.applySceneDataToEditor(data, 'qa-perspective');
  }, sceneData);

  await page.waitForFunction(() => !window.isLoadingScene, null, { timeout: 180000 });
  await page.waitForTimeout(3000);

  const info = await page.evaluate(() => {
    const d = window.currentSceneData || {};
    const host = window.__solidHost;
    const scene = host && host.getScene && host.getScene();
    const group = host && host.getSceneGroup && host.getSceneGroup();
    const sticks = scene && scene.getObjectByName('PerspectiveGuideEdgeSticks');
    let stickCount = 0;
    if (sticks) sticks.traverse((o) => { if (o.isMesh) stickCount++; });
    let cubeCount = 0;
    if (group) {
      group.traverse((o) => {
        if (!o || !o.isMesh) return;
        const ud = o.userData || {};
        if (ud.type === 'builtin' && ud.shape === 'cube') cubeCount++;
      });
    }
    const overlay = document.getElementById('perspective-guides-overlay');
    const svg = overlay && overlay.querySelector('svg');
    const svgLines = svg ? svg.querySelectorAll('line').length : 0;
    const anchors = (window.PerspectiveGuidesManager && window.PerspectiveGuidesManager._extendAnchors) || null;
    return {
      plugin: !!window.PerspectiveGuidesManager,
      host: !!host,
      guidesMeta: !!(d.meta && d.meta.perspectiveGuides && d.meta.perspectiveGuides.enabled !== false),
      stickCount,
      outlineOnly: stickCount > 0,
      svgLines,
      anchorCount: anchors ? anchors.length : 0,
      cubeCount,
      overlayOn: !!(overlay && overlay.style.display !== 'none'),
      color0: ((d.items || []).find((it) => it && it.shape === 'cube') || {}).color || null,
      uid: d.uid,
      name: d.name
    };
  });

  const file = path.join(outDir, 'create-' + UID + '.png');
  await page.screenshot({ path: file, fullPage: false });
  const report = { info, file, jsonPath };
  fs.writeFileSync(path.join(outDir, 'create-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  // 3D 实体延长线必须有（贴棱、可遮挡）
  if (!info.guidesMeta || !info.stickCount) process.exit(2);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
