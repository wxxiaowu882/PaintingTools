/**
 * 验收：确认页「换成本机图片」选图后预览区必须出图
 * - 覆盖 File System Access 路径（mock showOpenFilePicker）
 * - 覆盖传统 file input 路径
 */
const path = require('path');
const fs = require('fs');
require('./_playwright-browsers-path.js');
const { chromium } = require('playwright');

const BASE = process.env.QA_BASE || 'http://localhost:18080';
const OUT = path.join(__dirname, '..', 'runs', 'taobao-pick-local-image-qa');
fs.mkdirSync(OUT, { recursive: true });

const CONFIRM =
  BASE +
  '/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html?p=port&v=pickqa1';

const SAMPLE_IMG = path.join(
  __dirname,
  '..',
  '..',
  '..',
  '自用工具文件_不部署',
  '设计方案确认',
  'assets',
  'port-catalog-scale-long.jpg'
);

async function openEditor(page) {
  await page.waitForSelector('.main-slot[data-copy-edit="1"] .edit-hit, .main-slot .edit-hit', {
    timeout: 30000
  });
  const hit = page.locator('.main-slot[data-kind="main"][data-key="0"] .edit-hit').first();
  if (await hit.count()) await hit.click();
  else await page.locator('.edit-hit').first().click();
  await page.waitForSelector('#modalMask.open, #modalMask[class*="open"]', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('#btnPick', { state: 'visible', timeout: 10000 });
}

async function previewState(page) {
  return page.evaluate(() => {
    const img = document.getElementById('previewImg');
    const hint = document.getElementById('saveHint');
    return {
      display: img && getComputedStyle(img).display,
      srcLen: img && (img.currentSrc || img.getAttribute('src') || '').length,
      naturalW: img && img.naturalWidth,
      naturalH: img && img.naturalHeight,
      draftLen: !!(window.__qaDraftSrcLen),
      hint: hint ? hint.textContent : ''
    };
  });
}

(async () => {
  const report = { ok: true, steps: [] };
  if (!fs.existsSync(SAMPLE_IMG)) {
    console.error('missing sample', SAMPLE_IMG);
    process.exit(1);
  }
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(CONFIRM, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(1200);
    await openEditor(page);
    report.steps.push({ name: 'editorOpen', ok: true });

    /* A) mock showOpenFilePicker → 点换成本机图片 */
    await page.evaluate(async ({ sampleBufB64, sampleName }) => {
      const bin = Uint8Array.from(atob(sampleBufB64), (c) => c.charCodeAt(0));
      const file = new File([bin], sampleName, { type: 'image/jpeg' });
      window.showOpenFilePicker = async () => [
        {
          kind: 'file',
          name: sampleName,
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          getFile: async () => file
        }
      ];
    }, {
      sampleBufB64: fs.readFileSync(SAMPLE_IMG).toString('base64').slice(0, 120000), // 截一段够解码预览
      sampleName: 'qa-pick-sample.jpg'
    });
    /* 上面截断 base64 可能坏 JPEG；改传完整小图：从原图再压一张小图更稳 */
  } catch (e) {
    /* continue below with sharper approach */
    report.steps.push({ name: 'pre', warn: String(e && e.message ? e.message : e) });
  }

  try {
    const sharp = require('sharp');
    const smallBuf = await sharp(SAMPLE_IMG)
      .resize({ width: 320, withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
    const smallPath = path.join(OUT, 'qa-sample.jpg');
    fs.writeFileSync(smallPath, smallBuf);

    await page.goto(CONFIRM, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForTimeout(1000);
    await openEditor(page);

    await page.evaluate(({ b64 }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const file = new File([bin], 'qa-pick-sample.jpg', { type: 'image/jpeg' });
      window.showOpenFilePicker = async () => [
        {
          kind: 'file',
          name: 'qa-pick-sample.jpg',
          queryPermission: async () => 'granted',
          requestPermission: async () => 'granted',
          getFile: async () => file
        }
      ];
    }, { b64: smallBuf.toString('base64') });

    await page.click('#btnPick');
    await page.waitForTimeout(800);
    /* 等 dataURL 读完 */
    await page.waitForFunction(() => {
      const img = document.getElementById('previewImg');
      return !!(img && img.style.display !== 'none' && (img.naturalWidth > 0 || (img.currentSrc || '').length > 32));
    }, { timeout: 15000 });
    const stA = await previewState(page);
    const shotA = path.join(OUT, 'preview-after-fs-api.png');
    await page.locator('#previewFrame').screenshot({ path: shotA });
    report.steps.push({ name: 'fsApiPick', stA, shotA });
    if (!(stA.srcLen > 32 && stA.display !== 'none')) {
      report.ok = false;
      report.error = 'fsApiPick preview empty';
    }

    /* B) 传统 input */
    await page.evaluate(() => {
      delete window.showOpenFilePicker;
    });
    await page.click('#btnPick');
    await page.waitForTimeout(200);
    await page.setInputFiles('#filePick', smallPath);
    await page.waitForTimeout(800);
    await page.waitForFunction(() => {
      const img = document.getElementById('previewImg');
      return !!(img && img.style.display !== 'none' && img.naturalWidth > 0);
    }, { timeout: 15000 });
    const stB = await previewState(page);
    const shotB = path.join(OUT, 'preview-after-input.png');
    await page.locator('#previewFrame').screenshot({ path: shotB });
    report.steps.push({ name: 'legacyInput', stB, shotB });
    if (!(stB.naturalW > 0)) {
      report.ok = false;
      report.error = (report.error ? report.error + '; ' : '') + 'legacyInput preview empty';
    }

    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } catch (e) {
    report.ok = false;
    report.error = String(e && e.stack ? e.stack : e);
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
    console.error(report.error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
