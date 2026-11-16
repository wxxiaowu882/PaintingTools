/**
 * 冒烟：双写 API（仅 slot=qa，禁止碰主稿 tb-product-detail-slots.json）。
 * 依赖本地 18080 static-server。
 */
const path = require('path');
const fs = require('fs');

const PORT = process.env.PORT || 18080;
const API = `http://127.0.0.1:${PORT}/__api/tb-product-detail-draft?slot=qa`;
const DRAFT_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts',
  'tb-product-detail-slots.qa.json'
);
const PREV_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts',
  'tb-product-detail-slots.qa.prev.json'
);
const MAIN_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts',
  'tb-product-detail-slots.json'
);

function assert(cond, msg, detail) {
  if (!cond) {
    console.error('FAIL:', msg, detail == null ? '' : detail);
    process.exit(1);
  }
}

function mainMtime() {
  try {
    return fs.existsSync(MAIN_PATH) ? fs.statSync(MAIN_PATH).mtimeMs : 0;
  } catch (_e) {
    return 0;
  }
}

(async () => {
  const ping = await fetch(API).catch((e) => ({ ok: false, error: e }));
  assert(ping && typeof ping.json === 'function', 'API 不可用：请先启动 static-server 18080', ping && ping.error);

  const beforeMain = mainMtime();
  const marker = 'disk-persist-qa-' + Date.now();
  const store = {
    _meta: { updatedAt: new Date().toISOString(), schema: 1 },
    se: {
      overviewCopy: { '0': { tag: marker, show: { tag: true } } },
      mains: {},
      detail: {},
      overview: {},
      regions: {},
      mainCopy: {},
      detailText: {}
    }
  };

  const post1 = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'tb-product-detail-draft', slot: 'qa', store, updatedAt: store._meta.updatedAt })
  });
  const post1j = await post1.json();
  assert(post1.ok && post1j.ok && post1j.slot === 'qa', 'POST qa 应成功', post1j);
  assert(fs.existsSync(DRAFT_PATH), 'qa 磁盘文件应存在', DRAFT_PATH);

  const disk = JSON.parse(fs.readFileSync(DRAFT_PATH, 'utf8'));
  const tag = disk.store && disk.store.se && disk.store.se.overviewCopy && disk.store.se.overviewCopy['0'] && disk.store.se.overviewCopy['0'].tag;
  assert(tag === marker, 'qa 稿应含标记', { tag, marker });

  store.se.overviewCopy['0'].tag = marker + '-2';
  store._meta.updatedAt = new Date().toISOString();
  const post2 = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'tb-product-detail-draft', slot: 'qa', store, updatedAt: store._meta.updatedAt })
  });
  const post2j = await post2.json();
  assert(post2.ok && post2j.ok, '第二次 POST qa 应成功', post2j);
  assert(fs.existsSync(PREV_PATH), 'qa 应有 .prev', PREV_PATH);

  const getRes = await fetch(API, { cache: 'no-store' });
  const getJson = await getRes.json();
  assert(getJson.ok && getJson.exists && getJson.slot === 'qa', 'GET qa 应返回 store', getJson);

  const afterMain = mainMtime();
  assert(afterMain === beforeMain, '冒烟不得改动主稿文件 mtime', { beforeMain, afterMain, MAIN_PATH });

  console.log('PASS', { draft: DRAFT_PATH, slot: 'qa', updatedAt: getJson.updatedAt, mainUntouched: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
