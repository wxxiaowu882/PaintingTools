/**
 * 千牛发品 · CDP 附着与断点公共层
 *
 * 其它脚本：
 *   const qn = require('./_qn-cdp');
 *   const { browser, page, viaCdp } = await qn.attach({ preferPublish: true });
 *   await qn.saveDraft(page);
 *   qn.writeCheckpoint({ productId: 'geo', stage: 'attrs_ok' });
 *   // 附着模式禁止关浏览器；脚本末尾务必 process.exit
 */
'use strict';

require('./_playwright-browsers-path');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const baRoot = path.resolve(__dirname, '..');
const profileDir = path.join(baRoot, 'chrome-profile-qianniu');
const runsRoot = path.join(baRoot, 'runs', 'tb-qianniu-publish');
const fieldsRoot = path.join(baRoot, 'tb-publish-fields');
const DEFAULT_CDP = 'http://127.0.0.1:9222';

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function cdpEndpoint() {
  return process.env.TB_QN_CDP || process.env.CDP_URL || DEFAULT_CDP;
}

function cdpAlive(endpoint) {
  let host = '127.0.0.1';
  let port = 9222;
  try {
    const u = new URL(endpoint);
    host = u.hostname || host;
    port = Number(u.port) || 9222;
  } catch (_e) {}
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/json/version', timeout: 800 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function productRunsDir(productId) {
  const id = String(productId || 'shared').trim() || 'shared';
  const dir = path.join(runsRoot, 'by-product', id);
  ensureDir(dir);
  return dir;
}

function checkpointPath(productId) {
  if (productId) return path.join(productRunsDir(productId), 'checkpoint.json');
  return path.join(runsRoot, 'checkpoint.json');
}

function readCheckpoint(productId) {
  try {
    return JSON.parse(fs.readFileSync(checkpointPath(productId), 'utf8'));
  } catch (_e) {
    return { stage: 'idle', notes: [] };
  }
}

function writeCheckpoint(patch, productId) {
  ensureDir(path.dirname(checkpointPath(productId)));
  const prev = readCheckpoint(productId);
  const next = {
    ...prev,
    ...patch,
    productId: productId || prev.productId || null,
    updatedAt: new Date().toISOString(),
    notes: [...(prev.notes || []), ...(patch.notes || [])].slice(-60)
  };
  fs.writeFileSync(checkpointPath(productId), JSON.stringify(next, null, 2), 'utf8');
  console.log('[checkpoint]', next.productId || '-', next.stage || '', next.url || '');
  return next;
}

async function shot(page, name, productId) {
  const dir = productId ? productRunsDir(productId) : runsRoot;
  ensureDir(dir);
  const file = path.join(dir, `${String(Date.now()).slice(-8)}_${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log('[shot]', file);
  return file;
}

/**
 * @param {{ preferPublish?: boolean, preferUrlRe?: RegExp, allowLaunch?: boolean }} opts
 */
async function attach(opts) {
  const o = opts || {};
  const endpoint = cdpEndpoint();
  const alive = await cdpAlive(endpoint);
  if (alive || process.env.TB_QN_CDP || process.env.CDP_URL) {
    if (!alive) {
      throw new Error(
        `CDP 未就绪 ${endpoint}。先跑：node scripts/tb-qianniu-session.js`
      );
    }
    console.log('[attach]', endpoint);
    const browser = await chromium.connectOverCDP(endpoint);
    const context = browser.contexts()[0] || (await browser.newContext());
    const pages = context.pages();
    let page = null;
    if (o.preferUrlRe) {
      page = pages.find((p) => o.preferUrlRe.test(p.url()));
    }
    if (!page && o.preferPublish !== false) {
      page =
        pages.find((p) => /publish\.htm/i.test(p.url())) ||
        pages.find((p) => /upload\.taobao\.com|sell\.taobao\.com/i.test(p.url()));
    }
    page = page || pages[0] || (await context.newPage());
    return { browser, context, page, viaCdp: true, endpoint };
  }
  if (!o.allowLaunch) {
    throw new Error(
      `未设置 TB_QN_CDP 且 ${DEFAULT_CDP} 无会话。先：node scripts/tb-qianniu-session.js`
    );
  }
  console.log('[launch] persistent', profileDir);
  const context = await chromium.launchPersistentContext(profileDir, {
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: false,
    viewport: { width: 1440, height: 960 },
    locale: 'zh-CN',
    args: ['--remote-debugging-port=9222', '--disable-blink-features=AutomationControlled']
  });
  const page = context.pages()[0] || (await context.newPage());
  return { browser: null, context, page, viaCdp: false, endpoint: DEFAULT_CDP };
}

async function saveDraft(page) {
  const saved = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button, a, span')].find((el) =>
      /^保存草稿$/.test((el.textContent || '').trim())
    );
    if (!btn) return false;
    btn.click();
    return true;
  });
  console.log('[draft]', saved ? 'clicked' : 'button-missing');
  await page.waitForTimeout(2200);
  const toast = await page.evaluate(() => {
    const t = document.body.innerText || '';
    return t
      .split(/\n+/)
      .map((s) => s.trim())
      .filter((s) => /保存|成功|失败|草稿|请填写|必填/.test(s) && s.length < 80)
      .slice(0, 24);
  });
  if (toast.length) console.log('[toast]', toast);
  return { saved, toast };
}

function loadProductFieldConfig(productId) {
  const id = String(productId || '').trim();
  if (!id) throw new Error('productId required');
  const file = path.join(fieldsRoot, `${id}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`missing field config: ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function listProductFieldConfigs() {
  ensureDir(fieldsRoot);
  return fs
    .readdirSync(fieldsRoot)
    .filter((f) => f.endsWith('.json') && f !== '_index.json')
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

function loadIndex() {
  const file = path.join(fieldsRoot, '_index.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fieldStatusSummary(cfg) {
  const fields = Array.isArray(cfg.fields) ? cfg.fields : [];
  const counts = { todo: 0, proposed: 0, agreed: 0, blocked: 0 };
  for (const f of fields) {
    const s = String((f && f.status) || 'todo');
    if (counts[s] == null) counts[s] = 0;
    counts[s] += 1;
  }
  return { total: fields.length, ...counts };
}

module.exports = {
  baRoot,
  profileDir,
  runsRoot,
  fieldsRoot,
  DEFAULT_CDP,
  ensureDir,
  cdpEndpoint,
  cdpAlive,
  productRunsDir,
  checkpointPath,
  readCheckpoint,
  writeCheckpoint,
  shot,
  attach,
  saveDraft,
  loadProductFieldConfig,
  listProductFieldConfigs,
  loadIndex,
  fieldStatusSummary
};
