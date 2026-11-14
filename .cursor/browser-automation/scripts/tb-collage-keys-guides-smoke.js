/**
 * 方向键微调 + 十字辅助线（激活显示，约 3 秒无操作后消失）
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const PORT = process.env.PORT || 18080;
const PAGE =
  `http://127.0.0.1:${PORT}/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88%E7%A1%AE%E8%AE%A4/%E6%B7%98%E5%AE%9D%E5%AE%9D%E8%B4%9D_%E4%B8%BB%E5%9B%BE%E4%B8%8E%E8%AF%A6%E6%83%85_%E7%A1%AE%E8%AE%A4_2026-11-09.html`;
const runsDir = path.join(__dirname, '..', 'runs');
fs.mkdirSync(runsDir, { recursive: true });

function assert(cond, msg, d) {
  if (!cond) {
    console.error('FAIL', msg, d || '');
    process.exit(1);
  }
}

async function main() {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge',
    headless: true
  });
  const page = await browser.newPage();
  await page.goto(PAGE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  await page.locator('button.edit-hit[data-edit="1"]').filter({ hasText: '编辑贴图' }).first().click({ force: true });
  await page.waitForSelector('#modalMask.open');
  await page.click('#btnCollage');
  await page.waitForSelector('#collageMask.open');
  await page.waitForTimeout(500);

  /* 打开即应亮辅助线 */
  let guidesOn = await page.evaluate(() => {
    const g = document.getElementById('collageGuides');
    return !!(g && g.classList.contains('is-on') && g.querySelector('.collage-guide-h') && g.querySelector('.collage-guide-v'));
  });
  console.log('guides_on_open', guidesOn);
  assert(guidesOn, 'guides should show on open');
  await page.screenshot({ path: path.join(runsDir, 'tb-guides-on.png') });

  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 120;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#39c';
    ctx.fillRect(0, 0, 120, 120);
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = path.join(runsDir, 'tb-keys.png');
  fs.writeFileSync(png, Buffer.from(b64, 'base64'));
  await page.locator('#collageFilePick').setInputFiles([png]);
  await page.waitForTimeout(500);

  await page.locator('#collageStage .collage-layer').first().click({ force: true });
  await page.locator('#collageStage').focus();

  const before = await page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer');
    return el ? { left: el.style.left, top: el.style.top } : null;
  });
  assert(before, 'layer exists');

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(80);

  const after = await page.evaluate(() => {
    const el = document.querySelector('#collageStage .collage-layer');
    return el ? { left: el.style.left, top: el.style.top } : null;
  });
  console.log({ before, after });
  assert(before.left !== after.left || before.top !== after.top, 'arrows should nudge', { before, after });

  guidesOn = await page.evaluate(() => document.getElementById('collageGuides')?.classList.contains('is-on'));
  assert(guidesOn, 'guides should stay on after key nudge');

  /* 静止约 3.2s 后应消失 */
  await page.waitForTimeout(3300);
  const guidesOff = await page.evaluate(() => !document.getElementById('collageGuides')?.classList.contains('is-on'));
  console.log('guides_off_after_idle', guidesOff);
  assert(guidesOff, 'guides should hide after ~3s idle');
  await page.screenshot({ path: path.join(runsDir, 'tb-guides-off.png') });

  console.log('PASS keys+guides smoke');
  await browser.close();
  try { fs.unlinkSync(png); } catch (_e) {}
}

main().catch((e) => { console.error(e); process.exit(1); });
