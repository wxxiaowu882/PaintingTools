/**
 * 验收：取色标注字号放大后可读性（暖光 / 同色三性）
 * PORT=18080 PLAYWRIGHT_CHANNEL=msedge node scripts/qa-anno-fontsize-bump.js
 */
require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = process.env.PORT || '18080';
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;
const outDir = path.join(__dirname, '..', 'runs', 'qa-anno-fontsize-bump');

async function waitList(page) {
  await page.waitForFunction(() => {
    const loader = document.getElementById('scene-loader');
    const modal = document.getElementById('scene-grid-modal');
    const loaderGone = !loader || loader.style.display === 'none' || getComputedStyle(loader).display === 'none';
    const modalOn = modal && (modal.style.display === 'flex' || getComputedStyle(modal).display === 'flex');
    return loaderGone && modalOn && document.querySelectorAll('#scene-grid-container .scene-item').length > 0;
  }, null, { timeout: 120000 });
}

async function waitInScene(page) {
  await page.waitForFunction(() => {
    const loader = document.getElementById('scene-loader');
    const modal = document.getElementById('scene-grid-modal');
    const modalOff = !modal || modal.style.display === 'none';
    const loaderGone = !loader || loader.style.display === 'none' || Number(loader.style.opacity || '1') < 0.08;
    return modalOff && Number(window.currentSceneIndex) >= 0 && !window.isLoadingScene && loaderGone;
  }, null, { timeout: 240000 });
  await page.waitForTimeout(1500);
}

async function enterByMatch(page, predSrc) {
  const idx = await page.evaluate((src) => {
    // eslint-disable-next-line no-new-func
    const pred = new Function('s', 'return (' + src + ')(s);');
    const scenes = window.customScenes || [];
    return scenes.findIndex((s) => s && pred(s));
  }, predSrc);
  if (idx < 0) throw new Error('scene not found: ' + predSrc);
  await page.evaluate((i) => {
    if (typeof window.switchScene === 'function') window.switchScene(i);
  }, idx);
  await waitInScene(page);
  return idx;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(120000);
  const out = { ok: false, shots: {}, metrics: {} };

  await page.goto(`${BASE}/Solid?sandbox=geometry`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitList(page);

  // 用户截图对应：冷暖光平衡（多条暖/冷/暖红色标）
  let sceneName = '冷暖光平衡';
  try {
    out.idx = await enterByMatch(page, "s => /冷暖光平衡/.test(String(s.name||''))");
  } catch (_e) {
    sceneName = '同色三性';
    out.idx = await enterByMatch(page, "s => /同色三性/.test(String(s.name||''))");
  }
  out.sceneName = sceneName;

  // 强制刷新样式（ensureDOM 会写最新 CSS）
  await page.evaluate(() => {
    if (window.ColorSampleAnnotationManager && typeof window.ColorSampleAnnotationManager.ensureDOM === 'function') {
      window.ColorSampleAnnotationManager.ensureDOM();
    }
    if (window.AnnotationManager && typeof window.AnnotationManager.ensureDOM === 'function') {
      window.AnnotationManager.ensureDOM();
    }
    if (window.ColorSampleAnnotationManager && window.camera) {
      window.ColorSampleAnnotationManager.updateScreenPositions(window.camera);
    }
  });
  await page.waitForTimeout(400);

  out.metrics = await page.evaluate(() => {
    const cs = document.querySelector('.anno-cs-label');
    const classic = document.querySelector('.anno-leader-label');
    const csCs = cs ? getComputedStyle(cs) : null;
    const clCs = classic ? getComputedStyle(classic) : null;
    const parseScale = (tr) => {
      const m = String(tr || '').match(/scale\(\s*([0-9.]+)\s*\)/i);
      return m ? Number(m[1]) : 1;
    };
    const csList = (window.colorSampleAnnoList || []).slice(0, 6).map((a) => ({
      text: String(a.labelText || '').slice(0, 40),
      tier: a._labelScaleTier,
      scale: a.domLabel ? parseScale(a.domLabel.style.transform) : null
    }));
    return {
      csCount: (window.colorSampleAnnoList || []).length,
      classicCount: (window.annoDataList || []).length,
      csFontSize: csCs ? csCs.fontSize : null,
      csPadding: csCs ? csCs.padding : null,
      classicFontSize: clCs ? clCs.fontSize : null,
      styleInject: !!document.getElementById('anno-cs-style-inject'),
      styleTextHas13: !!(document.getElementById('anno-cs-style-inject') || { textContent: '' }).textContent.includes('font-size:13px'),
      samples: csList,
      scalesHelper: (window.AnnotationManager && window.AnnotationManager.resolveDiscreteLabelScale)
        ? (() => {
            const d = { baseDist: 1, _labelScaleTier: 0 };
            return [
              window.AnnotationManager.resolveDiscreteLabelScale(d, 1.0),
              window.AnnotationManager.resolveDiscreteLabelScale({ baseDist: 1, _labelScaleTier: 0 }, 1.35),
              window.AnnotationManager.resolveDiscreteLabelScale({ baseDist: 1, _labelScaleTier: 0 }, 1.75)
            ];
          })()
        : null
    };
  });

  const shotPath = path.join(outDir, '01-warm-or-cs-labels.png');
  await page.screenshot({ path: shotPath, fullPage: false });
  out.shots.main = shotPath;

  const fsOk = out.metrics.csFontSize === '13px' || out.metrics.styleTextHas13;
  const padOk = String(out.metrics.csPadding || '').includes('2px') && String(out.metrics.csPadding || '').includes('6px');
  const scaleOk = Array.isArray(out.metrics.scalesHelper)
    && Math.abs(out.metrics.scalesHelper[0] - 1) < 0.01
    && Math.abs(out.metrics.scalesHelper[1] - 0.84) < 0.01
    && Math.abs(out.metrics.scalesHelper[2] - 0.7) < 0.01;
  out.ok = !!(fsOk && padOk && scaleOk && out.metrics.csCount >= 4);

  await browser.close();
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
