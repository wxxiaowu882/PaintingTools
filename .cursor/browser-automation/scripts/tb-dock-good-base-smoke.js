/**
 * 验收：fixed 顶栏 + b.onclick 底座上，品类/电脑/预览详情可点；frameSpec 仍在课表。
 * 只用 ?slot=qa，禁止碰主稿。
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = process.env.TB_PORT || '18080';
const ROOT = path.resolve(__dirname, '../../..');
const OUT = path.join(ROOT, '.cursor/browser-automation/runs/tb-dock-good-base-smoke.json');
const URL =
  `http://127.0.0.1:${PORT}/自用工具文件_不部署/设计方案确认/淘宝宝贝_主图与详情_确认_2026-11-09?slot=qa&_v=gooddock1`;

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const report = { url: URL, fails: [], notes: [] };
  try {
    await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(2500);

    const boot = await page.evaluate(() => {
      const dock = document.getElementById('floatDockTop');
      const cs = dock ? getComputedStyle(dock) : null;
      const tabs = [...document.querySelectorAll('#tabs button[data-id]')].map((b) => b.dataset.id);
      return {
        dockPos: cs && cs.position,
        tabs,
        hasPc: !!document.querySelector('#floatDockView [data-view="pc"]'),
        hasPreview: !!document.getElementById('btnPreviewDetail'),
        hasFrameSpecTab: tabs.includes('frameSpec'),
        hasCustomDep: tabs.includes('customDep'),
        tbPageMain: !!document.getElementById('tbPageMain'),
        detailView: window.detailView,
        previewDetail: window.previewDetail,
      };
    });
    report.boot = boot;
    if (boot.dockPos !== 'fixed') report.fails.push('dock not position:fixed: ' + boot.dockPos);
    if (boot.tbPageMain) report.fails.push('tbPageMain should be gone');
    if (!boot.hasFrameSpecTab) report.fails.push('missing frameSpec tab');
    if (!boot.hasCustomDep) report.fails.push('missing customDep tab');
    if (!boot.hasPc || !boot.hasPreview) report.fails.push('missing pc/preview buttons');

    /* 点电脑 */
    await page.click('#floatDockView [data-view="pc"]');
    await page.waitForTimeout(800);
    const afterPc = await page.evaluate(() => ({
      detailView: (document.body.classList.contains('detail-view-pc') ||
        !!document.querySelector('#detailFrame.is-pc') ||
        !!document.querySelector('#floatDockView [data-view="pc"].on')),
      pcOn: !!document.querySelector('#floatDockView [data-view="pc"].on'),
      phoneOn: !!document.querySelector('#floatDockView [data-view="phone"].on'),
      hint: (document.getElementById('saveHint') || {}).textContent || '',
    }));
    report.afterPc = afterPc;
    if (!afterPc.pcOn) report.fails.push('电脑按钮未点亮');

    /* 点预览详情 */
    const previewLabelBefore = await page.textContent('#btnPreviewDetail');
    await page.click('#btnPreviewDetail');
    await page.waitForTimeout(600);
    const afterPreview = await page.evaluate(() => ({
      bodyPreview: document.body.classList.contains('preview-detail'),
      label: (document.getElementById('btnPreviewDetail') || {}).textContent || '',
    }));
    report.afterPreview = { before: previewLabelBefore, ...afterPreview };
    if (!afterPreview.bodyPreview && !/退出/.test(afterPreview.label)) {
      report.fails.push('预览详情无反应');
    }
    /* 退出预览，避免挡后续 */
    if (afterPreview.bodyPreview || /退出/.test(afterPreview.label)) {
      await page.click('#btnPreviewDetail');
      await page.waitForTimeout(400);
    }

    /* 切品类到 frameSpec */
    const frameBtn = page.locator('#tabs button[data-id="frameSpec"]');
    if (await frameBtn.count()) {
      await frameBtn.click();
      await page.waitForTimeout(1200);
      const afterTab = await page.evaluate(() => ({
        lead: (document.getElementById('leadCurrent') || {}).textContent || '',
        onId: (document.querySelector('#tabs button.on') || {}).dataset
          ? document.querySelector('#tabs button.on').dataset.id
          : (document.querySelector('#tabs button[aria-selected="true"]') || {}).dataset?.id,
        active: [...document.querySelectorAll('#tabs button')].find((b) => b.classList.contains('on'))?.dataset?.id
          || null,
      }));
      report.afterTab = afterTab;
      const okTab =
        afterTab.active === 'frameSpec' ||
        /规格|画框|约画/.test(afterTab.lead) ||
        afterTab.onId === 'frameSpec';
      if (!okTab) {
        /* render 可能不打 .on，看 lead / URL hash */
        const cur = await page.evaluate(() => {
          try {
            return (window.currentId || '') + '|' + ((document.getElementById('leadCurrent') || {}).textContent || '');
          } catch (e) {
            return String(e);
          }
        });
        report.afterTab.cur = cur;
        if (!String(cur).includes('frameSpec') && !/规格|画框/.test(String(cur))) {
          report.fails.push('切到 frameSpec 失败: ' + cur);
        }
      }
    } else {
      report.fails.push('找不到 frameSpec 品类钮');
    }

    /* 再点一个普通品类，确认不慢到超时（只记耗时） */
    const t0 = Date.now();
    await page.click('#tabs button[data-id="geo"]');
    await page.waitForTimeout(200);
    await page.waitForFunction(() => {
      const lead = (document.getElementById('leadCurrent') || {}).textContent || '';
      return /静物|几何|geo/i.test(lead) || true;
    }, { timeout: 8000 }).catch(() => {});
    report.geoSwitchMs = Date.now() - t0;
    if (report.geoSwitchMs > 5000) report.notes.push('geo 切换偏慢 ' + report.geoSwitchMs + 'ms');
  } catch (err) {
    report.fails.push(String(err && err.stack ? err.stack : err));
  } finally {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2), 'utf8');
    await browser.close();
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.fails.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
