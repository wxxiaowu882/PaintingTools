const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const port = process.env.PORT ? Number(process.env.PORT) : 18080;

/**
 * 真截全局闸：首页/详情共用。
 * Playwright 开浏览器很重，并发两条极易把本机卡死；最多「1 条在跑 + 1 条排队」。
 */
let _tbWysiwygBakeTail = Promise.resolve();
let _tbWysiwygBakeInFlight = 0;
let _tbWysiwygBakeActive = null;
const TB_WYSIWYG_BAKE_MAX_IN_FLIGHT = 2; /* 1 running + 1 queued */
/** jobId → 真实进度（页面轮询）；完成后短暂保留 */
const _tbDetailBakeProgress = Object.create(null);

function setTbDetailBakeProgress(jobId, patch) {
  const id = String(jobId || '').trim().slice(0, 80);
  if (!id) return;
  const prev = _tbDetailBakeProgress[id] && typeof _tbDetailBakeProgress[id] === 'object'
    ? _tbDetailBakeProgress[id]
    : {};
  _tbDetailBakeProgress[id] = Object.assign({}, prev, patch || {}, {
    jobId: id,
    updatedAt: Date.now()
  });
}

function getTbDetailBakeProgress(jobId) {
  const id = String(jobId || '').trim().slice(0, 80);
  if (!id) return null;
  return _tbDetailBakeProgress[id] || null;
}

function clearTbDetailBakeProgressLater(jobId, ms) {
  const id = String(jobId || '').trim().slice(0, 80);
  if (!id) return;
  setTimeout(() => {
    try {
      delete _tbDetailBakeProgress[id];
    } catch (_e) { /* ignore */ }
  }, Math.max(1000, Number(ms) || 60000));
}

function withTbWysiwygBakeLock(meta, work) {
  if (_tbWysiwygBakeInFlight >= TB_WYSIWYG_BAKE_MAX_IN_FLIGHT) {
    const cur = _tbWysiwygBakeActive
      ? String(_tbWysiwygBakeActive.kind || '') +
        '/' +
        String(_tbWysiwygBakeActive.product || _tbWysiwygBakeActive.side || '')
      : '';
    const err = new Error(
      '真截忙：已有进行中与排队任务' +
        (cur ? '（当前 ' + cur + '）' : '') +
        '。请等完成后再点，避免多开卡死。'
    );
    err.code = 'BAKE_BUSY';
    return Promise.reject(err);
  }
  _tbWysiwygBakeInFlight += 1;
  const run = _tbWysiwygBakeTail.then(async () => {
    _tbWysiwygBakeActive = Object.assign(
      { startedAt: Date.now() },
      meta && typeof meta === 'object' ? meta : {}
    );
    try {
      return await work();
    } finally {
      _tbWysiwygBakeActive = null;
    }
  });
  _tbWysiwygBakeTail = run.then(
    () => undefined,
    () => undefined
  );
  return run.finally(() => {
    _tbWysiwygBakeInFlight = Math.max(0, _tbWysiwygBakeInFlight - 1);
  });
}

const HISTORY_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'align-overlay',
  'landmarks',
  'history'
);
const HISTORY_INDEX = path.join(HISTORY_DIR, 'index.json');

const PARAM_LABELS_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'param-labels.json'
);
const PARAM_LABELS_BACKUP_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'param-labels-backups'
);
const CUSTOM_IDENTITIES_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'custom-identities.json'
);
const CUSTOM_IDENTITIES_BACKUP_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'custom-identities-backups'
);
const PARAM_FAVORITES_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'param-favorites.json'
);
const PARAM_FAVORITES_BACKUP_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'param-favorites-backups'
);
const IDENTITY_TAXONOMY_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'identity-taxonomy.json'
);
const IDENTITY_TAXONOMY_BACKUP_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GNM头模工坊',
  'data',
  'identity-taxonomy-backups'
);
const GLB_DIR_HISTORY_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GBL管理器',
  'data',
  'dir-history.json'
);
const GLB_DIR_HISTORY_BACKUP_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  'GBL管理器',
  'data',
  'dir-history-backups'
);
const TAOBAO_ATELIER_SLOTS_PATH = path.join(
  repoRoot,
  '自用工具文件_不部署',
  '设计方案确认',
  '淘宝店铺装修_深色画室_槽位状态.json'
);
const TAOBAO_ATELIER_USER_SLOTS_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  '淘宝店铺装修素材_2026-11',
  'atelier-src',
  'user-slots'
);
/** 淘宝主图详情确认页：浏览器外持久草稿（不进 git；含贴图 dataURL） */
const TB_PRODUCT_DETAIL_DRAFT_DIR = path.join(
  repoRoot,
  '自用工具文件_不部署',
  '设计方案确认',
  'drafts'
);
const TB_PRODUCT_DETAIL_DRAFT_PATH = path.join(
  TB_PRODUCT_DETAIL_DRAFT_DIR,
  'tb-product-detail-slots.json'
);
const TB_PRODUCT_DETAIL_DRAFT_PREV_PATH = path.join(
  TB_PRODUCT_DETAIL_DRAFT_DIR,
  'tb-product-detail-slots.prev.json'
);
const TB_PRODUCT_DETAIL_DRAFT_HISTORY_DIR = path.join(
  TB_PRODUCT_DETAIL_DRAFT_DIR,
  'history'
);
/** 确认页贴图实体：草稿 JSON 只记链接，像素落此目录（不进 git） */
const TB_PRODUCT_DETAIL_ASSET_DIR = path.join(TB_PRODUCT_DETAIL_DRAFT_DIR, 'assets');
const TB_PRODUCT_DETAIL_ASSET_URL_PREFIX =
  '/自用工具文件_不部署/设计方案确认/drafts/assets';
const TB_PRODUCT_DETAIL_ASSET_MAX_BYTES = 48 * 1024 * 1024;
/** 详情/首页切图落盘：drafts/export/{pid}/detail/{zoneId}.(png|jpg) */
const TB_BAKE_EXPORT_ROOT = path.join(TB_PRODUCT_DETAIL_DRAFT_DIR, 'export');
const TB_BAKE_ZONE_URL_PREFIX = '/自用工具文件_不部署/设计方案确认/drafts/export';
const TB_BAKE_ZONE_MAX_BYTES = 24 * 1024 * 1024;

function sanitizeBakePid(raw) {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '');
  return s.slice(0, 48) || '';
}

function sanitizeBakeZoneId(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '');
  return s.slice(0, 80) || '';
}

function bakeExtFromHint(hint, contentType) {
  const h = String(hint || '')
    .trim()
    .toLowerCase()
    .replace(/^\./, '');
  if (h === 'png' || h === 'jpg' || h === 'jpeg') return h === 'jpeg' ? 'jpg' : h;
  const ct = String(contentType || '').toLowerCase();
  if (ct.indexOf('png') >= 0) return 'png';
  if (ct.indexOf('jpeg') >= 0 || ct.indexOf('jpg') >= 0) return 'jpg';
  return 'png';
}

function bakeZonePaths(pid, zoneId, extHint) {
  const p = sanitizeBakePid(pid);
  let z = sanitizeBakeZoneId(zoneId);
  if (!p || !z) return null;
  const dir = path.join(TB_BAKE_EXPORT_ROOT, p, 'detail');
  let ext = 'png';
  const m = z.match(/^(.*)\.(png|jpe?g)$/i);
  if (m) {
    z = sanitizeBakeZoneId(m[1]);
    ext = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase();
  } else if (extHint) {
    ext = bakeExtFromHint(extHint);
  }
  const baseId = z;
  const fileName = baseId + '.' + ext;
  const abs = path.join(dir, fileName);
  const url =
    TB_BAKE_ZONE_URL_PREFIX +
    '/' +
    encodeURIComponent(p).replace(/%2F/gi, '/') +
    '/detail/' +
    encodeURIComponent(fileName).replace(/%2F/gi, '/');
  return { pid: p, zoneId: baseId, dir, fileName, abs, url, ext };
}

async function handleTbHomeWysiwygBakeApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'POST only' }));
    return;
  }
  try {
    const raw = await readRawBody(req);
    let body = {};
    try {
      body = raw && raw.length ? JSON.parse(raw.toString('utf8')) : {};
    } catch (_e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'bad json' }));
      return;
    }
    /* 与详情烤图同：每次清 require 缓存，避免改 ALLOWED/强制 1:1 后仍跑旧模块 */
    const bakeModPath = require.resolve('./tb-home-wysiwyg-bake');
    try { delete require.cache[bakeModPath]; } catch (_eCache) { /* ignore */ }
    const { bakeHomeWysiwyg } = require('./tb-home-wysiwyg-bake');
    const result = await withTbWysiwygBakeLock(
      { kind: 'home', side: body.side === 'pc' ? 'pc' : 'phone' },
      () =>
        bakeHomeWysiwyg({
          side: body.side === 'pc' ? 'pc' : 'phone',
          pageUrl: body.pageUrl ? String(body.pageUrl) : undefined,
          dpr: body.dpr,
          port,
          zoneIds: Array.isArray(body.zoneIds) ? body.zoneIds : undefined,
        })
    );
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(result));
  } catch (e) {
    const busy = e && e.code === 'BAKE_BUSY';
    res.writeHead(busy ? 503 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: false,
        error: (e && e.message) || String(e),
        code: busy ? 'BAKE_BUSY' : undefined,
      })
    );
  }
}

async function handleTbDetailWysiwygBakeProgressApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  if (req.method !== 'GET') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'GET only' }));
    return;
  }
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  const jobId = u.searchParams.get('jobId') || '';
  const progress = getTbDetailBakeProgress(jobId);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(
    JSON.stringify({
      ok: true,
      jobId: String(jobId || ''),
      progress: progress || null,
    })
  );
}

async function handleTbDetailWysiwygBakeApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'POST only' }));
    return;
  }
  let jobId = '';
  try {
    const raw = await readRawBody(req);
    let body = {};
    try {
      body = raw && raw.length ? JSON.parse(raw.toString('utf8')) : {};
    } catch (_e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'bad json' }));
      return;
    }
    jobId = String(body.jobId || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '')
      .slice(0, 80);
    if (!jobId) {
      jobId = 'job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    }
    setTbDetailBakeProgress(jobId, {
      phase: 'queued',
      done: 0,
      total: 0,
      pct: 0,
      message: '已入队，等待真截闸…',
    });
    /* 每次清缓存再 require：扩 pilot 品后不必整进程重启才认 ALLOWED */
    const bakeModPath = require.resolve('./tb-detail-wysiwyg-bake');
    try { delete require.cache[bakeModPath]; } catch (_eCache) { /* ignore */ }
    const { bakeDetailWysiwyg } = require('./tb-detail-wysiwyg-bake');
    const result = await withTbWysiwygBakeLock(
      {
        kind: 'detail',
        product: body.product,
        bakeKind: body.kind || 'all',
        jobId,
      },
      () =>
        bakeDetailWysiwyg({
          product: body.product,
          kind: body.kind,
          zoneIds: Array.isArray(body.zoneIds) ? body.zoneIds : undefined,
          mainKeys: Array.isArray(body.mainKeys) ? body.mainKeys : undefined,
          pageUrl: body.pageUrl ? String(body.pageUrl) : undefined,
          dpr: body.dpr,
          port,
          slot: body.slot ? String(body.slot) : undefined,
          jobId,
          onProgress: (p) => setTbDetailBakeProgress(jobId, p),
        })
    );
    setTbDetailBakeProgress(jobId, {
      phase: 'done',
      pct: 100,
      message: '真截完成',
    });
    clearTbDetailBakeProgressLater(jobId, 90000);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify(Object.assign({}, result, { jobId })));
  } catch (e) {
    const busy = e && e.code === 'BAKE_BUSY';
    if (jobId) {
      setTbDetailBakeProgress(jobId, {
        phase: 'error',
        message: (e && e.message) || String(e),
      });
      clearTbDetailBakeProgressLater(jobId, 90000);
    }
    res.writeHead(busy ? 503 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: false,
        error: (e && e.message) || String(e),
        code: busy ? 'BAKE_BUSY' : undefined,
        jobId: jobId || undefined,
      })
    );
  }
}

async function handleTbBakeZoneApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  try {
    if (req.method === 'GET') {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const pid = sanitizeBakePid(u.searchParams.get('pid') || '');
      const zoneId = sanitizeBakeZoneId(u.searchParams.get('zoneId') || '');
      if (!pid) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'pid required' }));
        return;
      }
      if (zoneId) {
        const paths = bakeZonePaths(pid, zoneId);
        if (!paths || !fs.existsSync(paths.abs)) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'not found' }));
          return;
        }
        const st = fs.statSync(paths.abs);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            ok: true,
            pid: paths.pid,
            zoneId: paths.zoneId,
            fileName: paths.fileName,
            url: paths.url,
            bytes: st.size,
            mtimeMs: st.mtimeMs,
          })
        );
        return;
      }
      const dir = path.join(TB_BAKE_EXPORT_ROOT, pid, 'detail');
      if (!fs.existsSync(dir)) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ ok: true, pid, zones: [] }));
        return;
      }
      const byId = Object.create(null);
      fs.readdirSync(dir)
        .filter((n) => /\.(png|jpe?g)$/i.test(n) && !n.startsWith('_') && !n.startsWith('.'))
        .forEach((fileName) => {
          const abs = path.join(dir, fileName);
          const st = fs.statSync(abs);
          const id = fileName.replace(/\.(png|jpe?g)$/i, '');
          const ext = (fileName.match(/\.(png|jpe?g)$/i) || [])[1].toLowerCase();
          const prev = byId[id];
          const nextExt = ext === 'jpeg' ? 'jpg' : ext;
          /* 同 id 同时有 png/jpg：优先 jpg（首页/详情均高质量 JPG 主路径） */
          if (prev && prev.ext === 'jpg' && nextExt !== 'jpg') return;
          if (prev && prev.ext === nextExt && prev.mtimeMs >= st.mtimeMs) return;
          const paths = bakeZonePaths(pid, id, nextExt);
          byId[id] = {
            id,
            fileName,
            ext: nextExt,
            url: paths ? paths.url : '',
            bytes: st.size,
            mtimeMs: st.mtimeMs,
          };
        });
      const zones = Object.keys(byId)
        .sort()
        .map((k) => byId[k]);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ ok: true, pid, zones }));
      return;
    }
    if (req.method === 'POST') {
      let pid = '';
      let zoneId = '';
      try {
        pid = decodeURIComponent(String(req.headers['x-bake-pid'] || '').trim());
      } catch (_e) {
        pid = String(req.headers['x-bake-pid'] || '').trim();
      }
      try {
        zoneId = decodeURIComponent(String(req.headers['x-bake-zone-id'] || '').trim());
      } catch (_e2) {
        zoneId = String(req.headers['x-bake-zone-id'] || '').trim();
      }
      const extHint = bakeExtFromHint(
        req.headers['x-bake-ext'] || '',
        req.headers['content-type'] || ''
      );
      const paths = bakeZonePaths(pid, zoneId, extHint);
      if (!paths) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'bad pid or zoneId' }));
        return;
      }
      const buf = await readRawBody(req);
      if (!buf || !buf.length) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'empty body' }));
        return;
      }
      if (buf.length > TB_BAKE_ZONE_MAX_BYTES) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'file too large', maxBytes: TB_BAKE_ZONE_MAX_BYTES }));
        return;
      }
      fs.mkdirSync(paths.dir, { recursive: true });
      fs.writeFileSync(paths.abs, buf);
      /* 新写任一侧时删同 id 另一后缀，避免 hydrate 捡到旧图 */
      if (paths.ext === 'png') {
        for (const legacy of ['.jpg', '.jpeg']) {
          try {
            const p = path.join(paths.dir, paths.zoneId + legacy);
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch (_eDel) { /* ignore */ }
        }
      } else if (paths.ext === 'jpg') {
        try {
          const p = path.join(paths.dir, paths.zoneId + '.png');
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch (_eDel2) { /* ignore */ }
      }
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          pid: paths.pid,
          zoneId: paths.zoneId,
          fileName: paths.fileName,
          url: paths.url,
          size: buf.length,
          path: paths.abs,
        })
      );
      return;
    }
    if (req.method === 'DELETE') {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const paths = bakeZonePaths(u.searchParams.get('pid'), u.searchParams.get('zoneId'));
      if (!paths) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'bad pid or zoneId' }));
        return;
      }
      if (fs.existsSync(paths.abs)) fs.unlinkSync(paths.abs);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, deleted: true }));
      return;
    }
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.md': 'text/markdown; charset=utf-8',
  // 课程样片试播需要正确 MIME + Range，否则 <video> seekable 常为 0-0
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS,HEAD');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
}

/** 静态文件：支持 Range（HTML5 video 拖进度必需） */
function sendStaticFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type = contentTypes[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const total = stat.size;
  cors(res);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(String(range).trim());
    if (!m) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    let start = m[1] === '' ? 0 : parseInt(m[1], 10);
    let end = m[2] === '' ? total - 1 : parseInt(m[2], 10);
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    end = Math.min(end, total - 1);
    const chunk = end - start + 1;
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': chunk,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': total,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(filePath).pipe(res);
}

function resolvePath(urlPath) {
  // 部分客户端会把中文路径以未编码 UTF-8 送来；decodeURIComponent 会抛 URI malformed。
  const rawPath = (urlPath || '/').split('?')[0];
  let pathname = rawPath;
  try {
    pathname = decodeURIComponent(rawPath);
  } catch (_) {
    try {
      pathname = decodeURIComponent(escape(rawPath));
    } catch (__ ) {
      pathname = rawPath;
    }
  }
  if (pathname === '/') pathname = '/index.html';
  const cleaned = pathname.replace(/^\/+/, '');
  let absolutePath = path.resolve(repoRoot, cleaned);

  if (fs.existsSync(absolutePath) && fs.statSync(absolutePath).isDirectory()) {
    const htmlCandidate = path.join(absolutePath, 'index.html');
    if (fs.existsSync(htmlCandidate)) absolutePath = htmlCandidate;
  } else if (!fs.existsSync(absolutePath) && !path.extname(absolutePath)) {
    const htmlCandidate = `${absolutePath}.html`;
    if (fs.existsSync(htmlCandidate)) absolutePath = htmlCandidate;
  }

  if (!absolutePath.startsWith(repoRoot)) return null;
  return absolutePath;
}

function readIndex() {
  try {
    if (!fs.existsSync(HISTORY_INDEX)) return { version: 1, versions: [] };
    const data = JSON.parse(fs.readFileSync(HISTORY_INDEX, 'utf8'));
    if (!Array.isArray(data.versions)) return { version: 1, versions: [] };
    return data;
  } catch (_) {
    return { version: 1, versions: [] };
  }
}

function writeIndex(data) {
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  fs.writeFileSync(HISTORY_INDEX, JSON.stringify(data, null, 2), 'utf8');
}

function safeHistoryFileName(id) {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safe || `v_${Date.now()}`}.json`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

async function handleHistoryApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET') {
    const index = readIndex();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(index));
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }

  const body = await readBody(req);
  const action = body.action || 'save';
  fs.mkdirSync(HISTORY_DIR, { recursive: true });

  if (action === 'save') {
    const entry = body.entry;
    if (!entry?.id || !entry?.payload) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing entry' }));
      return;
    }
    const file = safeHistoryFileName(entry.id);
    const full = { ...entry, file };
    fs.writeFileSync(path.join(HISTORY_DIR, file), JSON.stringify(full, null, 2), 'utf8');
    const index = readIndex();
    index.versions = (index.versions || []).filter((v) => v.id !== entry.id);
    index.versions.push({
      id: full.id,
      note: full.note || '',
      createdAt: full.createdAt,
      pointCount: full.pointCount,
      preTrsSummary: full.preTrsSummary || '',
      warpSummary: full.warpSummary || '',
      file,
    });
    while (index.versions.length > 40) {
      const old = index.versions.shift();
      if (old?.file) {
        const p = path.join(HISTORY_DIR, old.file);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    writeIndex(index);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, file, index }));
    return;
  }

  if (action === 'delete') {
    const id = body.id;
    const index = readIndex();
    const hit = (index.versions || []).find((v) => v.id === id);
    index.versions = (index.versions || []).filter((v) => v.id !== id);
    if (hit?.file) {
      const p = path.join(HISTORY_DIR, hit.file);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    writeIndex(index);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, index }));
    return;
  }

  res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: false, error: `unknown action ${action}` }));
}

function writeWorkshopJsonWithBackup(filePath, backupDir, backupPrefix, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  if (fs.existsSync(filePath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(filePath, path.join(backupDir, `${backupPrefix}_${stamp}.json`));
    const backups = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith(`${backupPrefix}_`) && f.endsWith('.json'))
      .sort();
    while (backups.length > 30) {
      const old = backups.shift();
      try {
        fs.unlinkSync(path.join(backupDir, old));
      } catch (_) {}
    }
  }
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

async function handleJsonFileApi(req, res, { filePath, backupDir, backupPrefix, buildPayload }) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === 'GET') {
    try {
      const raw = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '{}';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(raw);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    const payload = buildPayload(body);
    writeWorkshopJsonWithBackup(filePath, backupDir, backupPrefix, payload);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, path: filePath }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

async function handleParamLabelsApi(req, res) {
  await handleJsonFileApi(req, res, {
    filePath: PARAM_LABELS_PATH,
    backupDir: PARAM_LABELS_BACKUP_DIR,
    backupPrefix: 'param-labels',
    buildPayload: (body) => ({
      kind: 'gnmWorkshopParamLabels',
      version: Number(body.version) || 1,
      updatedAt: new Date().toISOString(),
      identity: body.identity && typeof body.identity === 'object' ? body.identity : {},
      expression: body.expression && typeof body.expression === 'object' ? body.expression : {},
      pose: body.pose && typeof body.pose === 'object' ? body.pose : {},
      commonIdentity:
        body.commonIdentity && typeof body.commonIdentity === 'object' ? body.commonIdentity : {},
      commonExpression:
        body.commonExpression && typeof body.commonExpression === 'object'
          ? body.commonExpression
          : {},
      component: body.component && typeof body.component === 'object' ? body.component : {},
    }),
  });
}

async function handleCustomIdentitiesApi(req, res) {
  await handleJsonFileApi(req, res, {
    filePath: CUSTOM_IDENTITIES_PATH,
    backupDir: CUSTOM_IDENTITIES_BACKUP_DIR,
    backupPrefix: 'custom-identities',
    buildPayload: (body) => {
      const identities = Array.isArray(body.identities)
        ? body.identities.filter((x) => x?.id && x?.name && Array.isArray(x.identity))
        : [];
      return {
        kind: 'gnmWorkshopCustomIdentities',
        version: Number(body.version) || 1,
        updatedAt: new Date().toISOString(),
        identities,
      };
    },
  });
}

async function handleParamFavoritesApi(req, res) {
  await handleJsonFileApi(req, res, {
    filePath: PARAM_FAVORITES_PATH,
    backupDir: PARAM_FAVORITES_BACKUP_DIR,
    backupPrefix: 'param-favorites',
    buildPayload: (body) => {
      const favorites = Array.isArray(body.favorites)
        ? body.favorites.filter((k) => typeof k === 'string' && k.includes(':'))
        : [];
      return {
        kind: 'gnmWorkshopParamFavorites',
        version: Number(body.version) || 1,
        updatedAt: new Date().toISOString(),
        favorites,
      };
    },
  });
}

async function handleIdentityTaxonomyApi(req, res) {
  await handleJsonFileApi(req, res, {
    filePath: IDENTITY_TAXONOMY_PATH,
    backupDir: IDENTITY_TAXONOMY_BACKUP_DIR,
    backupPrefix: 'identity-taxonomy',
    buildPayload: (body) => {
      const clusters = Array.isArray(body.clusters)
        ? body.clusters
            .filter((c) => c?.id && Array.isArray(c.indices) && c.indices.length)
            .map((c) => ({
              id: String(c.id),
              name: String(c.name || c.defaultName || c.id).trim() || String(c.id),
              defaultName: String(c.defaultName || c.name || c.id).trim(),
              medoid: c.medoid != null ? Number(c.medoid) : null,
              indices: [...new Set(c.indices.map((x) => Number(x) | 0))].sort((a, b) => a - b),
              meanMagCos: c.meanMagCos,
              regionHint: c.regionHint || '',
            }))
        : [];
      if (!clusters.length) {
        throw new Error('identity taxonomy clusters cannot be empty');
      }
      return {
        kind: 'gnmWorkshopIdentityTaxonomy',
        version: Number(body.version) || 1,
        updatedAt: new Date().toISOString(),
        source: body.source && typeof body.source === 'object' ? body.source : {},
        scope:
          body.scope && typeof body.scope === 'object'
            ? body.scope
            : { groupId: 'head', start: 0, count: 170 },
        clusters,
      };
    },
  });
}

async function handleGlbDirHistoryApi(req, res) {
  const isSyntheticTestDirName = (name) =>
    /^(copy_src|copy_dst|folder_alpha|folder_beta|folder_del_[ab]|reveal_folder)$/i.test(
      String(name || '').trim()
    );
  await handleJsonFileApi(req, res, {
    filePath: GLB_DIR_HISTORY_PATH,
    backupDir: GLB_DIR_HISTORY_BACKUP_DIR,
    backupPrefix: 'dir-history',
    buildPayload: (body) => {
      const folders = Array.isArray(body.folders)
        ? body.folders
            .filter((f) => f && typeof f.path === 'string' && f.path.trim())
            .filter((f) => !isSyntheticTestDirName(f.name) && !isSyntheticTestDirName(f.path))
            .map((f) => {
              const pathStr = String(f.path).trim().replace(/\//g, '\\');
              const absRaw = f.absPath != null ? String(f.absPath).trim().replace(/\//g, '\\') : '';
              const absPath = absRaw && (/^[a-zA-Z]:\\/.test(absRaw) || absRaw.startsWith('\\\\'))
                ? absRaw.replace(/[\\\/]+$/, '')
                : '';
              const row = {
                id: String(f.id || `dir_${Date.now()}`),
                path: pathStr,
                name: String(f.name || path.basename(pathStr) || f.path).trim(),
                lastUsed: Number(f.lastUsed) || Date.now(),
              };
              if (absPath) row.absPath = absPath;
              return row;
            })
            .slice(0, 40)
        : [];
      // 若客户端只提交了自测假目录，写成空列表，避免再次污染
      return {
        kind: 'glbManagerDirHistory',
        version: Number(body.version) || 1,
        updatedAt: new Date().toISOString(),
        lastId: body.lastId && folders.some((f) => f.id === String(body.lastId))
          ? String(body.lastId)
          : folders[0]?.id || null,
        folders,
      };
    },
  });
}

/** 在 Windows 资源管理器中打开并选中文件（或打开目录） */
async function handleRevealInExplorerApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    let target = String(body.path || body.filePath || '').trim().replace(/\//g, '\\');
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing path' }));
      return;
    }
    target = path.normalize(target);
    if (!path.isAbsolute(target)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'path must be absolute' }));
      return;
    }
    if (!fs.existsSync(target)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'path not found', path: target }));
      return;
    }
    if (process.platform === 'win32') {
      const st = fs.statSync(target);
      if (st.isDirectory()) {
        spawn('explorer', [target], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('explorer', [`/select,${target}`], { detached: true, stdio: 'ignore' }).unref();
      }
    } else {
      const folder = fs.statSync(target).isDirectory() ? target : path.dirname(target);
      spawn('xdg-open', [folder], { detached: true, stdio: 'ignore' }).unref();
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, path: target }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

function assertPathInsideRoot(rootAbs, targetAbs) {
  const root = path.normalize(rootAbs).replace(/[\\\/]+$/, '');
  const target = path.normalize(targetAbs);
  const rootLower = root.toLowerCase();
  const targetLower = target.toLowerCase();
  if (targetLower !== rootLower && !targetLower.startsWith(rootLower + path.sep)) {
    throw new Error('path escapes root');
  }
  return target;
}

function pickFolderNative() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'pick-folder only supported on Windows' });
      return;
    }
    const outFile = path.join(
      require('os').tmpdir(),
      `glb-pick-folder-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`
    );
    // 直启 powershell -STA（勿再套 cmd start /wait：部分宿主下 start 秒退，网页会误当成「取消」）
    // TopMost 小窗作 owner，避免对话框藏在浏览器后
    const psScript = `
$ErrorActionPreference = 'Stop'
$out = ${JSON.stringify(outFile)}
[System.IO.File]::WriteAllText($out, 'STARTED', [System.Text.UTF8Encoding]::new($false))
try {
  Add-Type -AssemblyName System.Windows.Forms
  $form = New-Object System.Windows.Forms.Form
  $form.TopMost = $true
  $form.ShowInTaskbar = $true
  $form.Text = 'GLB选文件夹'
  $form.FormBorderStyle = 'FixedToolWindow'
  $form.StartPosition = 'CenterScreen'
  $form.Size = New-Object System.Drawing.Size(320, 80)
  $form.Show()
  $form.Activate()
  $form.BringToFront()
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = '选择 GLB 模型文件夹（将记住完整路径）'
  $d.ShowNewFolderButton = $true
  $r = $d.ShowDialog($form)
  $form.Close()
  $form.Dispose()
  if ($r -eq [System.Windows.Forms.DialogResult]::OK -and $d.SelectedPath) {
    [System.IO.File]::WriteAllText($out, $d.SelectedPath, [System.Text.UTF8Encoding]::new($false))
  } else {
    [System.IO.File]::WriteAllText($out, 'USER_CANCEL', [System.Text.UTF8Encoding]::new($false))
  }
} catch {
  [System.IO.File]::WriteAllText($out, ('ERROR:' + $_.Exception.Message), [System.Text.UTF8Encoding]::new($false))
  exit 1
}
`;
    const psPath = path.join(
      require('os').tmpdir(),
      `glb-pick-folder-${Date.now()}.ps1`
    );
    try {
      fs.writeFileSync(psPath, psScript, 'utf8');
    } catch (e) {
      resolve({ ok: false, error: e.message || String(e) });
      return;
    }
    const t0 = Date.now();
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', psPath],
      {
        windowsHide: false,
        detached: false,
        stdio: 'ignore',
        shell: false,
      }
    );
    child.on('error', (e) => {
      try { fs.unlinkSync(psPath); } catch (_) {}
      try { fs.unlinkSync(outFile); } catch (_) {}
      resolve({ ok: false, error: e.message || String(e), elapsedMs: Date.now() - t0 });
    });
    child.on('close', () => {
      let selected = '';
      try {
        if (fs.existsSync(outFile)) selected = fs.readFileSync(outFile, 'utf8').trim();
      } catch (_) {}
      try { fs.unlinkSync(psPath); } catch (_) {}
      try { fs.unlinkSync(outFile); } catch (_) {}
      const elapsedMs = Date.now() - t0;
      if (!selected || selected === 'STARTED') {
        // 秒退且无结果：不是用户点取消，是对话框没真正起来
        resolve({
          ok: false,
          cancelled: elapsedMs >= 800,
          error: elapsedMs < 800 ? 'native picker exited too fast' : 'cancelled',
          elapsedMs,
        });
        return;
      }
      if (selected === 'USER_CANCEL') {
        resolve({ ok: false, cancelled: true, error: 'cancelled', elapsedMs });
        return;
      }
      if (selected.startsWith('ERROR:')) {
        resolve({ ok: false, error: selected.slice(6), elapsedMs });
        return;
      }
      resolve({ ok: true, path: path.normalize(selected), elapsedMs });
    });
  });
}

function isModelAssetFileName(name) {
  const n = String(name || '').toLowerCase();
  // docs/m 密文假后缀 .png；明文仍 .glb。真图缩略图不进该目录。
  return n.endsWith('.glb') || n.endsWith('.png');
}

function listGlbFilesUnder(rootAbs) {
  const root = path.normalize(rootAbs);
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const ent of entries) {
      if (!ent.name || ent.name === '.' || ent.name === '..') continue;
      const abs = path.join(dir, ent.name);
      const childRel = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(abs, childRel);
      } else if (ent.isFile() && isModelAssetFileName(ent.name)) {
        try {
          const st = fs.statSync(abs);
          out.push({
            rel: childRel.replace(/\\/g, '/'),
            name: ent.name,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        } catch (_) {}
      }
    }
  };
  walk(root, '');
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

async function handlePickFolderApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  const result = await pickFolderNative();
  res.writeHead(result.ok ? 200 : result.cancelled ? 200 : 500, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(result));
}

function isLoopbackRequest(req) {
  const ra = (req.socket && req.socket.remoteAddress) || '';
  return (
    ra === '127.0.0.1' ||
    ra === '::1' ||
    ra === '::ffff:127.0.0.1' ||
    ra === 'localhost'
  );
}

function resolveTbProductDetailDraftPaths(slotRaw) {
  const slot = String(slotRaw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  const suffix = slot ? `.${slot}` : '';
  const histPrefix = slot ? `tb-draft-${slot}_` : 'tb-draft_';
  return {
    slot: slot || 'main',
    draftPath: path.join(TB_PRODUCT_DETAIL_DRAFT_DIR, `tb-product-detail-slots${suffix}.json`),
    prevPath: path.join(TB_PRODUCT_DETAIL_DRAFT_DIR, `tb-product-detail-slots${suffix}.prev.json`),
    histPrefix,
  };
}

/** 统计草稿里有实质内容的贴图数（与确认页 countStoreSrc 同口径） */
function countTbDraftStoreSrc(root) {
  let n = 0;
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (typeof o.src === 'string' && o.src.length > 20) n += 1;
    for (const v of Object.values(o)) walk(v);
  })(root);
  return n;
}

function collectTbDraftAssetNames(store) {
  const names = new Set();
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (typeof o.src === 'string' && o.src.indexOf('/drafts/assets/') >= 0) {
      try {
        const base = decodeURIComponent(String(o.src).split('/').pop() || '');
        if (base) names.add(base);
      } catch (_e) {
        const base2 = String(o.src).split('/').pop() || '';
        if (base2) names.add(base2);
      }
    }
    for (const v of Object.values(o)) walk(v);
  })(store);
  return names;
}

/** 自动清理未被当前草稿引用的 assets；不需人工确认。桌面原图备份不在此目录。 */
function gcUnreferencedTbAssets(store) {
  const result = { scanned: 0, referenced: 0, deleted: 0, skippedRecent: 0, errors: 0 };
  try {
    fs.mkdirSync(TB_PRODUCT_DETAIL_ASSET_DIR, { recursive: true });
    const refs = collectTbDraftAssetNames(store);
    result.referenced = refs.size;
    const files = fs.readdirSync(TB_PRODUCT_DETAIL_ASSET_DIR);
    const now = Date.now();
    for (const name of files) {
      const abs = path.join(TB_PRODUCT_DETAIL_ASSET_DIR, name);
      let st;
      try {
        st = fs.statSync(abs);
      } catch (_e) {
        continue;
      }
      if (!st.isFile()) continue;
      result.scanned += 1;
      if (refs.has(name)) continue;
      /* 刚上传未写入草稿的短窗口，避免误删 */
      if (now - st.mtimeMs < 120000) {
        result.skippedRecent += 1;
        continue;
      }
      try {
        fs.unlinkSync(abs);
        result.deleted += 1;
      } catch (_eDel) {
        result.errors += 1;
      }
    }
  } catch (_e) {
    result.errors += 1;
  }
  return result;
}

function writeTbProductDetailDraftFile(storePayload, slotRaw) {
  const paths = resolveTbProductDetailDraftPaths(slotRaw);
  fs.mkdirSync(TB_PRODUCT_DETAIL_DRAFT_DIR, { recursive: true });
  fs.mkdirSync(TB_PRODUCT_DETAIL_DRAFT_HISTORY_DIR, { recursive: true });
  if (fs.existsSync(paths.draftPath)) {
    try {
      fs.copyFileSync(paths.draftPath, paths.prevPath);
    } catch (_) {
      /* ignore prev copy failure */
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      fs.copyFileSync(
        paths.draftPath,
        path.join(TB_PRODUCT_DETAIL_DRAFT_HISTORY_DIR, `${paths.histPrefix}${stamp}.json`)
      );
      const backups = fs
        .readdirSync(TB_PRODUCT_DETAIL_DRAFT_HISTORY_DIR)
        .filter((f) => f.startsWith(paths.histPrefix) && f.endsWith('.json'))
        .sort();
      while (backups.length > 40) {
        const old = backups.shift();
        try {
          fs.unlinkSync(path.join(TB_PRODUCT_DETAIL_DRAFT_HISTORY_DIR, old));
        } catch (_) {}
      }
    } catch (_) {
      /* history optional */
    }
  }
  const envelope = {
    ok: true,
    kind: 'tb-product-detail-draft',
    slot: paths.slot,
    schema: storePayload && storePayload.schema != null ? storePayload.schema : undefined,
    savedAt: new Date().toISOString(),
    updatedAt:
      (storePayload &&
        storePayload.store &&
        storePayload.store._meta &&
        storePayload.store._meta.updatedAt) ||
      (storePayload && storePayload.updatedAt) ||
      new Date().toISOString(),
    store: storePayload && storePayload.store ? storePayload.store : storePayload,
  };
  fs.writeFileSync(paths.draftPath, JSON.stringify(envelope), 'utf8');
  envelope.draftFile = path.basename(paths.draftPath);
  envelope.prevFile = path.basename(paths.prevPath);
  envelope.historyDir = 'history';
  /* 主稿保存后自动回收未引用 assets；qa 冒烟槽不扫主 assets，避免误伤 */
  if (paths.slot === 'main') {
    try {
      envelope.assetGc = gcUnreferencedTbAssets(envelope.store);
    } catch (_eGc) {
      envelope.assetGc = { ok: false, error: String((_eGc && _eGc.message) || _eGc) };
    }
  }
  return { envelope, paths };
}

function sanitizeTbAssetBaseName(raw) {
  const base = path.basename(String(raw || 'image.jpg')).replace(/[^\w.\u4e00-\u9fff()-]+/g, '_');
  return (base || 'image.jpg').slice(0, 120);
}

function extFromTbAssetName(name, contentType) {
  const m = String(name || '').toLowerCase().match(/\.(png|jpe?g|webp|gif|bmp)$/);
  if (m) return m[0].replace('jpeg', 'jpg');
  const ct = String(contentType || '').toLowerCase();
  if (ct.indexOf('png') >= 0) return '.png';
  if (ct.indexOf('webp') >= 0) return '.webp';
  if (ct.indexOf('gif') >= 0) return '.gif';
  return '.jpg';
}

/** 淘宝确认页贴图：存磁盘 assets，返回站内相对 URL（仅本机） */
async function handleTbProductDetailAssetApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    let rawName = '';
    try {
      rawName = decodeURIComponent(String(req.headers['x-filename'] || '').trim());
    } catch (_e) {
      rawName = String(req.headers['x-filename'] || '').trim();
    }
    const safeBase = sanitizeTbAssetBaseName(rawName || 'image.jpg');
    const ext = extFromTbAssetName(safeBase, req.headers['content-type']);
    const stem = safeBase.replace(/\.[^.]+$/, '') || 'image';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rand = Math.random().toString(36).slice(2, 8);
    const fileName = `${stamp}_${rand}_${stem}${ext}`.replace(/\s+/g, '_');
    const buf = await readRawBody(req);
    if (!buf || !buf.length) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'empty body' }));
      return;
    }
    if (buf.length > TB_PRODUCT_DETAIL_ASSET_MAX_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: false,
          error: 'file too large',
          maxBytes: TB_PRODUCT_DETAIL_ASSET_MAX_BYTES,
        })
      );
      return;
    }
    fs.mkdirSync(TB_PRODUCT_DETAIL_ASSET_DIR, { recursive: true });
    const abs = path.join(TB_PRODUCT_DETAIL_ASSET_DIR, fileName);
    fs.writeFileSync(abs, buf);
    const url =
      TB_PRODUCT_DETAIL_ASSET_URL_PREFIX +
      '/' +
      encodeURIComponent(fileName).replace(/%2F/gi, '/');
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        url,
        fileName,
        size: buf.length,
        path: abs,
      })
    );
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

/** 淘宝主图详情确认页：浏览器 + 磁盘双写（?slot=qa 仅冒烟，禁止碰主稿） */
async function handleTbProductDetailDraftApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (!isLoopbackRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'localhost only' }));
    return;
  }
  const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
  const slotFromQuery = urlObj.searchParams.get('slot') || '';
  if (req.method === 'GET') {
    try {
      const paths = resolveTbProductDetailDraftPaths(slotFromQuery);
      if (!fs.existsSync(paths.draftPath)) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ ok: true, exists: false, store: null, slot: paths.slot }));
        return;
      }
      const raw = fs.readFileSync(paths.draftPath, 'utf8');
      const parsed = JSON.parse(raw);
      const store = parsed && parsed.store ? parsed.store : parsed;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          ok: true,
          exists: true,
          slot: paths.slot,
          path: paths.draftPath,
          updatedAt: (parsed && parsed.updatedAt) || (store && store._meta && store._meta.updatedAt) || null,
          savedAt: (parsed && parsed.savedAt) || null,
          store,
        })
      );
      return;
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
      return;
    }
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    const store = body && body.store && typeof body.store === 'object' ? body.store : null;
    if (!store) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing store' }));
      return;
    }
    const slot = body.slot || slotFromQuery || '';
    /* 服务端硬闸：瘦稿禁止盖厚稿（与确认页 pushStoreToDisk 同口径） */
    try {
      const pathsCheck = resolveTbProductDetailDraftPaths(slot);
      if (fs.existsSync(pathsCheck.draftPath)) {
        const prevRaw = fs.readFileSync(pathsCheck.draftPath, 'utf8');
        const prevParsed = JSON.parse(prevRaw);
        const prevStore = prevParsed && prevParsed.store ? prevParsed.store : prevParsed;
        const diskSrc = countTbDraftStoreSrc(prevStore);
        const incomingSrc = countTbDraftStoreSrc(store);
        if (diskSrc >= 10 && incomingSrc < Math.max(2, Math.floor(diskSrc * 0.5))) {
          res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              ok: false,
              error: 'refuse-thin-overwrite',
              incomingSrc,
              diskSrc,
            })
          );
          return;
        }
      }
    } catch (_eGuard) {
      /* 读旧稿失败则放行写入 */
    }
    const { envelope, paths } = writeTbProductDetailDraftFile(
      {
        schema: body.schema,
        updatedAt: body.updatedAt,
        store,
      },
      slot
    );
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        slot: paths.slot,
        path: paths.draftPath,
        prevPath: paths.prevPath,
        savedAt: envelope.savedAt,
        updatedAt: envelope.updatedAt,
        assetGc: envelope.assetGc || null,
      })
    );
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

/** 淘宝深色画室确认页：槽位剪裁/渐变/自换图 → 落盘，关掉 Cursor 仍可恢复 */
async function handleTaobaoAtelierSlotsApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === 'GET') {
    try {
      if (!fs.existsSync(TAOBAO_ATELIER_SLOTS_PATH)) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, exists: false, slots: null }));
        return;
      }
      const raw = fs.readFileSync(TAOBAO_ATELIER_SLOTS_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, exists: true, ...parsed }));
      return;
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
      return;
    }
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    if (body.action === 'clear') {
      if (fs.existsSync(TAOBAO_ATELIER_SLOTS_PATH)) fs.unlinkSync(TAOBAO_ATELIER_SLOTS_PATH);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, cleared: true }));
      return;
    }
    const slots = body.slots;
    if (!slots || typeof slots !== 'object') {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing slots' }));
      return;
    }
    fs.mkdirSync(path.dirname(TAOBAO_ATELIER_SLOTS_PATH), { recursive: true });
    fs.mkdirSync(TAOBAO_ATELIER_USER_SLOTS_DIR, { recursive: true });

    const images = body.images && typeof body.images === 'object' ? body.images : {};
    const publicBase =
      '/%E8%87%AA%E7%94%A8%E5%B7%A5%E5%85%B7%E6%96%87%E4%BB%B6_%E4%B8%8D%E9%83%A8%E7%BD%B2/%E6%B7%98%E5%AE%9D%E5%BA%97%E9%93%BA%E8%A3%85%E4%BF%AE%E7%B4%A0%E6%9D%90_2026-11/atelier-src/user-slots/';
    const savedImages = {};
    for (const [id, meta] of Object.entries(images)) {
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) continue;
      const extRaw = String(meta.ext || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
      const ext = extRaw === 'jpeg' ? 'jpg' : extRaw || 'png';
      const b64 = String(meta.base64 || '');
      if (!b64) continue;
      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 32 || buf.length > 25 * 1024 * 1024) continue;
      const fileName = `${id}.${ext}`;
      fs.writeFileSync(path.join(TAOBAO_ATELIER_USER_SLOTS_DIR, fileName), buf);
      const url = `${publicBase}${fileName}?t=${Date.now()}`;
      if (slots[id] && typeof slots[id] === 'object') slots[id].src = url;
      savedImages[id] = url;
    }

    const copyBag = body.copyBag && typeof body.copyBag === 'object' ? body.copyBag : undefined;
    const payload = {
      ok: true,
      savedAt: new Date().toISOString(),
      slots,
    };
    /* 首页确认页：共用文案 + 手机/电脑分端排版（可缺省，兼容旧槽位稿） */
    if (copyBag) payload.copyBag = copyBag;
    fs.writeFileSync(TAOBAO_ATELIER_SLOTS_PATH, JSON.stringify(payload, null, 2), 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, path: TAOBAO_ATELIER_SLOTS_PATH, savedImages, savedAt: payload.savedAt }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

async function handleFsListApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    const root = path.normalize(String(body.root || body.path || '').trim());
    if (!root || !path.isAbsolute(root) || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'invalid root directory' }));
      return;
    }
    const files = listGlbFilesUnder(root);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, root, files, name: path.basename(root) }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

async function handleFsReadApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    const root = path.normalize(String(body.root || '').trim());
    const rel = String(body.rel || body.file || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!root || !rel || !path.isAbsolute(root)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing root/rel' }));
      return;
    }
    const target = assertPathInsideRoot(root, path.resolve(root, rel));
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'file not found' }));
      return;
    }
    const buf = fs.readFileSync(target);
    res.writeHead(200, {
      'Content-Type': 'model/gltf-binary',
      'Content-Length': buf.length,
      'Cache-Control': 'no-store',
      'X-Glb-Name': encodeURIComponent(path.basename(target)),
      'X-Glb-Mtime': String(fs.statSync(target).mtimeMs),
    });
    res.end(buf);
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function handleFsWriteApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const root = decodeURIComponent(String(req.headers['x-glb-root'] || '')).trim();
    const rel = decodeURIComponent(String(req.headers['x-glb-rel'] || '')).trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!root || !rel || !path.isAbsolute(root)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing X-Glb-Root / X-Glb-Rel' }));
      return;
    }
    const target = assertPathInsideRoot(root, path.resolve(root, rel));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const buf = await readRawBody(req);
    fs.writeFileSync(target, buf);
    const st = fs.statSync(target);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, path: target, size: st.size, mtimeMs: st.mtimeMs }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

async function handleFsDeleteApi(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
    return;
  }
  try {
    const body = await readBody(req);
    const root = path.normalize(String(body.root || '').trim());
    const rel = String(body.rel || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!root || !rel || !path.isAbsolute(root)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'missing root/rel' }));
      return;
    }
    const target = assertPathInsideRoot(root, path.resolve(root, rel));
    if (!fs.existsSync(target)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'not found' }));
      return;
    }
    fs.unlinkSync(target);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: e.message || String(e) }));
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/__api/align-overlay-history') {
      await handleHistoryApi(req, res);
      return;
    }
    if (urlPath === '/__api/gnm-param-labels') {
      await handleParamLabelsApi(req, res);
      return;
    }
    if (urlPath === '/__api/gnm-custom-identities') {
      await handleCustomIdentitiesApi(req, res);
      return;
    }
    if (urlPath === '/__api/gnm-param-favorites') {
      await handleParamFavoritesApi(req, res);
      return;
    }
    if (urlPath === '/__api/gnm-identity-taxonomy') {
      await handleIdentityTaxonomyApi(req, res);
      return;
    }
    if (urlPath === '/__api/glb-dir-history') {
      await handleGlbDirHistoryApi(req, res);
      return;
    }
    if (urlPath === '/__api/reveal-in-explorer') {
      await handleRevealInExplorerApi(req, res);
      return;
    }
    if (urlPath === '/__api/pick-folder') {
      await handlePickFolderApi(req, res);
      return;
    }
    if (urlPath === '/__api/taobao-atelier-slots') {
      await handleTaobaoAtelierSlotsApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-product-detail-draft') {
      await handleTbProductDetailDraftApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-product-detail-asset') {
      await handleTbProductDetailAssetApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-bake-zone') {
      await handleTbBakeZoneApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-home-wysiwyg-bake') {
      await handleTbHomeWysiwygBakeApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-detail-wysiwyg-bake-progress') {
      await handleTbDetailWysiwygBakeProgressApi(req, res);
      return;
    }
    if (urlPath === '/__api/tb-detail-wysiwyg-bake') {
      await handleTbDetailWysiwygBakeApi(req, res);
      return;
    }
    if (urlPath === '/__api/fs/list') {
      await handleFsListApi(req, res);
      return;
    }
    if (urlPath === '/__api/fs/read') {
      await handleFsReadApi(req, res);
      return;
    }
    if (urlPath === '/__api/fs/write') {
      await handleFsWriteApi(req, res);
      return;
    }
    if (urlPath === '/__api/fs/delete') {
      await handleFsDeleteApi(req, res);
      return;
    }

    // 本地预演 C3：与 functions/api/course/play-url.js 同形状（无 R2）
    if (urlPath === '/api/course/play-url' || urlPath === '/api/course/play-url/') {
      cors(res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'method' }));
        return;
      }
      const q = new URL(req.url || '/', 'http://127.0.0.1');
      const lessonId = (q.searchParams.get('lessonId') || q.searchParams.get('lesson') || '').trim();
      if (!lessonId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '缺少 lessonId', code: 'missing_lesson' }));
        return;
      }
      const ttlSec = 600;
      const demoPath =
        String(lessonId).toLowerCase() === 'demo-vert'
          ? '/自用工具文件_不部署/视频压片/samples/demo-vert-preview.mp4'
          : '/自用工具文件_不部署/视频压片/samples/demo-land-1080.mp4';
      const body = JSON.stringify({
        ok: true,
        lessonId,
        url: demoPath,
        expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString(),
        ttlSec,
        source: 'demo',
        accessLevel: 'local',
        note: '本地 static-server 预演；非 Cloudflare Functions',
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }

    const filePath = resolvePath(req.url);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      cors(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    sendStaticFile(req, res, filePath);
  } catch (error) {
    cors(res);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Server error: ${error.message}`);
  }
});

server.listen(port, () => {
  console.log(`Browser automation static server running at http://localhost:${port}`);
  console.log(`Serving repo root: ${repoRoot}`);
  console.log(`Align history API: POST/GET http://localhost:${port}/__api/align-overlay-history`);
  console.log(`Param labels API: POST/GET http://localhost:${port}/__api/gnm-param-labels`);
  console.log(`Custom identities API: POST/GET http://localhost:${port}/__api/gnm-custom-identities`);
  console.log(`Param favorites API: POST/GET http://localhost:${port}/__api/gnm-param-favorites`);
  console.log(`Identity taxonomy API: POST/GET http://localhost:${port}/__api/gnm-identity-taxonomy`);
  console.log(`GLB dir history API: POST/GET http://localhost:${port}/__api/glb-dir-history`);
  console.log(`Reveal in Explorer API: POST http://localhost:${port}/__api/reveal-in-explorer`);
  console.log(`Pick folder API: POST http://localhost:${port}/__api/pick-folder`);
  console.log(`Taobao atelier slots: GET/POST http://localhost:${port}/__api/taobao-atelier-slots`);
  console.log(`TB product detail draft: GET/POST http://localhost:${port}/__api/tb-product-detail-draft`);
  console.log(`TB product detail asset: POST http://localhost:${port}/__api/tb-product-detail-asset`);
  console.log(`TB bake zone: GET/POST/DELETE http://localhost:${port}/__api/tb-bake-zone`);
  console.log(`TB home wysiwyg bake: POST http://localhost:${port}/__api/tb-home-wysiwyg-bake`);
  console.log(`TB detail wysiwyg bake: POST http://localhost:${port}/__api/tb-detail-wysiwyg-bake`);
  console.log(`TB detail bake progress: GET http://localhost:${port}/__api/tb-detail-wysiwyg-bake-progress?jobId=`);
  console.log(`FS list/read/write/delete: /__api/fs/*`);
});
