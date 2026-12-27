/**
 * 店铺首页确认页 · 切图双胞胎（左设计 / 右烤图）+ 自动落盘
 * 编号：home-m-z### / home-p-z###；生成后 POST /__api/tb-bake-zone，刷新可恢复。
 */
(function (global) {
  'use strict';

  var PREFIX = { phone: 'home-m', pc: 'home-p' };
  /* 首页切图：高质量 JPG（真截 PNG→mozjpeg 4:4:4；体积超限先轻压质 95→88，仍超再标拆区） */
  var BAKE_MIME = 'image/jpeg';
  var BAKE_EXT = '.jpg';
  var BAKE_BG = '#050505';
  /* 手机店铺装修图文/热区：高约 ≤2400、体积 ≤2MB（经验库口径） */
  var HOME_MAX_BAND_H = 2400;
  var HOME_MAX_BYTES = 2 * 1024 * 1024;
  var BAKE_ZONE_API = '/__api/tb-bake-zone';
  /* 真截左侧壳（Playwright）再裁楼层；勿再走 html2canvas 主路径 */
  var WYSIWYG_BAKE_API = '/__api/tb-home-wysiwyg-bake';
  var cache = Object.create(null);
  var zoneFp = Object.create(null);
  var zoneGuard = Object.create(null);
  var busy = false;
  var syncTimer = 0;

  function side() {
    try {
      if (global.TbHomeCopy && typeof global.TbHomeCopy.getMode === 'function') {
        return global.TbHomeCopy.getMode() === 'phone' ? 'phone' : 'pc';
      }
    } catch (_e) { /* ignore */ }
    var wrap = document.querySelector('.wrap');
    if (wrap && wrap.classList.contains('is-home-phone')) return 'phone';
    return 'pc';
  }

  function bakePid() {
    return PREFIX[side()] || 'home-m';
  }

  function rootEl(s) {
    return document.getElementById(s === 'phone' ? 'phone' : 'desk');
  }

  function ensureBakeBag(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state._bake || typeof state._bake !== 'object') {
      state._bake = {
        version: 1,
        phone: { nextSeq: 1, byKey: {}, diskMeta: {} },
        pc: { nextSeq: 1, byKey: {}, diskMeta: {} }
      };
    }
    ['phone', 'pc'].forEach(function (k) {
      var b = state._bake[k];
      if (!b || typeof b !== 'object') {
        state._bake[k] = { nextSeq: 1, byKey: {}, diskMeta: {} };
        return;
      }
      if (!b.byKey || typeof b.byKey !== 'object') b.byKey = {};
      if (!b.diskMeta || typeof b.diskMeta !== 'object') b.diskMeta = {};
      if (!(b.nextSeq >= 1)) b.nextSeq = 1;
    });
    return state._bake;
  }

  function getState() {
    return global.__tbShopHomeState || null;
  }

  function persistBakeMeta() {
    if (typeof global.__tbShopHomePersistBake === 'function') {
      try {
        global.__tbShopHomePersistBake();
      } catch (_e) { /* ignore */ }
    }
  }

  function stableId(s, key) {
    var st = getState();
    var bag = ensureBakeBag(st);
    if (!bag) return PREFIX[s] + '-z000';
    var reg = bag[s];
    var k = String(key || '');
    if (reg.byKey[k]) return reg.byKey[k];
    var n = reg.nextSeq++;
    var id = PREFIX[s] + '-z' + String(n).padStart(3, '0');
    reg.byKey[k] = id;
    persistBakeMeta();
    return id;
  }

  function markZones() {
    var s = side();
    var root = rootEl(s);
    if (!root) return [];
    var list = [];
    var hero = root.querySelector('header.hero, header.desk-hero');
    if (hero) {
      if (!hero.getAttribute('data-home-bake-key')) hero.setAttribute('data-home-bake-key', 'hero');
      list.push({ key: hero.getAttribute('data-home-bake-key') || 'hero', label: '头图', el: hero });
    }
    root.querySelectorAll('section.zone').forEach(function (sec) {
      var key = sec.getAttribute('data-home-bake-key') || 'zone';
      var label =
        (sec.querySelector('.zone-h') &&
          String(sec.querySelector('.zone-h').innerText || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 20)) ||
        key;
      list.push({ key: key, label: label, el: sec });
    });
    var foot = root.querySelector('.foot');
    /* 页脚文案已撤；hidden / 空脚不再进切区（废号不复用，旧 z009 可留盘） */
    if (foot && !foot.hidden && foot.getAttribute('aria-hidden') !== 'true') {
      if (!foot.getAttribute('data-home-bake-key')) foot.setAttribute('data-home-bake-key', 'foot');
      list.push({ key: 'foot', label: '页脚', el: foot });
    }
    return list.map(function (z) {
      var id = stableId(s, z.key);
      z.el.setAttribute('data-home-bake-id', id);
      return { id: id, key: z.key, label: z.label, el: z.el, side: s };
    });
  }

  /** 图指纹只留文件名，避免 currentSrc/相对路径/query/截断长度不一致 */
  function imgFpToken(raw) {
    var s = String(raw || '')
      .replace(/@\d+$/, '')
      .replace(/[?#].*$/, '')
      .replace(/\\/g, '/');
    try {
      s = decodeURIComponent(s);
    } catch (_eDec) { /* ignore */ }
    var base = s.split('/').pop() || s;
    return base.slice(-80);
  }

  /**
   * 楼层指纹（稳定版）：文案 + 图文件名。
   * 故意不含：楼层高度、naturalWidth、「编辑」钮——真截等待中重绘/回流后易误报「全员内容变了」。
   * 能检出：改字、换图。可能漏检：只改字色/字重、只改取景裁切。
   */
  function scrubFpText(raw) {
    return String(raw || '')
      .replace(/\s*编辑\s*/g, ' ')
      .replace(/[^\n·\s]{1,12}\s*·\s*(内容变了|尚未烤图|无烤图指纹[^ \n]*|需重烤)\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
  }

  function fpOf(z) {
    if (!z || !z.el || !z.el.isConnected) return '';
    var el = z.el;
    /* 不用 clone.innerText：部分环境下会丢掉标题换行，导致「工具 肖像」vs「工具肖像」假漂移 */
    var imgs = [].slice
      .call(el.querySelectorAll('img'))
      .filter(function (im) {
        return !(im.closest && im.closest('.edit-hit, .home-bake-drift-flag'));
      })
      .map(function (im) {
        return imgFpToken(im.getAttribute('src') || im.currentSrc || im.src || '');
      })
      .filter(Boolean)
      .join('|');
    var text = scrubFpText(el.innerText || '');
    return [z.id, z.key, imgs, text].join('::');
  }

  /** 烤图返回后必须用当前 DOM 重认楼层；bakeAll 开烤前的 el 可能已脱离文档 */
  function liveZoneById(zoneId) {
    var fresh = markZones();
    for (var i = 0; i < fresh.length; i++) {
      if (fresh[i].id === zoneId) return fresh[i];
    }
    var el = document.querySelector('[data-home-bake-id="' + zoneId + '"]');
    if (!el) return null;
    return {
      id: zoneId,
      key: el.getAttribute('data-home-bake-key') || '',
      label: '',
      el: el,
      side: side()
    };
  }

  var FP_LS_KEY = 'tb-home-bake-fp-v1';

  function readFpStore() {
    try {
      var raw = localStorage.getItem(FP_LS_KEY);
      var o = raw ? JSON.parse(raw) : null;
      return o && typeof o === 'object' ? o : { phone: {}, pc: {} };
    } catch (_e) {
      return { phone: {}, pc: {} };
    }
  }

  function writeFpStoreEntry(s, zoneId, fp) {
    if (!zoneId || !fp) return;
    var store = readFpStore();
    if (!store[s] || typeof store[s] !== 'object') store[s] = {};
    store[s][zoneId] = String(fp);
    try {
      localStorage.setItem(FP_LS_KEY, JSON.stringify(store));
    } catch (_e) { /* ignore */ }
  }

  /** 仅认「烤图当时」记下的指纹；禁止用当前设计 live 冒充 */
  function diskFpOf(zoneId) {
    var st = getState();
    var bag = ensureBakeBag(st);
    var s = side();
    var meta = bag && bag[s] && bag[s].diskMeta ? bag[s].diskMeta[zoneId] : null;
    if (meta && meta.fp) return String(meta.fp);
    var store = readFpStore();
    if (store[s] && store[s][zoneId]) return String(store[s][zoneId]);
    return '';
  }

  function rememberBakeFp(zoneId, fp) {
    if (!zoneId || !fp) return;
    zoneFp[zoneId] = String(fp);
    writeFpStoreEntry(side(), zoneId, fp);
  }

  /** 旧指纹含高度 / @naturalWidth / 「编辑」；比对前收成同一口径 */
  function canonicalizeFp(fp) {
    var p = String(fp || '').split('::');
    if (p.length < 4) return String(fp || '');
    var id = p[0];
    var key = p[1];
    var imgs;
    var text;
    if (p.length >= 5 && /^\d+$/.test(p[2])) {
      imgs = p[3];
      text = p.slice(4).join('::');
    } else {
      imgs = p[2];
      text = p.slice(3).join('::');
    }
    imgs = String(imgs || '')
      .split('|')
      .map(imgFpToken)
      .filter(Boolean)
      .join('|');
    text = scrubFpText(text);
    return [id, key, imgs, text].join('::');
  }

  function clearDriftMarks() {
    document.querySelectorAll('[data-home-bake-id].is-home-bake-drift').forEach(function (el) {
      el.classList.remove('is-home-bake-drift');
      el.removeAttribute('data-home-bake-drift-why');
      var flag = el.querySelector(':scope > .home-bake-drift-flag');
      if (flag) flag.remove();
    });
    document.querySelectorAll('.home-bake-slot.is-drift').forEach(function (slot) {
      slot.classList.remove('is-drift');
      var tag = slot.querySelector('.hb-drift-tag');
      if (tag) tag.textContent = '需重烤';
    });
  }

  /** 相对上次烤图：未烤 / 无指纹基线 / 指纹变 → 漂移 */
  function driftInfo(z) {
    if (!z || !z.id) return { drift: true, why: '未知区' };
    var live = canonicalizeFp(fpOf(z));
    var saved = canonicalizeFp(diskFpOf(z.id));
    var hasBake = !!cache[z.id];
    if (!hasBake) {
      return {
        drift: true,
        why: saved && live && live !== saved ? '内容变了·无有效烤图' : '尚未烤图'
      };
    }
    if (!saved) {
      return { drift: true, why: '无烤图指纹·请重烤建立对照' };
    }
    if (live && live !== saved) {
      return { drift: true, why: '内容变了' };
    }
    return { drift: false, why: '' };
  }

  function applyDriftMark(z, info) {
    if (!z || !info || !info.drift) return;
    if (z.el) {
      var el = z.el;
      var cs = window.getComputedStyle(el);
      if (cs.position === 'static') el.style.position = 'relative';
      el.classList.add('is-home-bake-drift');
      el.setAttribute('data-home-bake-drift-why', info.why || '需重烤');
      var flag = el.querySelector(':scope > .home-bake-drift-flag');
      if (!flag) {
        flag = document.createElement('span');
        flag.className = 'home-bake-drift-flag';
        el.insertBefore(flag, el.firstChild);
      }
      flag.textContent = (z.label || z.id) + ' · ' + (info.why || '需重烤');
    }
    var slot = document.querySelector('[data-home-bake-slot="' + z.id + '"]');
    if (slot) {
      slot.classList.add('is-drift');
      var tag = slot.querySelector('.hb-drift-tag');
      if (tag) tag.textContent = info.why || '需重烤';
    }
  }

  function setStatus(msg, isErr) {
    var el = document.getElementById('homeBakeStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('is-err', !!isErr);
  }

  function sleep(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function dataUrlToBlob(dataUrl) {
    var m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
    if (!m) return null;
    var bin = atob(m[2]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: m[1] || 'image/jpeg' });
  }

  async function persistZone(zoneId, dataUrl, extra) {
    var blob = dataUrlToBlob(dataUrl);
    if (!blob) throw new Error('bad-data-url');
    var pid = bakePid();
    var res = await fetch(BAKE_ZONE_API, {
      method: 'POST',
      headers: {
        'Content-Type': BAKE_MIME,
        'X-Bake-Pid': encodeURIComponent(pid),
        'X-Bake-Zone-Id': encodeURIComponent(zoneId),
        'X-Bake-Ext': 'jpg'
      },
      body: blob
    });
    var data = null;
    try {
      data = await res.json();
    } catch (_e) {
      data = null;
    }
    if (!res.ok || !data || !data.ok || !data.url) {
      throw new Error((data && data.error) || 'persist-fail');
    }
    var st = getState();
    var bag = ensureBakeBag(st);
    var s = side();
    if (bag && bag[s]) {
      var fpSave = (extra && extra.fp) || zoneFp[zoneId] || '';
      bag[s].diskMeta[zoneId] = {
        fp: fpSave,
        key: extra && extra.key,
        label: extra && extra.label,
        file: zoneId + BAKE_EXT,
        url: data.url,
        exportedAt: new Date().toISOString()
      };
      if (fpSave) rememberBakeFp(zoneId, fpSave);
      persistBakeMeta();
    }
    return data;
  }

  async function hydrateFromDisk() {
    var pid = bakePid();
    var s = side();
    var st = getState();
    var bag = ensureBakeBag(st);
    var meta = bag && bag[s] ? bag[s].diskMeta : {};
    var res = await fetch(BAKE_ZONE_API + '?pid=' + encodeURIComponent(pid), { cache: 'no-store' });
    var data = await res.json();
    if (!res.ok || !data || !data.ok) return { loaded: 0 };
    var zones = markZones();
    var byId = Object.create(null);
    zones.forEach(function (z) {
      byId[z.id] = z;
    });
    var loaded = 0;
    (data.zones || []).forEach(function (row) {
      if (!row || !row.id || !row.url) return;
      var z = byId[row.id];
      var liveFp = z ? fpOf(z) : '';
      var diskFp = meta[row.id] && meta[row.id].fp ? String(meta[row.id].fp) : '';
      if (liveFp && diskFp && liveFp !== diskFp) return;
      var dm = meta[row.id] || {};
      zoneGuard[row.id] = {
        bytes: row.bytes || dm.bytes,
        quality: dm.quality,
        width: dm.width,
        height: dm.height,
        overBytes:
          dm.overBytes === true ||
          (Number(row.bytes || dm.bytes) > HOME_MAX_BYTES),
        overHeight: dm.overHeight === true,
        needSplit: dm.needSplit === true
      };
      if (zoneGuard[row.id].overBytes || zoneGuard[row.id].overHeight) {
        zoneGuard[row.id].needSplit = true;
      }
      cache[row.id] = row.url + (row.url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Math.round(row.mtimeMs || Date.now());
      /* 只恢复烤图当时指纹；切勿把 liveFp 写入 zoneFp，否则「检查对齐」永远假齐 */
      if (diskFp) zoneFp[row.id] = diskFp;
      loaded += 1;
    });
    return { loaded: loaded, total: (data.zones || []).length };
  }

  function bakeDpr() {
    return side() === 'pc' ? 1440 / 750 : 1440 / 340;
  }

  function formatMb(bytes) {
    var b = Math.max(0, Number(bytes) || 0);
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + 'MB';
    if (b >= 1024) return Math.round(b / 1024) + 'KB';
    return b ? b + 'B' : '';
  }

  function exportPxGuess(z, naturalW, naturalH) {
    var dw = z && z.el ? Math.max(0, Math.round(z.el.offsetWidth || 0)) : 0;
    var dh = z && z.el ? Math.max(0, Math.round(z.el.offsetHeight || 0)) : 0;
    var dpr = bakeDpr();
    var ew = naturalW > 0 ? Math.round(naturalW) : Math.round(dw * dpr);
    var eh = naturalH > 0 ? Math.round(naturalH) : Math.round(dh * dpr);
    return { ew: ew, eh: eh, dw: dw, dh: dh };
  }

  function guardOf(zoneId, z, naturalW, naturalH) {
    var g = zoneGuard[zoneId] || {};
    var px = exportPxGuess(z, naturalW || g.width || 0, naturalH || g.height || 0);
    var overHeight =
      g.overHeight === true || (px.eh > 0 && px.eh > HOME_MAX_BAND_H);
    var overBytes = g.overBytes === true;
    var needSplit = g.needSplit === true || overHeight || overBytes;
    return {
      overHeight: overHeight,
      overBytes: overBytes,
      needSplit: needSplit,
      quality: g.quality,
      bytes: g.bytes,
      ew: px.ew,
      eh: px.eh,
      dw: px.dw,
      dh: px.dh
    };
  }

  /** 设计壳内尺寸 → 出图像素（与真截 dpr 对齐）+ 体积/高度护栏提示 */
  function sizeCaption(z, naturalW, naturalH) {
    var g = guardOf(z && z.id, z, naturalW, naturalH);
    var parts = [];
    if (g.ew > 0 && g.eh > 0) parts.push('出图 ' + g.ew + '×' + g.eh);
    else if (g.dw > 0 && g.dh > 0) parts.push('壳内 ' + g.dw + '×' + g.dh);
    if (g.bytes) parts.push(formatMb(g.bytes));
    if (g.quality) parts.push('q' + g.quality);
    if (g.overHeight) parts.push('超高>' + HOME_MAX_BAND_H + '需拆');
    if (g.overBytes) parts.push('超2MB需拆');
    return parts.join(' · ');
  }

  function slotHtml(z) {
    var cached = !!cache[z.id];
    var g = guardOf(z.id, z, 0, 0);
    var warn = g.needSplit ? ' is-guard-warn' : '';
    var img = cached
      ? '<img src="' +
        String(cache[z.id]).replace(/"/g, '&quot;') +
        '" alt="' +
        String(z.id).replace(/"/g, '') +
        '" />'
      : '';
    var cap = sizeCaption(z, 0, 0);
    var sizeHtml = cap
      ? '<span class="hb-size" data-home-bake-size="' + z.id + '">' + cap + '</span>'
      : '<span class="hb-size" data-home-bake-size="' + z.id + '" hidden></span>';
    return (
      '<div class="home-bake-slot' +
      (cached ? ' is-ready' : '') +
      warn +
      '" data-home-bake-slot="' +
      z.id +
      '">' +
      '<span class="hb-drift-tag">需重烤</span>' +
      img +
      sizeHtml +
      '<div class="hb-placeholder">' +
      '<span class="hb-id">' +
      z.id +
      '</span>' +
      '<span class="hb-label">' +
      (z.label || '') +
      '</span>' +
      '<span class="hb-actions">' +
      '<button type="button" data-home-bake-one="' +
      z.id +
      '">' +
      (cached ? '重新生成' : '生成切图') +
      '</button>' +
      (cached ? '<button type="button" data-home-bake-dl="' + z.id + '">下载</button>' : '') +
      '</span></div></div>'
    );
  }

  function updateSlotSizeLabel(slot, z) {
    if (!slot) return;
    var el = slot.querySelector('[data-home-bake-size]');
    if (!el) return;
    var img = slot.querySelector('img');
    var nw = img && img.naturalWidth ? img.naturalWidth : 0;
    var nh = img && img.naturalHeight ? img.naturalHeight : 0;
    var g = guardOf(z && z.id, z, nw, nh);
    slot.classList.toggle('is-guard-warn', !!g.needSplit);
    var cap = sizeCaption(z, nw, nh);
    if (!cap) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.hidden = false;
    el.textContent = cap;
  }

  function buildTwinSlots(zones) {
    var col = document.getElementById('homeBakeCol');
    if (!col) return;
    col.innerHTML = zones.map(slotHtml).join('');
  }

  function paintSlot(zoneId) {
    var slot = document.querySelector('[data-home-bake-slot="' + zoneId + '"]');
    if (!slot) return;
    var zones = markZones();
    var z = zones.find(function (x) {
      return x.id === zoneId;
    }) || { id: zoneId, label: zoneId };
    var tmp = document.createElement('div');
    tmp.innerHTML = slotHtml(z);
    var next = tmp.firstElementChild;
    if (!next) return;
    next.style.top = slot.style.top;
    next.style.left = slot.style.left;
    next.style.width = slot.style.width;
    next.style.height = slot.style.height;
    next.style.right = 'auto';
    slot.replaceWith(next);
    updateSlotSizeLabel(next, z);
    var img = next.querySelector('img');
    if (img && !img._hbSizeBound) {
      img._hbSizeBound = true;
      img.addEventListener('load', function () {
        updateSlotSizeLabel(next, z);
      });
    }
  }

  function syncTwinLayout() {
    var s = side();
    var root = rootEl(s);
    var twin = document.getElementById('homeBakeTwin');
    var col = document.getElementById('homeBakeCol');
    if (!root || !twin || !col) return;
    var wrap = document.querySelector('.wrap');
    if (wrap) wrap.classList.add('has-home-bake-twin');
    /* 双胞胎宽跟左侧壳「肉眼/实际」显示宽走（getBoundingClientRect 含 scale） */
    var tw = Math.max(8, Math.round(root.getBoundingClientRect().width) || (s === 'pc' ? 750 : 340));
    twin.style.width = tw + 'px';
    twin.style.minWidth = tw + 'px';
    twin.style.maxWidth = tw + 'px';
    twin.classList.toggle('is-pc', s === 'pc');
    /* 左列有「MOBILE/DESKTOP」标签，右列补同高标签 */
    var lab = twin.querySelector('.home-bake-twin-label');
    if (lab) {
      lab.textContent = '切图对照 · ' + tw;
    }
    /*
     * 壳顶对齐（硬）：标签字数/行高差会让 #homeBakeCol 比 #desk/#phone 高或低一截，
     * 头图右侧印章就会对上切图左侧文案（PC 头图最明显）。先把左标签盒高抄到右标签，
     * 再用 marginTop 把 col 顶钉到与壳顶同 Y。
     */
    twin.style.marginTop = '';
    var leftLab = document.querySelector(
      s === 'phone' ? '.stage-col-phone > .label' : '.stage-col-desk > .label'
    );
    if (lab && leftLab) {
      var leftCs = window.getComputedStyle(leftLab);
      lab.style.boxSizing = 'border-box';
      lab.style.minHeight = leftLab.offsetHeight + 'px';
      lab.style.marginTop = leftCs.marginTop;
      lab.style.marginBottom = leftCs.marginBottom;
      lab.style.paddingTop = leftCs.paddingTop;
      lab.style.paddingBottom = leftCs.paddingBottom;
      lab.style.fontSize = leftCs.fontSize;
      lab.style.lineHeight = leftCs.lineHeight;
      lab.style.letterSpacing = leftCs.letterSpacing;
    }
    var dy = root.getBoundingClientRect().top - col.getBoundingClientRect().top;
    if (Math.abs(dy) > 0.5) {
      twin.style.marginTop = Math.round(dy) + 'px';
    }

    var zones = markZones();
    var rootRect = root.getBoundingClientRect();
    var h = Math.max(root.offsetHeight, Math.round(rootRect.height));
    col.style.minHeight = h + 'px';
    col.style.height = h + 'px';
    var laid = [];
    zones.forEach(function (z) {
      var slot = col.querySelector('[data-home-bake-slot="' + z.id + '"]');
      if (!slot || !z.el) return;
      var r = z.el.getBoundingClientRect();
      /* 相对壳：左/宽/顶用 floor、底用 ceil，避免楼层间接缝露底线 */
      var left = Math.max(0, Math.round(r.left - rootRect.left));
      var top = Math.max(0, Math.floor(r.top - rootRect.top + 1e-6));
      var bottom = Math.max(top + 8, Math.ceil(r.bottom - rootRect.top - 1e-6));
      var ww = Math.max(8, Math.round(r.width));
      laid.push({ slot: slot, left: left, top: top, bottom: bottom, ww: ww });
    });
    /*
     * 相邻槽：只处理重叠或 ≤2px 发丝缝。
     * 禁止把大空隙「拉齐」——PC 头图与「在线写生室」之间有 desk-body padding，
     * 若把上头图槽底拉到下一块顶，留白被吞、头图被纵向拉长，左右就对不齐。
     */
    for (var i = 0; i < laid.length - 1; i++) {
      var gap = laid[i + 1].top - laid[i].bottom;
      if (gap > 0 && gap <= 2) {
        laid[i].bottom = laid[i + 1].top;
      } else if (gap < 0) {
        laid[i].bottom = laid[i + 1].top;
      }
    }
    laid.forEach(function (row) {
      var hh = Math.max(8, row.bottom - row.top);
      row.slot.style.left = row.left + 'px';
      row.slot.style.top = row.top + 'px';
      row.slot.style.width = row.ww + 'px';
      row.slot.style.height = hh + 'px';
      row.slot.style.right = 'auto';
      var zMatch = zones.find(function (zz) {
        return row.slot.getAttribute('data-home-bake-slot') === zz.id;
      });
      updateSlotSizeLabel(row.slot, zMatch);
      var img = row.slot.querySelector('img');
      if (img && !img._hbSizeBound) {
        img._hbSizeBound = true;
        img.addEventListener('load', function () {
          updateSlotSizeLabel(row.slot, zMatch);
        });
      }
    });
  }

  function scheduleSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      try {
        syncTwinLayout();
      } catch (_e) { /* ignore */ }
    }, 120);
  }

  /** object-position 百分比 → 图相对盒子的偏移（与 CSS 同口径） */
  function parseObjectPositionOff(cs, scaledW, scaledH, dw, dh) {
    var raw = String((cs && cs.objectPosition) || '50% 50%')
      .trim()
      .split(/\s+/);
    function one(tok, box, size) {
      if (!tok) return (box - size) * 0.5;
      if (String(tok).endsWith('%')) {
        var p = parseFloat(tok) / 100;
        if (!isFinite(p)) p = 0.5;
        return (box - size) * p;
      }
      var n = parseFloat(tok);
      return isFinite(n) ? n : (box - size) * 0.5;
    }
    return {
      offX: one(raw[0], dw, scaledW),
      offY: one(raw[1] || raw[0], dh, scaledH)
    };
  }

  function parseTransformScale(cs) {
    var t = String((cs && cs.transform) || 'none');
    if (!t || t === 'none') return 1;
    var m = t.match(/matrix\(([^)]+)\)/);
    if (m) {
      var parts = m[1].split(',').map(function (x) {
        return parseFloat(x.trim());
      });
      var sx = Math.hypot(parts[0] || 0, parts[1] || 0);
      return sx > 0.001 ? sx : 1;
    }
    var s = t.match(/scale\(\s*([-\d.]+)/);
    return s ? parseFloat(s[1]) || 1 : 1;
  }

  /**
   * html2canvas 不会正确画 object-fit:cover / 取景 scale → 先栅格成铺满位图。
   * 必须按 exportScale 出高清位图：若只出 1× CSS 像素，再被 html2canvas 放大 → 图糊。
   * 布局盒用 offsetWidth/Height（勿用 getBoundingClientRect，会被 scale 放大）。
   */
  function rasterizeFitImg(liveImg, pixelScale) {
    if (!liveImg || !liveImg.naturalWidth || !liveImg.naturalHeight) return null;
    var cs = getComputedStyle(liveImg);
    var fit = cs.objectFit || 'fill';
    if (fit !== 'cover' && fit !== 'contain') return null;
    /* 以 .slot 盒为准（与左侧 overflow 裁切一致）；勿用被 transform 影响的视觉盒 */
    var box = liveImg.closest('.slot') || liveImg.parentElement || liveImg;
    var dw = Math.max(
      1,
      Math.round((box && (box.clientWidth || box.offsetWidth)) || liveImg.offsetWidth || 0)
    );
    var dh = Math.max(
      1,
      Math.round((box && (box.clientHeight || box.offsetHeight)) || liveImg.offsetHeight || 0)
    );
    if (dw < 2 || dh < 2) return null;
    var ps = Math.max(1, Number(pixelScale) || 1);
    var outW = Math.max(1, Math.round(dw * ps));
    var outH = Math.max(1, Math.round(dh * ps));
    var natW = liveImg.naturalWidth;
    var natH = liveImg.naturalHeight;
    var coverScale =
      fit === 'contain' ? Math.min(dw / natW, dh / natH) : Math.max(dw / natW, dh / natH);
    var scaledW = natW * coverScale;
    var scaledH = natH * coverScale;
    var offs = parseObjectPositionOff(cs, scaledW, scaledH, dw, dh);
    var sx = Math.max(0, -offs.offX / coverScale);
    var sy = Math.max(0, -offs.offY / coverScale);
    var sw = Math.min(natW - sx, Math.max(1, dw / coverScale));
    var sh = Math.min(natH - sy, Math.max(1, dh / coverScale));
    var base = document.createElement('canvas');
    base.width = outW;
    base.height = outH;
    var bctx = base.getContext('2d');
    bctx.imageSmoothingEnabled = true;
    try {
      bctx.imageSmoothingQuality = 'high';
    } catch (_eQ) { /* ignore */ }
    bctx.fillStyle = '#050505';
    bctx.fillRect(0, 0, outW, outH);
    try {
      bctx.drawImage(liveImg, sx, sy, sw, sh, 0, 0, outW, outH);
    } catch (_e) {
      return null;
    }
    var zoom = parseTransformScale(cs);
    var out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    var ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    try {
      ctx.imageSmoothingQuality = 'high';
    } catch (_eQ2) { /* ignore */ }
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, outW, outH);
    try {
      if (cs.filter && cs.filter !== 'none') ctx.filter = cs.filter;
      if (Math.abs(zoom - 1) < 0.002) {
        ctx.drawImage(base, 0, 0);
      } else {
        var originRaw = String(cs.transformOrigin || '50% 50%').trim().split(/\s+/);
        function originTok(tok, size) {
          if (!tok) return size * 0.5;
          if (String(tok).endsWith('%')) return (size * parseFloat(tok)) / 100;
          var n = parseFloat(tok);
          return isFinite(n) ? n : size * 0.5;
        }
        var ox = originTok(originRaw[0], outW);
        var oy = originTok(originRaw[1] || originRaw[0], outH);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, outW, outH);
        ctx.clip();
        ctx.translate(ox, oy);
        ctx.scale(zoom, zoom);
        ctx.translate(-ox, -oy);
        ctx.drawImage(base, 0, 0);
        ctx.restore();
      }
      ctx.filter = 'none';
    } catch (_e2) {
      return null;
    }
    return { dataUrl: out.toDataURL('image/png'), w: dw, h: dh, pw: outW, ph: outH };
  }

  function applyPrepToCloneImg(cl, baked) {
    if (!cl || !baked) return;
    cl.src = baked.dataUrl;
    /*
     * 布局必须用 CSS 盒宽高（w/h），不能写 pw/ph：
     * html2canvas 会把 width/height 属性当布局尺寸，写成导出像素会撑破取景。
     * 高清靠 dataURL 自身分辨率，由 scale 采样即可。
     */
    if (baked.w && baked.h) {
      cl.setAttribute('width', String(baked.w));
      cl.setAttribute('height', String(baked.h));
    }
    cl.style.setProperty('object-fit', 'fill', 'important');
    cl.style.setProperty('object-position', '0 0', 'important');
    cl.style.setProperty('transform', 'none', 'important');
    cl.style.setProperty('filter', 'none', 'important');
    cl.style.setProperty('width', '100%', 'important');
    cl.style.setProperty('height', '100%', 'important');
    cl.style.setProperty('left', '0', 'important');
    cl.style.setProperty('top', '0', 'important');
    cl.style.setProperty('right', '0', 'important');
    cl.style.setProperty('bottom', '0', 'important');
    cl.style.setProperty('max-width', 'none', 'important');
    cl.style.setProperty('max-height', 'none', 'important');
    cl.removeAttribute('srcset');
  }

  /** 烤前把设计壳滚进可视区，避免 flex 挤窄后按错误宽度截 */
  function ensureShellUnsquashed(s) {
    var root = rootEl(s);
    var stages = document.querySelector('.stages');
    if (!root || !stages) return;
    var expect = s === 'pc' ? 750 : 340;
    if (stages.scrollWidth > stages.clientWidth + 2) {
      try {
        root.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (_e) { /* ignore */ }
    }
    var w = root.getBoundingClientRect().width;
    if (w < expect - 4 && stages.scrollLeft > 0) {
      stages.scrollLeft = 0;
    }
  }

  /**
   * html2canvas 对 CSS aspect-ratio（尤其配合 min-height:0）会在克隆里塌扁。
   * 烤前按实况盒钉死宽高，去掉 aspect-ratio。
   */
  function collectAspectBoxSizes(root) {
    var list = [];
    if (!root || !root.querySelectorAll) return list;
    var nodes = root.querySelectorAll(
      '.cine, .carousel, .pro-card, .course-card, header.hero, header.desk-hero, .studio-band'
    );
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var r = n.getBoundingClientRect();
      var w = Math.max(1, Math.round(r.width));
      var h = Math.max(1, Math.round(r.height));
      if (h < 4 || w < 4) continue;
      list.push({ w: w, h: h });
    }
    return list;
  }

  function freezeAspectBoxesInClone(cloned, sizes) {
    if (!cloned || !sizes || !sizes.length) return;
    var nodes = cloned.querySelectorAll(
      '.cine, .carousel, .pro-card, .course-card, header.hero, header.desk-hero, .studio-band'
    );
    var n = Math.min(nodes.length, sizes.length);
    for (var i = 0; i < n; i++) {
      var box = nodes[i];
      var sz = sizes[i];
      if (!box || !sz) continue;
      box.style.setProperty('aspect-ratio', 'auto', 'important');
      box.style.setProperty('width', sz.w + 'px', 'important');
      box.style.setProperty('height', sz.h + 'px', 'important');
      box.style.setProperty('min-height', sz.h + 'px', 'important');
      box.style.setProperty('max-height', sz.h + 'px', 'important');
      box.style.setProperty('flex', '0 0 auto', 'important');
    }
  }

  function bakeScale() {
    var dpr = 1;
    try {
      dpr = Math.max(1, Number(window.devicePixelRatio) || 1);
    } catch (_e) { /* ignore */ }
    return Math.max(3, Math.ceil(dpr * 2));
  }

  /**
   * 整壳抓左侧预览一次，再按楼层裁切（切图 = 左边画面的裁块）。
   * 注意：本环境 foreignObjectRendering 会整页黑图，必须关掉。
   * html2canvas 又画不准 object-fit:cover → 克隆里用左侧实况算好的位图替换（同 scale）。
   */
  async function captureShellCanvas(s) {
    if (typeof html2canvas !== 'function') throw new Error('html2canvas 未加载');
    ensureShellUnsquashed(s);
    await sleep(50);
    var root = rootEl(s);
    if (!root) throw new Error('no-shell');
    var expectShell = s === 'pc' ? 750 : 340;
    var rootRect = root.getBoundingClientRect();
    var cssW = Math.max(1, Math.round(rootRect.width));
    var cssH = Math.max(1, Math.round(Math.max(root.scrollHeight, root.offsetHeight, rootRect.height)));
    if (rootRect.width < expectShell - 6) {
      console.warn('[home-bake] shell squeezed', rootRect.width, 'expected', expectShell);
    }
    var scale = bakeScale();
    var aspectSizes = collectAspectBoxSizes(root);

    /* 截前量好各楼层相对壳的矩形，避免截完后滚动导致裁切错位 */
    var zoneRects = Object.create(null);
    markZones().forEach(function (z) {
      if (!z || !z.el) return;
      var er = z.el.getBoundingClientRect();
      zoneRects[z.id] = {
        x: er.left - rootRect.left,
        y: er.top - rootRect.top,
        w: er.width,
        h: er.height
      };
    });

    /* 按左侧实况预栅格 cover/取景（与克隆 img 顺序一一对应） */
    var liveImgs = root.querySelectorAll('img');
    var prepList = [];
    for (var i = 0; i < liveImgs.length; i++) {
      prepList.push(rasterizeFitImg(liveImgs[i], scale));
    }

    var canvas = await html2canvas(root, {
      backgroundColor: BAKE_BG,
      scale: scale,
      useCORS: true,
      allowTaint: true,
      logging: false,
      letterRendering: true,
      /* 实测 true 会整壳黑图 */
      foreignObjectRendering: false,
      width: cssW,
      height: cssH,
      windowWidth: Math.max(document.documentElement.scrollWidth, expectShell + 80),
      ignoreElements: function (node) {
        if (!(node instanceof Element)) return false;
        if (node.classList && node.classList.contains('edit-hit')) return true;
        if (node.id === 'homeBakeTwin' || (node.closest && node.closest('#homeBakeTwin'))) return true;
        return false;
      },
      onclone: function (_doc, cloned) {
        if (!cloned || !cloned.querySelectorAll) return;
        freezeAspectBoxesInClone(cloned, aspectSizes);
        try {
          cloned.style.overflow = 'hidden';
        } catch (_eOv) { /* ignore */ }
        var imgs = cloned.querySelectorAll('img');
        for (var j = 0; j < imgs.length; j++) {
          if (prepList[j]) applyPrepToCloneImg(imgs[j], prepList[j]);
        }
        cloned.querySelectorAll('.edit-hit').forEach(function (btn) {
          btn.style.display = 'none';
        });
        cloned.querySelectorAll('.is-selected, [contenteditable].is-editing').forEach(function (n) {
          try {
            n.style.outline = 'none';
            n.style.boxShadow = 'none';
          } catch (_e2) { /* ignore */ }
        });
      }
    });
    return { canvas: canvas, scale: scale, root: root, zoneRects: zoneRects, cssW: cssW, cssH: cssH };
  }

  function cropZoneFromShell(shell, z) {
    var scale = shell.scale;
    var rect = shell.zoneRects && shell.zoneRects[z.id];
    if (!rect && z.el && shell.root) {
      var rr = shell.root.getBoundingClientRect();
      var er = z.el.getBoundingClientRect();
      rect = { x: er.left - rr.left, y: er.top - rr.top, w: er.width, h: er.height };
    }
    if (!rect) throw new Error('no-rect:' + (z && z.id));
    var sx = Math.max(0, Math.floor(rect.x * scale + 1e-6));
    var sy = Math.max(0, Math.floor(rect.y * scale + 1e-6));
    var sw = Math.max(1, Math.ceil(rect.w * scale));
    var sh = Math.max(1, Math.ceil(rect.h * scale));
    if (sx + sw > shell.canvas.width) sw = Math.max(1, shell.canvas.width - sx);
    if (sy + sh > shell.canvas.height) sh = Math.max(1, shell.canvas.height - sy);
    var cut = document.createElement('canvas');
    cut.width = sw;
    cut.height = sh;
    var ctx = cut.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = BAKE_BG;
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(shell.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return cut.toDataURL(BAKE_MIME);
  }

  async function flushDesignToDisk() {
    persistBakeMeta();
    if (typeof global.__tbShopHomePersistBake === 'function') {
      try {
        var r = global.__tbShopHomePersistBake();
        if (r && typeof r.then === 'function') await r;
        else await sleep(700);
      } catch (_e) {
        await sleep(700);
      }
    } else {
      await sleep(200);
    }
  }

  function bakePageUrl() {
    try {
      var u = new URL(location.href);
      u.searchParams.set('v', 'wysiwyg-shot');
      return u.toString();
    } catch (_e) {
      return location.href;
    }
  }

  function summarizeGuards(rows) {
    var overB = 0;
    var overH = 0;
    var need = 0;
    (rows || []).forEach(function (row) {
      if (!row) return;
      if (row.overBytes) overB += 1;
      if (row.overHeight) overH += 1;
      if (row.needSplit) need += 1;
    });
    return { overBytes: overB, overHeight: overH, needSplit: need };
  }

  function applyWysiwygZones(rows, zones) {
    var byId = Object.create(null);
    /* 优先用烤完当下的活节点；开烤前传入的 zones.el 可能已 stale */
    markZones().forEach(function (z) {
      byId[z.id] = z;
    });
    (zones || []).forEach(function (z) {
      if (z && z.id && !byId[z.id]) byId[z.id] = z;
    });
    var st = getState();
    var bag = ensureBakeBag(st);
    var s = side();
    var n = 0;
    (rows || []).forEach(function (row) {
      if (!row || !row.id || !row.url) return;
      var z = byId[row.id] || liveZoneById(row.id);
      var fp = z ? fpOf(z) : '';
      if (!fp && z && z.id) {
        z = liveZoneById(row.id);
        fp = z ? fpOf(z) : '';
      }
      if (fp) rememberBakeFp(row.id, fp);
      zoneGuard[row.id] = {
        bytes: row.bytes,
        quality: row.quality,
        width: row.width,
        height: row.height,
        overBytes: !!row.overBytes,
        overHeight: !!row.overHeight,
        needSplit: !!row.needSplit
      };
      cache[row.id] = row.url + (row.url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
      if (bag && bag[s]) {
        bag[s].diskMeta[row.id] = {
          fp: fp || (bag[s].diskMeta[row.id] && bag[s].diskMeta[row.id].fp) || '',
          key: z && z.key,
          label: z && z.label,
          file: row.fileName || row.id + BAKE_EXT,
          url: row.url,
          exportedAt: new Date().toISOString(),
          via: 'wysiwyg-shot',
          bytes: row.bytes,
          quality: row.quality,
          overBytes: !!row.overBytes,
          overHeight: !!row.overHeight,
          needSplit: !!row.needSplit
        };
      }
      paintSlot(row.id);
      if (z && z.el) {
        z.el.classList.remove('is-home-bake-drift');
        z.el.removeAttribute('data-home-bake-drift-why');
        var flagDone = z.el.querySelector(':scope > .home-bake-drift-flag');
        if (flagDone) flagDone.remove();
      }
      n += 1;
    });
    persistBakeMeta();
    syncTwinLayout();
    return n;
  }

  async function callWysiwygBake(zoneIds) {
    var res = await fetch(WYSIWYG_BAKE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        side: side(),
        pageUrl: bakePageUrl(),
        /* 手机默认 ≈1440/340；PC 默认 ≈1440/750（服务端也会按端补默认） */
        dpr: side() === 'pc' ? 1440 / 750 : 1440 / 340,
        zoneIds: zoneIds && zoneIds.length ? zoneIds : undefined
      })
    });
    var data = null;
    try {
      data = await res.json();
    } catch (_e) {
      data = null;
    }
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || 'wysiwyg-bake-fail HTTP ' + res.status);
    }
    return data;
  }

  async function bakeOne(zoneId) {
    var zones = markZones();
    var z = zones.find(function (x) {
      return x.id === zoneId;
    });
    if (!z) throw new Error('no-zone:' + zoneId);
    setStatus('先落盘设计，再真截左侧… ' + zoneId);
    var slot = document.querySelector('[data-home-bake-slot="' + zoneId + '"]');
    if (slot) slot.classList.add('is-busy');
    try {
      await flushDesignToDisk();
      setStatus('真截左侧壳并裁切 ' + zoneId + '…');
      var data = await callWysiwygBake([zoneId]);
      var n = applyWysiwygZones(data.zones, zones);
      var g = zoneGuard[zoneId] || {};
      var guardNote = '';
      if (g.needSplit) {
        guardNote =
          ' · ⚠ 高质量 JPG 仍' +
          (g.overBytes ? '超2MB' : '') +
          (g.overBytes && g.overHeight ? '/' : '') +
          (g.overHeight ? '超高' : '') +
          '，需拆区';
      } else if (g.quality && g.quality < 95) {
        guardNote = ' · 已轻压至 q' + g.quality + '（高质量档）';
      }
      setStatus(
        n
          ? '已真截保存 ' +
              zoneId +
              (g.bytes ? ' · ' + formatMb(g.bytes) : '') +
              guardNote +
              ' · 其它楼层未动'
          : '真截完成但未写到本区（区 ID 对不上？）',
        !n || !!g.needSplit
      );
      return n ? cache[zoneId] : '';
    } catch (e) {
      setStatus('失败：' + (e && e.message ? e.message : e), true);
      throw e;
    } finally {
      var s2 = document.querySelector('[data-home-bake-slot="' + zoneId + '"]');
      if (s2) s2.classList.remove('is-busy');
    }
  }

  async function bakeAll() {
    if (busy) return;
    busy = true;
    try {
      var zones = markZones();
      buildTwinSlots(zones);
      syncTwinLayout();
      setStatus('先落盘设计稿…');
      await flushDesignToDisk();
      setStatus('真截左侧壳（Playwright）· ' + side() + '…');
      zones.forEach(function (z) {
        var slot = document.querySelector('[data-home-bake-slot="' + z.id + '"]');
        if (slot) slot.classList.add('is-busy');
      });
      var data = await callWysiwygBake(null);
      var n = applyWysiwygZones(data.zones, zones);
      var sg = summarizeGuards(data.zones);
      var guardNote = '';
      if (sg.needSplit) {
        guardNote =
          ' · ⚠ ' +
          sg.needSplit +
          ' 区高质量 JPG 仍超限需拆（体积 ' +
          sg.overBytes +
          ' · 超高 ' +
          sg.overHeight +
          '）';
      }
      setStatus(
        n
          ? '全部完成（高质量 JPG）· ' +
              n +
              '/' +
              zones.length +
              ' 区（' +
              side() +
              '）' +
              guardNote
          : '真截无产出（本地 18080 是否新版？）',
        !n || !!sg.needSplit
      );
    } catch (e) {
      setStatus('失败：' + (e && e.message ? e.message : e), true);
      throw e;
    } finally {
      document.querySelectorAll('.home-bake-slot.is-busy').forEach(function (el) {
        el.classList.remove('is-busy');
      });
      busy = false;
    }
  }

  function downloadOne(zoneId) {
    var url = cache[zoneId];
    if (!url) {
      setStatus('请先生成再下载', true);
      return;
    }
    var a = document.createElement('a');
    a.href = url;
    a.download = zoneId + BAKE_EXT;
    a.click();
  }

  async function refresh() {
    clearDriftMarks();
    var zones = markZones();
    var hy = { loaded: 0 };
    try {
      hy = await hydrateFromDisk();
    } catch (_e) { /* ignore */ }
    buildTwinSlots(zones);
    syncTwinLayout();
    var ready = zones.filter(function (z) {
      return !!cache[z.id];
    }).length;
    setStatus(
      '共 ' +
        zones.length +
        ' 楼层（' +
        side() +
        '）· 已烤 ' +
        ready +
        (hy.loaded ? ' · 磁盘恢复 ' + hy.loaded : '') +
        ' · 右侧对照 · 生成自动保存'
    );
    scheduleSync();
    setTimeout(scheduleSync, 400);
    setTimeout(scheduleSync, 1200);
  }

  /**
   * 检查对齐：对比「当前设计楼层指纹」vs「上次烤图指纹」。
   * 标左侧楼层 + 右侧槽；真截本身仍会先摆正对照，不必再点旧「对齐」。
   */
  async function checkAlign() {
    clearDriftMarks();
    setStatus('检查对齐中…');
    var zones = markZones();
    try {
      await hydrateFromDisk();
    } catch (_e) { /* ignore */ }
    buildTwinSlots(zones);
    syncTwinLayout();
    var drifted = [];
    zones.forEach(function (z) {
      var info = driftInfo(z);
      if (!info.drift) return;
      drifted.push({ z: z, info: info });
      applyDriftMark(z, info);
    });
    scheduleSync();
    setTimeout(scheduleSync, 400);
    var tip = '（指纹：文案/图址；纯字色或只改取景可能漏检）';
    if (!drifted.length) {
      setStatus(
        '检查对齐：' + zones.length + ' 区相对上次烤图均齐 · 无需重烤 · ' + tip
      );
      return;
    }
    var names = drifted
      .map(function (row) {
        return (row.z.label || row.z.id) + '（' + row.info.why + '）';
      })
      .join('、');
    setStatus(
      '检查对齐：' +
        drifted.length +
        '/' +
        zones.length +
        ' 区可能未齐 → ' +
        names +
        ' · 左侧橙标 / 右侧槽已标 · 请「真截本端全部」或单区生成 · ' +
        tip,
      true
    );
  }

  function bindUi() {
    var twin = document.getElementById('homeBakeTwin');
    if (twin && twin.dataset.bound !== '1') {
      twin.dataset.bound = '1';
      twin.addEventListener('click', function (e) {
        var t = e.target;
        if (!(t instanceof Element)) return;
        var act = t.getAttribute('data-home-bake-act');
        if (act === 'all') bakeAll();
        if (act === 'sync' || act === 'check') checkAlign();
        var one = t.getAttribute('data-home-bake-one');
        if (one) bakeOne(one);
        var dl = t.getAttribute('data-home-bake-dl');
        if (dl) downloadOne(dl);
      });
    }
    window.addEventListener('resize', scheduleSync);
  }

  function ensureTwinDom() {
    var stages = document.querySelector('.stages');
    if (!stages) return;
    stages.classList.add('home-twin-pair');
    var twin = document.getElementById('homeBakeTwin');
    if (!twin) {
      twin = document.createElement('div');
      twin.id = 'homeBakeTwin';
      twin.className = 'home-bake-twin';
      twin.setAttribute('aria-label', '首页切图双胞胎对照');
      twin.innerHTML =
        '<div class="label home-bake-twin-label">切图对照 · 340</div>' +
        '<div class="home-bake-col" id="homeBakeCol"></div>' +
        '<div class="home-bake-foot">' +
        '<span class="home-bake-foot-title">切图双胞胎 · 自动保存</span>' +
        '<span class="home-bake-toolbar">' +
        '<button type="button" data-home-bake-act="check" title="对比设计与上次烤图：标出可能未齐的楼层（不烤图）">检查对齐</button>' +
        '<button type="button" data-home-bake-act="all" title="先摆正对照，再真截本端全部楼层">真截本端全部</button>' +
        '</span>' +
        '<p class="home-bake-status" id="homeBakeStatus"></p>' +
        '</div>';
      stages.appendChild(twin);
      return;
    }
    /* 旧版无标签时补一行，避免刷新前壳顶对不齐 */
    if (!twin.querySelector('.home-bake-twin-label') && twin.firstChild) {
      var lab = document.createElement('div');
      lab.className = 'label home-bake-twin-label';
      lab.textContent = '切图对照 · 340';
      twin.insertBefore(lab, twin.firstChild);
    }
    /* 旧「对齐」→「检查对齐」 */
    var syncBtn =
      twin.querySelector('[data-home-bake-act="sync"]') ||
      twin.querySelector('[data-home-bake-act="check"]');
    if (syncBtn) {
      syncBtn.setAttribute('data-home-bake-act', 'check');
      syncBtn.textContent = '检查对齐';
      syncBtn.title = '对比设计与上次烤图：标出可能未齐的楼层（不烤图）';
    }
    var allBtn = twin.querySelector('[data-home-bake-act="all"]');
    if (allBtn) allBtn.title = '先摆正对照，再真截本端全部楼层';
  }

  function afterRender() {
    ensureTwinDom();
    bindUi();
    refresh();
  }

  function init(opts) {
    opts = opts || {};
    if (opts.getState) {
      Object.defineProperty(global, '__tbShopHomeState', {
        configurable: true,
        get: opts.getState
      });
    }
    if (opts.persist) global.__tbShopHomePersistBake = opts.persist;
    ensureTwinDom();
    bindUi();
    afterRender();
  }

  global.TbShopHomeBake = {
    init: init,
    afterRender: afterRender,
    refresh: refresh,
    checkAlign: checkAlign,
    bakeOne: bakeOne,
    bakeAll: bakeAll,
    side: side
  };
})(typeof window !== 'undefined' ? window : globalThis);
