/**
 * 透视课截图：UIDS=1201,1202 PORT=18080 node scripts/qa-perspective-scene-shot.js
 */
require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = process.env.PORT || '18080';
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const UIDS = String(process.env.UIDS || '1201').split(',').map((s) => s.trim()).filter(Boolean);
const outDir = path.join(__dirname, '..', 'runs', 'perspective-qa');

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(180000);
  const report = { shots: [] };

  await page.goto(`${BASE}/Solid?sandbox=geometry`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => {
    const modal = document.getElementById('scene-grid-modal');
    return (window.customScenes || []).length > 0 && modal &&
      (modal.style.display === 'flex' || getComputedStyle(modal).display === 'flex');
  }, null, { timeout: 180000 });

  for (const uid of UIDS) {
    const idx = await page.evaluate((u) => {
      const scenes = window.customScenes || [];
      return scenes.findIndex((s) => s && String(s.uid || '') === String(u));
    }, uid);
    if (idx < 0) {
      report.shots.push({ uid, ok: false, reason: 'not-found' });
      continue;
    }
    await page.evaluate(async (i) => { await window.switchScene(i); }, idx);
    await page.waitForFunction((u) => {
      return !window.isLoadingScene && window.currentSceneData && String(window.currentSceneData.uid) === String(u);
    }, uid, { timeout: 180000 });
    await page.waitForTimeout(2200);
    await page.evaluate(() => {
      try { document.body.classList.add('immersive-mode'); } catch (_e) {}
      try {
        const panel = document.getElementById('control-panel');
        if (panel) panel.style.display = 'none';
      } catch (_e2) {}
    });
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const d = window.currentSceneData || {};
      const overlay = document.getElementById('perspective-guides-overlay');
      const host = window.__solidHost;
      const scene = host && host.getScene && host.getScene();
      const sticks = scene && scene.getObjectByName('PerspectiveGuideEdgeSticks');
      let stickCount = 0;
      if (sticks) sticks.traverse((o) => { if (o.isMesh) stickCount++; });
      const scale0 = d.items && d.items[0] && d.items[0].scale;
      const color0 = d.items && d.items.find((it) => it && it.shape === 'cube');
      return {
        name: d.name,
        uid: d.uid,
        category: d.meta && d.meta.category,
        guides: !!(d.meta && d.meta.perspectiveGuides && d.meta.perspectiveGuides.enabled),
        overlayOn: !!(overlay && overlay.style.display !== 'none'),
        stickCount,
        boxOpacity: d.meta && d.meta.perspectiveGuides && d.meta.perspectiveGuides.boxOpacity,
        scale0: scale0 || null,
        color0: color0 && color0.color,
        sky: d.env && d.env.skyColor,
        itemCount: (d.items || []).length
      };
    });
    const file = path.join(outDir, uid + '.png');
    await page.screenshot({ path: file, fullPage: false });
    report.shots.push({ uid, ok: true, file, info });
    console.log('[shot]', uid, 'sticks', info.stickCount, 'color', info.color0);
  }

  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
