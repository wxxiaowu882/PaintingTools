/**
 * 自用滚动长截图 · 独立面板（手机 / PC 宽屏均可）
 * 1.5.3：点选并截不再卡在系统选目录；容器模式先出蒙层再截
 * 1.5.2：容器裁切按可视交集 + 捕获时藏课表顶栏/浮层；点选只缩 popup 窗
 * 1.5.1：点开插件自动拉起写入服务（非开机自启）；容器点选用全屏蒙层
 * 1.5.0：可点选页面内纵向滚动容器，自动滚拼（裁切到容器框）
 */

const SAVE_DIR_PICKER_ID = "scrollshot-save-dir-v2";
const IDB_NAME = "scrollshot_fs_v2";
const IDB_STORE = "handles";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const progressEl = $("progress");
const viewportEl = $("viewport");
const startBtn = $("start");
const changeDirBtn = $("changeDir");
const cancelBtn = $("cancel");
const refreshBtn = $("refresh");
const waitSecEl = $("waitSec");
const firstWaitSecEl = $("firstWaitSec");
const lastSaveHintEl = $("lastSaveHint");
const helperLineEl = $("helperLine");
const saveBarEl = $("saveBar");
const saveNameEl = $("saveName");
const saveBtn = $("saveBtn");
const saveChangeDirBtn = $("saveChangeDir");
const fmtPngBtn = $("fmtPng");
const fmtJpgBtn = $("fmtJpg");
const modePageBtn = $("modePage");
const modeBoxBtn = $("modeBox");
const scale1Btn = $("scale1");
const scale15Btn = $("scale15");
const scale2Btn = $("scale2");

const STORAGE_KEYS = {
  waitSec: "scrollshot_waitSec",
  firstWaitSec: "scrollshot_firstWaitSec",
  lastSaveName: "scrollshot_lastSaveName",
  lastDirName: "scrollshot_lastDirName",
  absDir: "scrollshot_absDir",
  exportFormat: "scrollshot_exportFormat",
  captureScale: "scrollshot_captureScale",
  captureMode: "scrollshot_captureMode",
};
/** JPG 备选质量（默认走 PNG 无损） */
const JPG_QUALITY = 0.97;
const WRITE_HELPER = "http://127.0.0.1:19528";
/** @type {"png"|"jpg"} */
let exportFormat = "png";
/** @type {"page"|"container"} */
let captureMode = "page";
/** 截屏清晰度倍率：临时 setZoom，截完恢复。默认 1 最稳布局 */
let captureScale = 1;

let cancelled = false;
let activeTabId = null;
/** @type {FileSystemDirectoryHandle | null} */
let saveDirHandle = null;
/** @type {Blob | null} */
let pendingBlob = null;
/** @type {HTMLCanvasElement | null} */
let pendingCanvas = null;
/** @type {FileSystemDirectoryHandle | null} */
let pendingDir = null;

function setStatus(text, isErr = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("err", !!isErr);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function showChangeDirBtn(show) {
  if (changeDirBtn) changeDirBtn.hidden = !show;
}

function updateLastSaveHint(fileName, dirName) {
  if (!lastSaveHintEl) return;
  if (dirName) {
    lastSaveHintEl.hidden = false;
    lastSaveHintEl.textContent = fileName ? `${dirName} · ${fileName}` : `保存目录：${dirName}`;
    showChangeDirBtn(true);
  } else {
    lastSaveHintEl.hidden = true;
    lastSaveHintEl.textContent = "";
  }
}

/** 1×1 PNG，仅用于「另存为」探测绝对路径 */
function tinyPngBlob() {
  const b64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: "image/png" });
}

async function persistAbsDir(absDir) {
  const dir = String(absDir || "").trim();
  if (!dir) return;
  await chrome.storage.local.set({
    [STORAGE_KEYS.absDir]: dir,
    [STORAGE_KEYS.lastDirName]: basenamePath(dir),
  });
  await fetch(`${WRITE_HELPER}/set-dir`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ absDir: dir }),
  }).catch(() => {});
  updateLastSaveHint(
    (await chrome.storage.local.get(STORAGE_KEYS.lastSaveName))[STORAGE_KEYS.lastSaveName] || "",
    basenamePath(dir)
  );
  showChangeDirBtn(true);
}

async function clearStoredAbsDir() {
  await chrome.storage.local.remove(STORAGE_KEYS.absDir);
  await fetch(`${WRITE_HELPER}/clear-dir`, { method: "POST" }).catch(() => {});
}

function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IDB open failed"));
  });
}

async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDel(key) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function ensureDirPermission(handle) {
  if (!handle) return null;
  try {
    let p = await handle.queryPermission({ mode: "readwrite" });
    if (p !== "granted") p = await handle.requestPermission({ mode: "readwrite" });
    return p === "granted" ? handle : null;
  } catch (_) {
    return null;
  }
}

async function rememberDir(handle) {
  saveDirHandle = handle;
  try {
    await idbSet("saveDir", handle);
  } catch (err) {
    console.warn("[滚动截屏] IDB 存目录句柄失败", err);
  }
  const dirName = handle?.name || "已选目录";
  await chrome.storage.local.set({ [STORAGE_KEYS.lastDirName]: dirName });
  const data = await chrome.storage.local.get(STORAGE_KEYS.lastSaveName);
  updateLastSaveHint(data[STORAGE_KEYS.lastSaveName] || "", dirName);
}

async function loadSaveDir() {
  try {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.lastDirName,
      STORAGE_KEYS.lastSaveName,
      STORAGE_KEYS.absDir,
    ]);
    const handle = await idbGet("saveDir");
    saveDirHandle = handle || null;
    const dirName =
      stored[STORAGE_KEYS.lastDirName] ||
      (stored[STORAGE_KEYS.absDir] ? basenamePath(stored[STORAGE_KEYS.absDir]) : "") ||
      handle?.name ||
      "";
    updateLastSaveHint(stored[STORAGE_KEYS.lastSaveName] || "", dirName);
    if (dirName || stored[STORAGE_KEYS.absDir]) showChangeDirBtn(true);
  } catch (_) {
    saveDirHandle = null;
    updateLastSaveHint("", "");
  }
}

function currentExportFormat() {
  return exportFormat === "jpg" ? "jpg" : "png";
}

function syncFormatButtons() {
  const isPng = currentExportFormat() === "png";
  if (fmtPngBtn) fmtPngBtn.classList.toggle("active", isPng);
  if (fmtJpgBtn) fmtJpgBtn.classList.toggle("active", !isPng);
}

function syncModeButtons() {
  const isBox = captureMode === "container";
  if (modePageBtn) modePageBtn.classList.toggle("active", !isBox);
  if (modeBoxBtn) modeBoxBtn.classList.toggle("active", isBox);
  if (startBtn) {
    startBtn.textContent = isBox ? "点选并截" : "开始";
    startBtn.title = isBox ? "先到目标页点选纵向滚动区域，再自动滚拼" : "滚动截取整个页面";
  }
}

async function setCaptureMode(mode, { persist = true } = {}) {
  captureMode = mode === "container" ? "container" : "page";
  syncModeButtons();
  if (persist) {
    await chrome.storage.local.set({ [STORAGE_KEYS.captureMode]: captureMode });
  }
  try {
    await refreshViewportInfo();
  } catch (_) {}
}

function normalizeCaptureScale(v) {
  const n = Number(v);
  if (n === 2 || n === 2.0) return 2;
  if (n === 1.5) return 1.5;
  return 1;
}

function syncScaleButtons() {
  const s = normalizeCaptureScale(captureScale);
  if (scale1Btn) scale1Btn.classList.toggle("active", s === 1);
  if (scale15Btn) scale15Btn.classList.toggle("active", s === 1.5);
  if (scale2Btn) scale2Btn.classList.toggle("active", s === 2);
}

async function setCaptureScale(scale, { persist = true } = {}) {
  captureScale = normalizeCaptureScale(scale);
  syncScaleButtons();
  if (persist) {
    await chrome.storage.local.set({ [STORAGE_KEYS.captureScale]: captureScale });
  }
}

/**
 * 临时提高标签页缩放：可视 CSS 变窄 → 同样窗口多截几屏 → 长图总高度约 ×倍率、更锐。
 * 单帧宽度通常仍约等于窗口宽；变的是整图更高。截完必须恢复。
 */
async function withCaptureZoom(tabId, scale, fn) {
  const mul = normalizeCaptureScale(scale);
  let originalZoom = 1;
  let changed = false;
  try {
    if (mul === 1) {
      return await fn();
    }

    setStatus(`清晰度 ${mul}×，调整页面缩放…`);
    try {
      originalZoom = await chrome.tabs.getZoom(tabId);
    } catch (_) {
      originalZoom = 1;
    }

    // 强制按「本标签」缩放，避免站点禁用缩放或按域名继承导致 setZoom 无效
    try {
      await chrome.tabs.setZoomSettings(tabId, { mode: "automatic", scope: "per-tab" });
    } catch (_) {}

    const before = await readPageMetrics(tabId);
    const beforeW = Math.max(1, before.clientWidth || 1);
    const target = Math.min(5, Math.max(0.3, Number((originalZoom * mul).toFixed(3))));

    await chrome.tabs.setZoom(tabId, target);
    changed = true;
    await sleep(450);

    let gotZoom = target;
    try {
      gotZoom = await chrome.tabs.getZoom(tabId);
    } catch (_) {}
    if (Math.abs(gotZoom - target) > 0.08) {
      throw new Error(
        `清晰度 ${mul}× 未能设置缩放（当前 ${gotZoom.toFixed(2)}）。请关掉该页「禁止缩放」类设置后重试。`
      );
    }

    const after = await readPageMetrics(tabId);
    const afterW = Math.max(1, after.clientWidth || 1);
    // 生效时可视宽度应接近 before/mul
    const expectedMax = beforeW / mul * 1.3 + 12;
    if (afterW > expectedMax) {
      throw new Error(
        `清晰度 ${mul}× 未改变可视宽度（仍约 ${afterW}px）。DevTools 设备模式或特殊页可能导致无效，请改用普通窗口或 1×。`
      );
    }

    setStatus(`清晰度 ${mul}× 已生效（可视约 ${afterW}px，整图会更高）…`);
    return await fn();
  } finally {
    if (changed) {
      try {
        await chrome.tabs.setZoom(tabId, originalZoom);
        await sleep(150);
      } catch (_) {}
    }
  }
}

async function setExportFormat(fmt, { persist = true, reencode = true } = {}) {
  exportFormat = fmt === "jpg" ? "jpg" : "png";
  syncFormatButtons();
  if (persist) {
    await chrome.storage.local.set({ [STORAGE_KEYS.exportFormat]: exportFormat });
  }
  if (saveNameEl && saveNameEl.value) {
    saveNameEl.value = normalizeSaveName(saveNameEl.value, defaultSaveFilename());
  }
  if (reencode && pendingCanvas) {
    try {
      pendingBlob = await encodeCanvasBlob(pendingCanvas, exportFormat);
    } catch (err) {
      console.warn(err);
    }
  }
}

async function loadSettings() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.waitSec,
    STORAGE_KEYS.firstWaitSec,
    STORAGE_KEYS.lastSaveName,
    STORAGE_KEYS.lastDirName,
    STORAGE_KEYS.exportFormat,
    STORAGE_KEYS.captureScale,
    STORAGE_KEYS.captureMode,
  ]);
  waitSecEl.value = String(clampNum(data[STORAGE_KEYS.waitSec], 0, 10, 3));
  firstWaitSecEl.value = String(clampNum(data[STORAGE_KEYS.firstWaitSec], 0, 10, 1.2));
  // 默认 PNG 无损；仅当明确存过 jpg 才用 jpg
  exportFormat = data[STORAGE_KEYS.exportFormat] === "jpg" ? "jpg" : "png";
  syncFormatButtons();
  captureScale = normalizeCaptureScale(data[STORAGE_KEYS.captureScale] ?? 1);
  syncScaleButtons();
  captureMode = data[STORAGE_KEYS.captureMode] === "container" ? "container" : "page";
  syncModeButtons();
  await loadSaveDir();
}

async function persistSettings() {
  const waitSec = clampNum(waitSecEl.value, 0, 10, 3);
  const firstWaitSec = clampNum(firstWaitSecEl.value, 0, 10, 1.2);
  waitSecEl.value = String(waitSec);
  firstWaitSecEl.value = String(firstWaitSec);
  await chrome.storage.local.set({
    [STORAGE_KEYS.waitSec]: waitSec,
    [STORAGE_KEYS.firstWaitSec]: firstWaitSec,
    [STORAGE_KEYS.exportFormat]: currentExportFormat(),
    [STORAGE_KEYS.captureScale]: normalizeCaptureScale(captureScale),
    [STORAGE_KEYS.captureMode]: captureMode === "container" ? "container" : "page",
  });
}

/**
 * 开始时尽量拿到可写目录；绝不强弹系统选目录挡住点选。
 * - 写入服务已有 absDir → 直接过
 * - 已有 FS 句柄且授权 → 用句柄
 * - 否则返回 null（保存时走写入服务 / 另存为 / 下载）
 */
async function ensureSaveDirInGesture() {
  try {
    const helper = await pingWriteHelper();
    const got = await chrome.storage.local.get([STORAGE_KEYS.absDir]);
    const abs = String(got[STORAGE_KEYS.absDir] || helper.absDir || "").trim();
    if (helper.ok && abs) return null;
  } catch (_) {}

  if (!saveDirHandle) {
    try {
      saveDirHandle = await idbGet("saveDir");
    } catch (_) {
      saveDirHandle = null;
    }
  }
  if (saveDirHandle) {
    try {
      const q = await saveDirHandle.queryPermission({ mode: "readwrite" });
      if (q === "granted") return saveDirHandle;
      // 仅在仍算「用户手势」内试一次；失败就放弃，勿卡死点选
      const p = await saveDirHandle.requestPermission({ mode: "readwrite" });
      if (p === "granted") return saveDirHandle;
    } catch (_) {}
  }
  return null;
}

/** 面板窗口按内容收紧高度（可增可减），避免滚动条与大块留白 */
async function fitPanelToContent() {
  try {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const body = document.body;
    const need = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight, document.documentElement.scrollHeight));
    const win = await chrome.windows.getCurrent();
    // 只改扩展 popup 窗。面板若在普通窗口/标签里跑，绝不把目标页窗口压成 300px（会导致容器裁成窄条）
    if (!win?.id || win.type !== "popup") return;
    const chromeUi = 86;
    const height = Math.min(720, Math.max(250, need + chromeUi));
    const width = 300;
    if (win.height !== height || win.width !== width) {
      await chrome.windows.update(win.id, { width, height });
    }
  } catch (_) {}
}

function extForFormat(fmt = currentExportFormat()) {
  return fmt === "jpg" ? ".jpg" : ".png";
}

function normalizeSaveName(raw, fallback) {
  const ext = extForFormat();
  let name = String(raw || "").trim() || fallback;
  name = name.replace(/[\\/:*?"<>|]+/g, "_");
  const stem = name.replace(/\.(jpe?g|png)$/i, "") || fallback.replace(/\.(jpe?g|png)$/i, "");
  return `${stem}${ext}`;
}

function hideSaveBar() {
  pendingBlob = null;
  pendingCanvas = null;
  pendingDir = null;
  if (saveBarEl) saveBarEl.hidden = true;
}

async function showSaveBar(blob, dir, suggestedName, canvas) {
  pendingBlob = blob;
  pendingCanvas = canvas || null;
  pendingDir = dir || saveDirHandle;
  if (!saveBarEl || !saveNameEl) return;
  saveNameEl.value = suggestedName;
  saveBarEl.hidden = false;
  const fmtTip = currentExportFormat() === "png" ? "PNG 无损" : "JPG";
  let dirLabel = pendingDir?.name || "";
  try {
    const { absDir } = await refreshHelperLine();
    if (absDir) dirLabel = basenamePath(absDir);
  } catch (_) {}
  if (dirLabel) showChangeDirBtn(true);
  setStatus(
    dirLabel
      ? `截完了 · ${fmtTip} · 将保存到「${dirLabel}」（可点换目录）`
      : `截完了 · ${fmtTip} · 请确认文件名后保存`
  );
  await fitPanelToContent();
  try {
    saveNameEl.focus();
    saveNameEl.select();
  } catch (_) {}
}

async function pingWriteHelper() {
  try {
    const res = await fetch(`${WRITE_HELPER}/health`, { method: "GET", cache: "no-store" });
    if (!res.ok) return { ok: false };
    const j = await res.json();
    return { ok: !!j?.ok, absDir: j?.absDir || "" };
  } catch (_) {
    return { ok: false };
  }
}

/** 通过已注册的 scrollshot-write:// 协议后台拉起 ensure（无协议则静默失败；非开机自启） */
function invokeWriteHelperProtocol() {
  let ok = false;
  try {
    const a = document.createElement("a");
    a.href = "scrollshot-write://ensure";
    a.rel = "noopener";
    a.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(a);
    a.click();
    a.remove();
    ok = true;
  } catch (_) {}
  try {
    const iframe = document.createElement("iframe");
    iframe.src = "scrollshot-write://ensure";
    iframe.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(iframe);
    setTimeout(() => {
      try {
        iframe.remove();
      } catch (_) {}
    }, 1200);
    ok = true;
  } catch (_) {}
  return ok;
}

/** 点开插件 / 开面板时：服务没开就尝试自动拉起（不是开机自启） */
async function ensureWriteHelperRunning() {
  let helper = await pingWriteHelper();
  if (helper.ok) return helper;
  invokeWriteHelperProtocol();
  for (let i = 0; i < 16; i++) {
    await sleep(400);
    helper = await pingWriteHelper();
    if (helper.ok) return helper;
    if (i === 4 || i === 9) invokeWriteHelperProtocol();
  }
  return helper;
}

function setHelperLine(helper, absDir) {
  if (!helperLineEl) return;
  if (helper?.ok) {
    const short = absDir ? absDir.replace(/^.*[/\\]/, "") : "待首次选目录";
    helperLineEl.textContent = `本地写入：开 · ${short}`;
    helperLineEl.classList.remove("warn");
  } else {
    helperLineEl.textContent =
      "本地写入：关 · 首次双击「一点即启_注册协议.bat」一次（非开机），之后点扩展图标会自动拉起";
    helperLineEl.classList.add("warn");
  }
}

async function refreshHelperLine() {
  const helper = await pingWriteHelper();
  const got = await chrome.storage.local.get([STORAGE_KEYS.absDir]);
  const absDir = got[STORAGE_KEYS.absDir] || helper.absDir || "";
  setHelperLine(helper, absDir);
  return { helper, absDir };
}

function assertImageMagic(u8, filename) {
  const isPng =
    u8.length >= 8 &&
    u8[0] === 0x89 &&
    u8[1] === 0x50 &&
    u8[2] === 0x4e &&
    u8[3] === 0x47;
  const isJpg = u8.length >= 4 && u8[0] === 0xff && u8[1] === 0xd8;
  if (/\.png$/i.test(filename) && !isPng) throw new Error("生成的不是有效 PNG");
  if (/\.jpe?g$/i.test(filename) && !isJpg) throw new Error("生成的不是有效 JPEG");
  if (!isPng && !isJpg) throw new Error("生成的不是有效图片");
}

async function saveViaWriteHelper(absDir, filename, blob) {
  const buf = await blob.arrayBuffer();
  const u8 = new Uint8Array(buf);
  assertImageMagic(u8, filename);
  const res = await fetch(`${WRITE_HELPER}/save`, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Save-Dir": encodeURIComponent(absDir),
      "X-Save-Name": encodeURIComponent(filename),
    },
    body: buf,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j?.ok) throw new Error(j?.error || `写入服务失败 HTTP ${res.status}`);
  if (j.hasZone) throw new Error("文件仍带「来自网络」标记，预览可能失败");
  return j;
}

function dirnamePath(fullPath) {
  const s = String(fullPath || "");
  const i = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
  return i >= 0 ? s.slice(0, i) : s;
}

function basenamePath(fullPath) {
  const s = String(fullPath || "");
  const i = Math.max(s.lastIndexOf("\\"), s.lastIndexOf("/"));
  return i >= 0 ? s.slice(i + 1) : s;
}

/** 首次用系统另存为拿到绝对路径，再交给本机服务重写（去 MotW） */
function downloadSaveAsAndWaitPath(blob, filename) {
  return new Promise(async (resolve, reject) => {
    const url = URL.createObjectURL(blob);
    let id = 0;
    const onChanged = async (delta) => {
      if (!id || delta.id !== id) return;
      if (delta.state?.current === "complete") {
        chrome.downloads.onChanged.removeListener(onChanged);
        try {
          const [item] = await chrome.downloads.search({ id });
          URL.revokeObjectURL(url);
          if (!item?.filename) reject(new Error("无法取得保存路径"));
          else resolve(item.filename);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      } else if (delta.state?.current === "interrupted") {
        chrome.downloads.onChanged.removeListener(onChanged);
        URL.revokeObjectURL(url);
        reject(new Error("保存被中断或取消"));
      }
    };
    chrome.downloads.onChanged.addListener(onChanged);
    try {
      id = await chrome.downloads.download({
        url,
        filename,
        saveAs: true,
        conflictAction: "uniquify",
      });
    } catch (err) {
      chrome.downloads.onChanged.removeListener(onChanged);
      URL.revokeObjectURL(url);
      reject(err);
    }
  });
}

/** 优先本机写入服务（可预览）；否则 FS / 下载兜底并提示 */
async function savePendingBlob() {
  if (!pendingBlob) {
    setStatus("没有待保存的截图。", true);
    return;
  }
  if (pendingCanvas) {
    pendingBlob = await encodeCanvasBlob(pendingCanvas, currentExportFormat());
  }
  const filename = normalizeSaveName(saveNameEl?.value, defaultSaveFilename());
  if (saveNameEl) saveNameEl.value = filename;
  saveBtn.disabled = true;
  setStatus("正在保存…");

  try {
    const { helper, absDir: storedDir } = await refreshHelperLine();
    let absDir = storedDir || "";

    if (helper.ok && absDir) {
      const saved = await saveViaWriteHelper(absDir, filename, pendingBlob);
      await chrome.storage.local.set({
        [STORAGE_KEYS.lastSaveName]: filename,
        [STORAGE_KEYS.absDir]: absDir,
        [STORAGE_KEYS.lastDirName]: basenamePath(absDir),
      });
      updateLastSaveHint(filename, basenamePath(absDir));
      hideSaveBar();
      setStatus(`已保存（可预览）：${filename}`);
      await fitPanelToContent();
      console.log("[滚动截屏] helper save", saved);
      return;
    }

    if (helper.ok && !absDir) {
      setStatus("首次保存：请选目录与文件名…");
      const fullPath = await downloadSaveAsAndWaitPath(pendingBlob, filename);
      absDir = dirnamePath(fullPath);
      const finalName = normalizeSaveName(basenamePath(fullPath), filename);
      await fetch(`${WRITE_HELPER}/set-dir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ absDir }),
      }).catch(() => {});
      // 用干净字节覆盖刚才的下载文件，并清 MotW
      const saved = await saveViaWriteHelper(absDir, finalName, pendingBlob);
      await chrome.storage.local.set({
        [STORAGE_KEYS.lastSaveName]: finalName,
        [STORAGE_KEYS.absDir]: absDir,
        [STORAGE_KEYS.lastDirName]: basenamePath(absDir),
      });
      updateLastSaveHint(finalName, basenamePath(absDir));
      hideSaveBar();
      setHelperLine(helper, absDir);
      setStatus(`已保存（可预览）：${finalName}`);
      await fitPanelToContent();
      console.log("[滚动截屏] first helper save", saved);
      return;
    }

    // 服务未开：仍可保存，但 Win11 常无法预览
    let dir = pendingDir || saveDirHandle;
    if (dir) {
      dir = await ensureDirPermission(dir);
      if (!dir) throw new Error("目录写入权限已失效，请 Shift+点「目录」重选");
      const fileHandle = await dir.getFileHandle(filename, { create: true });
      await writeImageBlobToFileHandle(pendingBlob, fileHandle, filename);
      await rememberDir(dir);
      await chrome.storage.local.set({ [STORAGE_KEYS.lastSaveName]: filename });
      updateLastSaveHint(filename, dir.name);
      hideSaveBar();
      setStatus("已保存，但无法预览：请先运行扩展目录「启动写入服务.bat」再保存一次", true);
      await fitPanelToContent();
      return;
    }

    await downloadBlobFallback(pendingBlob, filename);
    await chrome.storage.local.set({ [STORAGE_KEYS.lastSaveName]: filename });
    hideSaveBar();
    setStatus("已弹出另存为；若无法预览请运行「启动写入服务.bat」", true);
    await fitPanelToContent();
  } catch (err) {
    if (err?.name === "AbortError") {
      setStatus("已取消保存。");
      return;
    }
    console.error(err);
    setStatus(String(err?.message || err), true);
  } finally {
    saveBtn.disabled = false;
  }
}

/**
 * 更换默认保存目录。
 * 写入服务开着时：必须用「另存为」拿到绝对路径并写入 absDir（否则仍会存到旧路径）。
 * 服务关着时：用系统选文件夹（FS 句柄）。
 * Alt+点击：只浏览目录里已有文件，不改保存路径。
 */
async function changeSaveDirectory() {
  const helper = await pingWriteHelper();
  if (helper.ok) {
    setStatus("请在「另存为」里选新的保存文件夹（文件名可随便）…");
    const probeName = "_scrollshot_换目录探测.png";
    const fullPath = await downloadSaveAsAndWaitPath(tinyPngBlob(), probeName);
    const absDir = dirnamePath(fullPath);
    if (!absDir) throw new Error("未能取得保存目录路径");
    await persistAbsDir(absDir);
    /* 探测文件可删；失败也不影响换目录 */
    await fetch(`${WRITE_HELPER}/delete-file`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: fullPath }),
    }).catch(() => {});
    setHelperLine(helper, absDir);
    /* 与 FS 兜底路径脱钩，避免两套目录不一致 */
    saveDirHandle = null;
    pendingDir = null;
    try {
      await idbDel("saveDir");
    } catch (_) {}
    setStatus(`已更换目录：${basenamePath(absDir)}`);
    await refreshHelperLine();
    await fitPanelToContent();
    return absDir;
  }

  if (typeof showDirectoryPicker !== "function") {
    throw new Error("当前浏览器不支持选目录；请先运行「启动写入服务.bat」再用另存为换目录");
  }
  setStatus("请选择新的保存目录…");
  let dir = await showDirectoryPicker({
    id: SAVE_DIR_PICKER_ID,
    mode: "readwrite",
  });
  dir = await ensureDirPermission(dir);
  if (!dir) throw new Error("未获得目录写入权限");
  await rememberDir(dir);
  /* 清掉旧绝对路径，避免服务稍后启动仍写到旧目录 */
  await clearStoredAbsDir();
  pendingDir = dir;
  setStatus(`已更换目录：${dir.name}（写入服务未开，预览可能受限）`);
  showChangeDirBtn(true);
  await fitPanelToContent();
  return dir.name;
}

async function browseSaveDirectory() {
  if (!saveDirHandle) {
    try {
      saveDirHandle = await idbGet("saveDir");
    } catch (_) {
      saveDirHandle = null;
    }
  }
  let dir = saveDirHandle ? await ensureDirPermission(saveDirHandle) : null;
  if (!dir) {
    if (typeof showDirectoryPicker !== "function") {
      setStatus("请先点「换目录」选定保存位置。", true);
      return;
    }
    setStatus("请先选择要浏览的目录…");
    dir = await showDirectoryPicker({
      id: SAVE_DIR_PICKER_ID,
      mode: "readwrite",
    });
    dir = await ensureDirPermission(dir);
    if (!dir) {
      setStatus("未获得目录写入权限。", true);
      return;
    }
    await rememberDir(dir);
  }
  if (typeof showOpenFilePicker !== "function") {
    setStatus(`当前目录：${dir.name}（本机不支持预览文件列表）`);
    return;
  }
  setStatus(`浏览「${dir.name}」…`);
  try {
    await showOpenFilePicker({
      id: "scrollshot-browse-v1",
      startIn: dir,
      multiple: true,
      types: [
        {
          description: "图片",
          accept: {
            "image/jpeg": [".jpg", ".jpeg"],
            "image/png": [".png"],
            "image/webp": [".webp"],
          },
        },
      ],
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      setStatus(`目录：${dir.name}`);
      return;
    }
    throw err;
  }
  setStatus(`目录：${dir.name}`);
}

async function onChangeDirClick(ev) {
  try {
    if (ev?.altKey) {
      await browseSaveDirectory();
      return;
    }
    await changeSaveDirectory();
  } catch (err) {
    if (err?.name === "AbortError") {
      setStatus("已取消换目录。");
      return;
    }
    console.error(err);
    setStatus(String(err?.message || err), true);
  }
}

/** 目标业务页：优先用点图标时记下的 tab，避免截到面板自己 */
async function getTargetTab() {
  try {
    const { targetTabId } = await chrome.storage.session.get("targetTabId");
    if (targetTabId != null) {
      const tab = await chrome.tabs.get(targetTabId);
      if (tab?.id && tab.url && /^https?:/i.test(tab.url)) return tab;
    }
  } catch (_) {}

  const all = await chrome.tabs.query({});
  const pages = (all || []).filter((t) => t?.id && t.url && /^https?:/i.test(t.url));
  const prefer =
    pages.find((t) => /\/Solid/i.test(t.url || "")) ||
    pages.find((t) => /\/GR(?:\?|$)/i.test(t.url || "")) ||
    pages.find((t) => t.active) ||
    pages[0];
  if (!prefer?.id) {
    throw new Error("找不到可截图的网页（请先打开目标页，再点扩展图标）");
  }
  try {
    await chrome.storage.session.set({ targetTabId: prefer.id });
  } catch (_) {}
  return prefer;
}

async function readPageMetrics(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const se = document.scrollingElement || document.documentElement;
      const scrollY = Math.round(se.scrollTop || window.scrollY || 0);
      const clientHeight = Math.round(window.innerHeight);
      const clientWidth = Math.round(window.innerWidth);
      const dpr = window.devicePixelRatio || 1;

      // 滚动范围必须用浏览器真实 scrollHeight，不能用「内容底边估算」——估算容易偏矮裁掉底部按钮
      const scrollHeight = Math.max(
        se.scrollHeight || 0,
        document.documentElement.scrollHeight || 0,
        document.body?.scrollHeight || 0,
        clientHeight
      );
      const maxScroll = Math.max(0, scrollHeight - clientHeight);

      // 内容底边仅用于展示提示，不参与截断
      let contentBottom = 0;
      const bump = (el) => {
        if (!(el instanceof Element)) return;
        const r = el.getBoundingClientRect();
        if (!r || r.height <= 0) return;
        contentBottom = Math.max(contentBottom, r.bottom + scrollY);
      };
      bump(document.body);
      bump(document.querySelector(".app-shell"));
      document.querySelectorAll(".bottom-actions, .bottom-toolbar, .tab-content.active").forEach(bump);

      return {
        scrollY,
        maxScroll,
        scrollHeight,
        contentBottom: Math.ceil(contentBottom),
        clientHeight,
        clientWidth,
        dpr,
        title: document.title || "screenshot",
      };
    },
  });
  return result;
}

async function refreshViewportInfo() {
  try {
    const tab = await getTargetTab();
    if (captureMode === "container") {
      viewportEl.classList.remove("warn");
      viewportEl.textContent = "容器模式：点「点选并截」后，到目标页点击纵向滚动区域";
      return;
    }
    const m = await readPageMetrics(tab.id);
    viewportEl.classList.remove("warn");
    viewportEl.textContent = `${Math.round(m.clientWidth)}×${Math.round(m.clientHeight)} · 可滚 ${Math.round(m.maxScroll)} · 高 ${Math.round(m.scrollHeight)}`;
  } catch (err) {
    viewportEl.classList.add("warn");
    viewportEl.textContent = String(err?.message || err);
  }
}

async function scrollToY(tabId, y) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (top) => {
      const se = document.scrollingElement || document.documentElement;
      const target = Math.max(0, Math.round(top));
      se.scrollTop = target;
      window.scrollTo(0, target);
      return Math.round(se.scrollTop || window.scrollY || 0);
    },
    args: [y],
  });
  return result;
}

async function settlePage(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      try {
        const x = Math.floor(window.innerWidth / 2);
        const y = Math.floor(window.innerHeight / 2);
        const el = document.elementFromPoint(x, y) || document.body;
        el.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true, clientX: x, clientY: y, view: window })
        );
        el.dispatchEvent(
          new MouseEvent("mouseup", { bubbles: true, clientX: x, clientY: y, view: window })
        );
      } catch (_) {}
    },
  });
}

/** 把 CSS 矩形裁到可视视口内，避免容器 max-width 超出窗口时裁切错位 */
function clipRectToViewport(rect, vw, vh) {
  const viewportW = Math.max(1, Number(vw) || Number(rect?.viewportW) || 1);
  const viewportH = Math.max(1, Number(vh) || Number(rect?.viewportH) || 1);
  const left0 = Number(rect?.left) || 0;
  const top0 = Number(rect?.top) || 0;
  const right0 = left0 + Math.max(0, Number(rect?.width) || 0);
  const bottom0 = top0 + Math.max(0, Number(rect?.height) || 0);
  const left = Math.max(0, Math.min(viewportW, left0));
  const top = Math.max(0, Math.min(viewportH, top0));
  const right = Math.max(left + 1, Math.min(viewportW, right0));
  const bottom = Math.max(top + 1, Math.min(viewportH, bottom0));
  return {
    left,
    top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
    viewportW,
    viewportH,
  };
}

/** 截图期间准备页面。容器模式只藏滚动条/浮层，不解开 overflow（否则目标框滚不动）。 */
async function preparePageForCapture(tabId, enable, mode = "page") {
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (on, captureModeIn) => {
      const ID = "__scrollshot_unlock_style__";
      const FLAG = "__scrollshot_unlock_on__";
      const restoreHidden = (key) => {
        const hidden = window[key] || [];
        for (const [el, v, p] of hidden) {
          if (!el?.isConnected) continue;
          if (v) el.style.setProperty("visibility", v, p);
          else el.style.removeProperty("visibility");
        }
        delete window[key];
      };
      if (on) {
        if (document.getElementById(ID)) return;
        const style = document.createElement("style");
        style.id = ID;
        const hideBars = `
          html::-webkit-scrollbar,
          body::-webkit-scrollbar,
          *::-webkit-scrollbar {
            width: 0 !important;
            height: 0 !important;
            display: none !important;
            background: transparent !important;
          }
          * {
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          [class*="membership"][style*="fixed"],
          .membership-fab,
          .mp-fab,
          button[style*="position: fixed"],
          div[style*="position: fixed"][style*="bottom"] {
            visibility: hidden !important;
          }
          .pigment-modal:not(.active),
          .backdrop,
          .share-result-overlay:not(.active),
          .picker-overlay:not(.active),
          .about-overlay:not(.active),
          .gamut-popover {
            visibility: hidden !important;
            box-shadow: none !important;
            opacity: 0 !important;
            pointer-events: none !important;
          }
          [data-scrollshot-pick="1"] {
            outline: none !important;
          }
        `;
        const unlockPage =
          captureModeIn === "container"
            ? ""
            : `
          html, body {
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
            min-height: 0 !important;
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
          }
          .app-shell {
            height: auto !important;
            max-height: none !important;
            min-height: 0 !important;
            overflow: visible !important;
          }
          .tab-content, .tab-content.active {
            overflow: visible !important;
            height: auto !important;
            max-height: none !important;
          }
        `;
        style.textContent = unlockPage + hideBars;
        document.documentElement.appendChild(style);
        const hidden = [];
        document.querySelectorAll("body *").forEach((el) => {
          if (!(el instanceof HTMLElement)) return;
          const st = getComputedStyle(el);
          if (st.position !== "fixed" && st.position !== "sticky") return;
          if (st.display === "none" || st.visibility === "hidden") return;
          const r = el.getBoundingClientRect();
          if (r.width > window.innerWidth * 0.6 || r.height > window.innerHeight * 0.35) return;
          hidden.push([el, el.style.getPropertyValue("visibility"), el.style.getPropertyPriority("visibility")]);
          el.style.setProperty("visibility", "hidden", "important");
        });
        window.__scrollshot_hidden_fixed__ = hidden;

        // 容器模式：藏课表顶栏/筛选条与遮住容器的浮层，避免滚拼时反复入画
        if (captureModeIn === "container") {
          const pick = document.querySelector('[data-scrollshot-pick="1"]');
          const chromeHidden = [];
          const hideChrome = (el) => {
            if (!(el instanceof HTMLElement)) return;
            if (pick && (el === pick || el.contains(pick) || pick.contains(el))) return;
            chromeHidden.push([
              el,
              el.style.getPropertyValue("visibility"),
              el.style.getPropertyPriority("visibility"),
            ]);
            el.style.setProperty("visibility", "hidden", "important");
          };
          document
            .querySelectorAll(".modal-header, #scene-tabbar, #scene-subtabbar, #main-panel, .control-panel")
            .forEach(hideChrome);
          if (pick) {
            let sib = pick.previousElementSibling;
            while (sib) {
              hideChrome(sib);
              sib = sib.previousElementSibling;
            }
            const pr = pick.getBoundingClientRect();
            document.querySelectorAll("body *").forEach((el) => {
              if (!(el instanceof HTMLElement)) return;
              if (pick.contains(el) || el.contains(pick)) return;
              const st = getComputedStyle(el);
              if (st.position !== "fixed" && st.position !== "sticky") return;
              if (st.display === "none" || st.visibility === "hidden") return;
              const r = el.getBoundingClientRect();
              if (r.width < 8 || r.height < 8) return;
              const hit = !(r.right < pr.left || r.left > pr.right || r.bottom < pr.top || r.top > pr.bottom);
              if (hit) hideChrome(el);
            });
          }
          window.__scrollshot_hidden_chrome__ = chromeHidden;
        }

        window[FLAG] = true;
        window.dispatchEvent(new Event("resize"));
      } else {
        document.getElementById(ID)?.remove();
        restoreHidden("__scrollshot_hidden_fixed__");
        restoreHidden("__scrollshot_hidden_chrome__");
        delete window[FLAG];
        window.dispatchEvent(new Event("resize"));
      }
    },
    args: [enable, mode === "container" ? "container" : "page"],
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("截图像加载失败"));
    img.src = dataUrl;
  });
}

function imageToCanvas(img) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d", { willReadFrequently: true, alpha: false });
  // 截图像素原样拷贝，避免浏览器默认平滑把文字抹糊
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  return c;
}

/**
 * 以「滚动距离」算几何重叠为主，像素匹配只在附近微调。
 * - 大片浅色区只采中路容易误匹配；改为左/中/右多带采样（修 175% 下左侧半个眼睛图标）
 * - 严禁把重叠抬得比几何值高太多，否则会漏内容
 */
function refineOverlapPx(prevCanvas, currCanvas, geometricOv) {
  const w = Math.min(prevCanvas.width, currCanvas.width);
  const prevCtx = prevCanvas.getContext("2d", { willReadFrequently: true });
  const currCtx = currCanvas.getContext("2d", { willReadFrequently: true });
  const maxAllowed = Math.min(
    Math.floor(prevCanvas.height * 0.92),
    Math.floor(currCanvas.height * 0.92)
  );
  let center = Math.round(geometricOv);
  center = Math.max(0, Math.min(maxAllowed, center));

  // 允许略减重叠（多留内容）；严禁大幅增加重叠（会漏成半个图标）
  const slackDown = Math.max(20, Math.floor(currCanvas.height * 0.04));
  const slackUp = Math.max(6, Math.floor(currCanvas.height * 0.012));
  const lo = Math.max(0, center - slackDown);
  const hi = Math.min(maxAllowed, center + slackUp);
  if (hi <= lo) return center;

  const sampleW = Math.min(120, Math.max(48, Math.floor(w * 0.18)));
  const xBands = [
    Math.max(0, Math.floor(w * 0.06)),
    Math.max(0, Math.floor((w - sampleW) / 2)),
    Math.max(0, Math.min(w - sampleW, Math.floor(w * 0.72))),
  ];
  let best = center;
  let bestScore = Infinity;
  const step = Math.max(1, Math.floor((hi - lo) / 48));
  const bandH = Math.min(80, Math.max(24, Math.floor(currCanvas.height * 0.06)));

  for (let ov = lo; ov <= hi; ov += step) {
    if (ov < 1) continue;
    if (ov >= prevCanvas.height || ov >= currCanvas.height) continue;
    const h = Math.min(ov, bandH);
    let diff = 0;
    const stride = 12;
    for (const x0 of xBands) {
      const prevData = prevCtx.getImageData(x0, prevCanvas.height - ov, sampleW, h).data;
      const currData = currCtx.getImageData(x0, 0, sampleW, h).data;
      for (let i = 0; i < prevData.length; i += 4 * stride) {
        diff +=
          Math.abs(prevData[i] - currData[i]) +
          Math.abs(prevData[i + 1] - currData[i + 1]) +
          Math.abs(prevData[i + 2] - currData[i + 2]);
      }
    }
    // 比几何重叠更大时加罚，抑制「多裁当前帧 → 漏内容」
    if (ov > center) {
      diff += (ov - center) * 40;
    }
    if (diff < bestScore) {
      bestScore = diff;
      best = ov;
    }
  }

  // 浅色面板上分数几乎拉不开时，信几何重叠
  if (!Number.isFinite(bestScore) || bestScore > 1e12) return center;
  return best;
}

/** 只裁掉末尾大块纯白；有深色像素（按钮）立刻停，避免裁掉底部按钮 */
function trimBottomWhite(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  if (h < 80) return canvas;

  const nearWhite = 250;
  const rowStride = Math.max(1, Math.floor(w / 60));
  let whiteRun = 0;
  let cutAt = h;

  for (let y = h - 1; y >= Math.floor(h * 0.55); y--) {
    const row = ctx.getImageData(0, y, w, 1).data;
    let hasInk = false;
    for (let x = 0; x < w; x += rowStride) {
      const i = x * 4;
      // 稍严：略灰也算有内容，防止裁掉浅色底上的控件区
      if (row[i] < nearWhite || row[i + 1] < nearWhite || row[i + 2] < nearWhite) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      cutAt = y + 1;
      break;
    }
    whiteRun += 1;
  }

  // 至少连续 48px 白才裁，且最多裁掉 25%
  if (whiteRun < 48) return canvas;
  const keepH = Math.min(h, cutAt + 6);
  if (keepH >= h - 8) return canvas;
  if (h - keepH > h * 0.25) return canvas;

  const out = document.createElement("canvas");
  out.width = w;
  out.height = keepH;
  const tctx = out.getContext("2d", { alpha: false });
  tctx.imageSmoothingEnabled = false;
  tctx.drawImage(canvas, 0, 0);
  return out;
}

async function stitchByOverlap(frames, approxDpr) {
  if (!frames.length) throw new Error("没有截到任何画面");

  const canvases = frames.map((f) => imageToCanvas(f.img));
  const outW = canvases[0].width;
  const slices = [{ canvas: canvases[0], srcY: 0, h: canvases[0].height }];

  for (let i = 1; i < canvases.length; i++) {
    const prev = canvases[i - 1];
    const curr = canvases[i];
    const dyCss = Math.max(0, frames[i].y - frames[i - 1].y);
    const newPx = Math.max(1, Math.round(dyCss * approxDpr));
    // 几何重叠：本帧高度 − 相对上一帧滚过的像素
    let geometricOv = curr.height - newPx;
    geometricOv = Math.max(0, Math.min(curr.height - 1, geometricOv));
    const ov = refineOverlapPx(prev, curr, geometricOv);
    const drawH = curr.height - ov;
    if (drawH > 0) slices.push({ canvas: curr, srcY: ov, h: drawH });
  }

  const totalH = slices.reduce((s, p) => s + p.h, 0);
  const out = document.createElement("canvas");
  out.width = outW;
  out.height = Math.max(1, totalH);
  const ctx = out.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);

  let writeY = 0;
  for (const sl of slices) {
    ctx.drawImage(sl.canvas, 0, sl.srcY, outW, sl.h, 0, writeY, outW, sl.h);
    writeY += sl.h;
  }

  const trimmed = trimBottomWhite(out);
  const fmt = currentExportFormat();
  const blob = await encodeCanvasBlob(trimmed, fmt);
  return { blob, canvas: trimmed, height: trimmed.height, width: trimmed.width, format: fmt };
}

function encodeCanvasBlob(canvas, fmt = currentExportFormat()) {
  return new Promise((resolve, reject) => {
    if (fmt === "jpg") {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("生成 JPG 失败"))),
        "image/jpeg",
        JPG_QUALITY
      );
      return;
    }
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("生成 PNG 失败"))),
      "image/png"
    );
  });
}

/** 默认文件名：时分秒 + 当前格式后缀 */
function defaultSaveFilename() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}${mm}${ss}${extForFormat()}`;
}

/** FS 直写兜底（Chrome 写出常带 MotW；优先走 write-server） */
async function writeImageBlobToFileHandle(blob, fileHandle, filename) {
  const buf = await blob.arrayBuffer();
  const u8 = new Uint8Array(buf);
  assertImageMagic(u8, filename || fileHandle?.name || "");
  const writable = await fileHandle.createWritable({ keepExistingData: false });
  try {
    await writable.write(u8);
  } finally {
    await writable.close();
  }
}

async function downloadBlobFallback(blob, filename) {
  // 仅兜底：downloads 会带「来自网络」标记，资源管理器可能无法预览
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename, saveAs: true });
    return { mode: "saveAs" };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

/** 测量仍占位的滚动条槽（CSS 隐藏后应为 0；残留则用于裁像素） */
async function measureScrollbarGutters(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const dpr = window.devicePixelRatio || 1;
      let sbW = 0;
      let sbH = 0;
      const se = document.scrollingElement || document.documentElement;
      sbW = Math.max(sbW, window.innerWidth - se.clientWidth);
      sbH = Math.max(sbH, window.innerHeight - se.clientHeight);
      const nodes = [
        document.documentElement,
        document.body,
        ...document.querySelectorAll(".app-shell, .tab-content, main, #root, #app, .page, .content"),
      ];
      for (const el of nodes) {
        if (!(el instanceof HTMLElement)) continue;
        try {
          sbW = Math.max(sbW, el.offsetWidth - el.clientWidth);
          sbH = Math.max(sbH, el.offsetHeight - el.clientHeight);
        } catch (_) {}
      }
      sbW = Math.min(40, Math.max(0, Math.round(sbW)));
      sbH = Math.min(40, Math.max(0, Math.round(sbH)));
      return {
        sbW,
        sbH,
        dpr,
        cropRightPx: Math.min(80, Math.round(sbW * dpr)),
        cropBottomPx: Math.min(80, Math.round(sbH * dpr)),
      };
    },
  });
  return (
    result || {
      sbW: 0,
      sbH: 0,
      dpr: 1,
      cropRightPx: 0,
      cropBottomPx: 0,
    }
  );
}

/** 裁掉右侧/底边滚动条像素（设备像素） */
function cropScrollbarGutters(img, cropRightPx, cropBottomPx) {
  const cr = Math.max(0, Math.min(Number(cropRightPx) || 0, img.width - 16));
  const cb = Math.max(0, Math.min(Number(cropBottomPx) || 0, img.height - 16));
  if (!cr && !cb) return img;
  const c = document.createElement("canvas");
  c.width = Math.max(1, img.width - cr);
  c.height = Math.max(1, img.height - cb);
  const ctx = c.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

function cropImageToCssRect(img, rect, dprHint) {
  if (!img || !rect) return img;
  const clipped = clipRectToViewport(rect, rect.viewportW, rect.viewportH);
  const dpr =
    Number(dprHint) > 0
      ? Number(dprHint)
      : Math.max(
          img.width / Math.max(1, clipped.viewportW),
          img.height / Math.max(1, clipped.viewportH),
          0.5
        );
  let x = Math.round(Number(clipped.left) * dpr);
  let y = Math.round(Number(clipped.top) * dpr);
  let w = Math.round(Number(clipped.width) * dpr);
  let h = Math.round(Number(clipped.height) * dpr);
  x = Math.max(0, Math.min(img.width - 1, x));
  y = Math.max(0, Math.min(img.height - 1, y));
  w = Math.max(1, Math.min(img.width - x, w));
  h = Math.max(1, Math.min(img.height - y, h));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  return c;
}

async function captureOne(tabId, gutterCrop = null, cssRect = null, dprHint = 0) {
  // 必须截目标页所在窗口的当前标签；不能截面板窗口
  const tab = await chrome.tabs.get(tabId);
  if (!tab?.windowId) throw new Error("无法定位目标窗口");
  await chrome.tabs.update(tabId, { active: true });
  try {
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch (_) {}
  await sleep(80);
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  let img = await loadImage(dataUrl);
  if (cssRect) {
    // 用「截图瞬间」的视口校准 DPR，避免点选时缩错过窗导致 viewport 与截图像素对不上
    let liveVw = Number(cssRect.viewportW) || 0;
    let liveVh = Number(cssRect.viewportH) || 0;
    try {
      const [{ result: live }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => ({ w: window.innerWidth, h: window.innerHeight }),
      });
      if (live?.w > 0) liveVw = live.w;
      if (live?.h > 0) liveVh = live.h;
    } catch (_) {}
    const rect = {
      ...cssRect,
      viewportW: liveVw || cssRect.viewportW,
      viewportH: liveVh || cssRect.viewportH,
    };
    const dpr =
      dprHint > 0
        ? dprHint
        : Math.max(
            img.width / Math.max(1, Number(rect.viewportW) || img.width),
            img.height / Math.max(1, Number(rect.viewportH) || img.height),
            0.5
          );
    img = cropImageToCssRect(img, rect, dpr);
  }
  if (!gutterCrop) return img;
  return cropScrollbarGutters(img, gutterCrop.cropRightPx, gutterCrop.cropBottomPx);
}

/** 在目标页点选纵向可滚容器；全屏蒙层 + elementFromPoint，避免页面抢点击导致「点不了」 */
async function pickScrollContainer(tabId) {
  setStatus("请看浏览器大窗口：点击要截的纵向滚动区域（Esc 或面板「取消」可退出）");
  await chrome.tabs.update(tabId, { active: true });
  try {
    const t = await chrome.tabs.get(tabId);
    if (t?.windowId) await chrome.windows.update(t.windowId, { focused: true });
  } catch (_) {}
  /* 仅收矮 popup 面板窗，绝不改目标页所在普通窗口（否则布局变窄/裁切错） */
  try {
    const me = await chrome.windows.getCurrent();
    if (me?.id && me.type === "popup") {
      await chrome.windows.update(me.id, { height: 160, focused: false });
    } else if (me?.id) {
      await chrome.windows.update(me.id, { focused: false });
    }
  } catch (_) {}

  const pollCancel = setInterval(() => {
    if (!cancelled) return;
    chrome.scripting
      .executeScript({
        target: { tabId },
        func: () => {
          window.__scrollshot_pick_cancel__ = true;
        },
      })
      .catch(() => {});
  }, 200);

  try {
    const injected = await chrome.scripting.executeScript({
      target: { tabId },
      func: () =>
        new Promise((resolve) => {
          const STYLE_ID = "__scrollshot_pick_style__";
          const TIP_ID = "__scrollshot_pick_tip__";
          const OVER_ID = "__scrollshot_pick_overlay__";
          const cleanPrev = () => {
            document.getElementById(STYLE_ID)?.remove();
            document.getElementById(TIP_ID)?.remove();
            document.getElementById(OVER_ID)?.remove();
            document.querySelectorAll("[data-scrollshot-pick],[data-scrollshot-hover]").forEach((el) => {
              el.removeAttribute("data-scrollshot-pick");
              el.removeAttribute("data-scrollshot-hover");
            });
          };
          cleanPrev();
          window.__scrollshot_pick_cancel__ = false;

          const style = document.createElement("style");
          style.id = STYLE_ID;
          style.textContent = `
            [data-scrollshot-hover="1"] {
              outline: 2px dashed rgba(143,175,122,0.95) !important;
              outline-offset: -2px !important;
            }
            [data-scrollshot-pick="1"] {
              outline: 3px solid rgba(143,175,122,0.95) !important;
              outline-offset: -3px !important;
            }
            #${OVER_ID} {
              position: fixed; inset: 0; z-index: 2147483645;
              cursor: crosshair; background: rgba(8,12,10,0.12);
            }
            #${TIP_ID} {
              position: fixed; left: 50%; top: 12px; transform: translateX(-50%);
              z-index: 2147483646; padding: 8px 14px; border-radius: 999px;
              background: rgba(12,18,14,0.94); color: #f3f1ec; font: 13px/1.4 sans-serif;
              pointer-events: none; box-shadow: 0 8px 24px rgba(0,0,0,0.35);
              max-width: 90vw; text-align: center;
            }
          `;
          document.documentElement.appendChild(style);
          const tip = document.createElement("div");
          tip.id = TIP_ID;
          tip.textContent = "点选纵向滚动区域（绿框高亮）· Esc 取消";
          document.documentElement.appendChild(tip);
          const overlay = document.createElement("div");
          overlay.id = OVER_ID;
          document.documentElement.appendChild(overlay);

          const isScrollableY = (el) => {
            if (!(el instanceof Element)) return false;
            const st = getComputedStyle(el);
            const oy = st.overflowY;
            if (!(oy === "auto" || oy === "scroll" || oy === "overlay")) return false;
            return el.scrollHeight > el.clientHeight + 8 && el.clientHeight >= 48;
          };
          const findScrollable = (start) => {
            let n = start;
            while (n && n !== document.documentElement) {
              if (isScrollableY(n)) return n;
              n = n.parentElement;
            }
            return null;
          };
          const underPoint = (x, y) => {
            overlay.style.pointerEvents = "none";
            const el = document.elementFromPoint(x, y);
            overlay.style.pointerEvents = "auto";
            return el;
          };

          let hoverEl = null;
          const finish = (payload) => {
            clearInterval(tick);
            overlay.removeEventListener("mousemove", onMove);
            overlay.removeEventListener("click", onClick);
            document.removeEventListener("keydown", onKey, true);
            document.getElementById(STYLE_ID)?.remove();
            document.getElementById(TIP_ID)?.remove();
            document.getElementById(OVER_ID)?.remove();
            if (hoverEl) hoverEl.removeAttribute("data-scrollshot-hover");
            resolve(payload);
          };
          const onMove = (ev) => {
            const under = underPoint(ev.clientX, ev.clientY);
            const hit = findScrollable(under);
            if (hoverEl && hoverEl !== hit) hoverEl.removeAttribute("data-scrollshot-hover");
            hoverEl = hit;
            if (hoverEl) {
              hoverEl.setAttribute("data-scrollshot-hover", "1");
              tip.textContent = "可截：" + (hoverEl.id ? "#" + hoverEl.id : hoverEl.className ? String(hoverEl.className).split(/\s+/)[0] : hoverEl.tagName) + " · 单击确认 · Esc 取消";
            } else {
              tip.textContent = "移到带纵向滚动条的区域（需出现绿虚线）· Esc 取消";
            }
          };
          const onKey = (ev) => {
            if (ev.key === "Escape") {
              ev.preventDefault();
              ev.stopPropagation();
              cleanPrev();
              finish({ ok: false, reason: "cancel" });
            }
          };
          const onClick = (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const under = underPoint(ev.clientX, ev.clientY);
            const hit = findScrollable(under);
            if (!hit) {
              tip.textContent = "这里没有纵向滚动 · 请移到可滚区域再点（需绿虚线）";
              return;
            }
            document.querySelectorAll("[data-scrollshot-pick]").forEach((el) => {
              el.removeAttribute("data-scrollshot-pick");
            });
            hit.setAttribute("data-scrollshot-pick", "1");
            const r = hit.getBoundingClientRect();
            finish({
              ok: true,
              label: (hit.id ? "#" + hit.id : hit.className ? "." + String(hit.className).split(/\s+/)[0] : hit.tagName).slice(0, 48),
              clientHeight: Math.round(hit.clientHeight),
              clientWidth: Math.round(hit.clientWidth),
              scrollHeight: Math.round(hit.scrollHeight),
              maxScroll: Math.max(0, Math.round(hit.scrollHeight - hit.clientHeight)),
              scrollTop: Math.round(hit.scrollTop),
              rect: {
                left: r.left,
                top: r.top,
                width: r.width,
                height: r.height,
                viewportW: window.innerWidth,
                viewportH: window.innerHeight,
              },
            });
          };
          const tick = setInterval(() => {
            if (window.__scrollshot_pick_cancel__) {
              cleanPrev();
              finish({ ok: false, reason: "cancel" });
            }
          }, 200);
          overlay.addEventListener("mousemove", onMove);
          overlay.addEventListener("click", onClick);
          document.addEventListener("keydown", onKey, true);
        }),
    });
    const result = injected && injected[0] && injected[0].result;
    return result || { ok: false, reason: "empty" };
  } catch (err) {
    return { ok: false, reason: "inject", message: String(err?.message || err) };
  } finally {
    clearInterval(pollCancel);
    try {
      const me = await chrome.windows.getCurrent();
      if (me?.id) await chrome.windows.update(me.id, { focused: true });
      await fitPanelToContent();
    } catch (_) {}
  }
}

async function readContainerMetrics(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const el = document.querySelector('[data-scrollshot-pick="1"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        clientHeight: Math.round(el.clientHeight),
        clientWidth: Math.round(el.clientWidth),
        scrollHeight: Math.round(el.scrollHeight),
        maxScroll: Math.max(0, Math.round(el.scrollHeight - el.clientHeight)),
        scrollTop: Math.round(el.scrollTop),
        title: document.title || "screenshot",
        label: (el.id ? "#" + el.id : el.tagName).slice(0, 48),
        rect: {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          viewportW: window.innerWidth,
          viewportH: window.innerHeight,
        },
      };
    },
  });
  return result;
}

async function scrollContainerToY(tabId, y) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (top) => {
      const el = document.querySelector('[data-scrollshot-pick="1"]');
      if (!el) return -1;
      el.scrollTop = Math.max(0, Math.round(top));
      return Math.round(el.scrollTop);
    },
    args: [y],
  });
  return result;
}

async function clearContainerPick(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        document.querySelectorAll("[data-scrollshot-pick],[data-scrollshot-hover]").forEach((el) => {
          el.removeAttribute("data-scrollshot-pick");
          el.removeAttribute("data-scrollshot-hover");
        });
        document.getElementById("__scrollshot_pick_style__")?.remove();
        document.getElementById("__scrollshot_pick_tip__")?.remove();
        window.__scrollshot_pick_cancel__ = true;
      },
    });
  } catch (_) {}
}

function framesAlmostSame(a, b) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return false;
  const ca = imageToCanvas(a);
  const cb = imageToCanvas(b);
  const ctxA = ca.getContext("2d", { willReadFrequently: true });
  const ctxB = cb.getContext("2d", { willReadFrequently: true });
  const y0 = Math.floor(a.height * 0.35);
  const h = Math.min(32, a.height - y0);
  const da = ctxA.getImageData(0, y0, a.width, h).data;
  const db = ctxB.getImageData(0, y0, b.width, h).data;
  let diff = 0;
  const step = 24;
  for (let i = 0; i < da.length; i += 4 * step) {
    diff += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
  }
  const samples = Math.ceil(da.length / (4 * step));
  return diff / samples < 8;
}

async function captureLoopContainer(tabId, waitMs, firstWaitMs) {
  setStatus("准备容器截取（藏滚动条）…");
  await preparePageForCapture(tabId, true, "container");
  await scrollContainerToY(tabId, 0);
  await sleep(Math.max(waitMs, firstWaitMs));

  let metrics = await readContainerMetrics(tabId);
  if (!metrics) throw new Error("找不到已点选的滚动容器，请重试");
  let { maxScroll, clientHeight, clientWidth, title, scrollHeight, rect, label } = metrics;
  if (!clientHeight || !rect) throw new Error("无法读取容器尺寸");

  await sleep(80);
  metrics = (await readContainerMetrics(tabId)) || metrics;
  maxScroll = Math.max(maxScroll, metrics.maxScroll);
  scrollHeight = Math.max(scrollHeight, metrics.scrollHeight);
  clientHeight = metrics.clientHeight || clientHeight;
  clientWidth = metrics.clientWidth || clientWidth;
  rect = metrics.rect || rect;

  // 先按当前视口裁可见交集，再截第一帧
  let liveVp = { w: Number(rect.viewportW) || 0, h: Number(rect.viewportH) || 0 };
  try {
    const [{ result: vp }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => ({ w: window.innerWidth, h: window.innerHeight }),
    });
    if (vp?.w > 0) liveVp = vp;
  } catch (_) {}
  rect = clipRectToViewport(
    { ...rect, viewportW: liveVp.w || rect.viewportW, viewportH: liveVp.h || rect.viewportH },
    liveVp.w || rect.viewportW,
    liveVp.h || rect.viewportH
  );

  const firstFull = await captureOne(tabId, null, null, 0);
  const dprW = firstFull.width / Math.max(1, Number(rect.viewportW) || firstFull.width);
  const dprH = firstFull.height / Math.max(1, Number(rect.viewportH) || firstFull.height);
  const dpr = Math.max(0.5, (dprW + dprH) / 2);
  const firstImg = cropImageToCssRect(firstFull, rect, dpr);
  // 拼接用 DPR 以「裁后图 / 裁切 CSS 宽」为准，避免整页 DPR 与容器裁切不一致
  const stitchDpr = Math.max(0.5, firstImg.width / Math.max(1, Number(rect.width) || firstImg.width));

  let pageZoom = 1;
  try {
    pageZoom = await chrome.tabs.getZoom(tabId);
  } catch (_) {
    pageZoom = 1;
  }
  const zoomBoost = pageZoom > 1.2 ? 1.35 : 1;
  const overlapCss = Math.min(
    Math.floor(clientHeight * 0.28),
    Math.max(48, Math.floor(clientHeight * 0.14 * zoomBoost))
  );
  const step = Math.max(16, clientHeight - overlapCss);
  const totalSteps = Math.max(1, Math.ceil(maxScroll / step) + 2);
  const settleExtra = pageZoom > 1.15 ? 120 : 0;

  progressEl.hidden = false;
  progressEl.max = totalSteps;
  progressEl.value = 1;

  const parts = [{ img: firstImg, y: 0 }];
  setStatus(`容器截取 1/${totalSteps}… ${label || ""} · 可滚 ${maxScroll}px`);

  const snapRect = async () => {
    const m = await readContainerMetrics(tabId);
    const raw = m?.rect || rect;
    return clipRectToViewport(raw, raw.viewportW, raw.viewportH);
  };

  if (maxScroll <= 1) {
    setStatus("拼接中…");
    const stitched = await stitchByOverlap(parts, stitchDpr);
    return {
      blob: stitched.blob,
      canvas: stitched.canvas,
      title,
      scrollHeight,
      clientHeight,
      clientWidth,
      dpr: stitchDpr,
      frames: 1,
      width: stitched.width,
      outH: stitched.height,
    };
  }

  if (maxScroll < clientHeight * 0.55) {
    const bottomY = await scrollContainerToY(tabId, maxScroll + 40);
    await sleep(waitMs + settleExtra);
    const r2 = await snapRect();
    const img = await captureOne(tabId, null, r2, dpr);
    if (bottomY > 2 && !framesAlmostSame(parts[0].img, img)) {
      parts.push({ img, y: bottomY });
    }
  } else {
    let y = 0;
    let stepIndex = 1;
    let stuck = 0;
    while (y < maxScroll - 1) {
      if (cancelled) throw new Error("已取消");
      const target = Math.min(maxScroll, y + step);
      const actualY = await scrollContainerToY(tabId, target);
      await sleep(waitMs + settleExtra);
      if (actualY < 0) throw new Error("容器在滚动中丢失，请重试");
      if (actualY <= y + 1) {
        stuck += 1;
        if (stuck >= 2) break;
        const bottomY = await scrollContainerToY(tabId, maxScroll + 40);
        await sleep(waitMs + settleExtra);
        if (bottomY <= y + 1) break;
        const r2 = await snapRect();
        const img = await captureOne(tabId, null, r2, dpr);
        if (!framesAlmostSame(parts[parts.length - 1].img, img)) {
          parts.push({ img, y: bottomY });
        }
        break;
      }
      stuck = 0;
      const r2 = await snapRect();
      const img = await captureOne(tabId, null, r2, dpr);
      parts.push({ img, y: actualY });
      y = actualY;
      stepIndex += 1;
      progressEl.value = Math.min(stepIndex, totalSteps);
      setStatus(`容器截取 ${stepIndex}/${totalSteps}…（y=${actualY}/${maxScroll}）`);
      if (actualY >= maxScroll - 1) break;
      if (stepIndex > totalSteps + 6) break;
    }

    const bottomY = await scrollContainerToY(tabId, maxScroll + 80);
    await sleep(waitMs + settleExtra);
    if (bottomY >= parts[parts.length - 1].y + 2) {
      const r2 = await snapRect();
      const img = await captureOne(tabId, null, r2, dpr);
      if (!framesAlmostSame(parts[parts.length - 1].img, img)) {
        parts.push({ img, y: bottomY });
      }
    } else if (parts.length === 1 && maxScroll > 1) {
      const r2 = await snapRect();
      const img = await captureOne(tabId, null, r2, dpr);
      parts.push({ img, y: bottomY });
    }
  }

  setStatus("拼接中…");
  const stitched = await stitchByOverlap(parts, stitchDpr);
  return {
    blob: stitched.blob,
    canvas: stitched.canvas,
    title,
    scrollHeight,
    clientHeight,
    clientWidth,
    dpr: stitchDpr,
    frames: parts.length,
    width: stitched.width,
    outH: stitched.height,
  };
}

async function captureLoop(tabId, waitMs, firstWaitMs) {
  setStatus("准备页面（藏滚动条、解开裁切）…");
  await preparePageForCapture(tabId, true, "page");
  await scrollToY(tabId, 0);
  await settlePage(tabId);
  await sleep(Math.max(waitMs, firstWaitMs));

  // 隐藏后再量：若仍有槽位则按设备像素裁掉，防止拼进长图
  const gutterCrop = await measureScrollbarGutters(tabId);

  const metrics = await readPageMetrics(tabId);
  let { maxScroll, clientHeight, clientWidth, title, scrollHeight } = metrics;
  if (!clientHeight) throw new Error("无法读取页面高度");

  // 再量一次：解开 overflow 后高度常会变准
  await sleep(100);
  const again = await readPageMetrics(tabId);
  maxScroll = Math.max(maxScroll, again.maxScroll);
  scrollHeight = Math.max(scrollHeight, again.scrollHeight);
  clientHeight = again.clientHeight || clientHeight;
  clientWidth = again.clientWidth || clientWidth;

  const firstImg = await captureOne(tabId, gutterCrop);
  // 宽高双向估 DPR，减少 125%/150%/175% 缩放时单用宽度导致的步长误差
  const dprW = firstImg.width / Math.max(1, clientWidth);
  const dprH = firstImg.height / Math.max(1, clientHeight);
  const dpr = Math.max(0.5, (dprW + dprH) / 2);
  // 高缩放下需要更大重叠吸收 scrollTop 取整误差；过小重叠会出现半个图标
  let pageZoom = 1;
  try {
    pageZoom = await chrome.tabs.getZoom(tabId);
  } catch (_) {
    pageZoom = 1;
  }
  const zoomBoost = pageZoom > 1.2 ? 1.35 : 1;
  const overlapCss = Math.min(
    Math.floor(clientHeight * 0.28),
    Math.max(72, Math.floor(clientHeight * 0.14 * zoomBoost))
  );
  const step = Math.max(20, clientHeight - overlapCss);
  const totalSteps = Math.max(1, Math.ceil(maxScroll / step) + 2);
  // 缩放页多等一拍，避免滚完未绘稳就截
  const settleExtra = pageZoom > 1.15 ? 120 : 0;

  progressEl.hidden = false;
  progressEl.max = totalSteps;
  progressEl.value = 1;

  const parts = [{ img: firstImg, y: 0 }];
  setStatus(`截取中 1/${totalSteps}…（可滚 ${maxScroll}px）`);

  if (maxScroll <= 1) {
    const forced = await scrollToY(tabId, clientHeight);
    if (forced > 2) {
      maxScroll = Math.max(maxScroll, forced);
    } else {
      setStatus("拼接中…");
      const stitched = await stitchByOverlap(parts, dpr);
      return {
        blob: stitched.blob,
        canvas: stitched.canvas,
        title,
        scrollHeight,
        clientHeight,
        clientWidth,
        dpr,
        frames: 1,
        width: stitched.width,
        outH: stitched.height,
      };
    }
  }

  // 短页（只多出不到半屏）：只拍顶+底两帧，避免中间帧导致控件重复
  if (maxScroll < clientHeight * 0.55) {
    const bottomY = await scrollToY(tabId, maxScroll + 80);
    await sleep(waitMs + settleExtra);
    const img = await captureOne(tabId, gutterCrop);
    if (bottomY > 2 && !framesAlmostSame(parts[0].img, img)) {
      parts.push({ img, y: bottomY });
      setStatus("截取中 短页贴底…");
    }
  } else {
    let y = 0;
    let stepIndex = 1;
    let stuck = 0;

    while (y < maxScroll - 1) {
      if (cancelled) throw new Error("已取消");

      const target = Math.min(maxScroll, y + step);
      const actualY = await scrollToY(tabId, target);
      await sleep(waitMs + settleExtra);

      if (actualY <= y + 1) {
        stuck += 1;
        if (stuck >= 2) break;
        const bottomY = await scrollToY(tabId, maxScroll + 50);
        await sleep(waitMs + settleExtra);
        if (bottomY <= y + 1) break;
        const img = await captureOne(tabId, gutterCrop);
        if (!framesAlmostSame(parts[parts.length - 1].img, img)) {
          parts.push({ img, y: bottomY });
        }
        break;
      }
      stuck = 0;

      const img = await captureOne(tabId, gutterCrop);
      parts.push({ img, y: actualY });
      y = actualY;
      stepIndex += 1;
      progressEl.value = Math.min(stepIndex, totalSteps);
      setStatus(`截取中 ${stepIndex}/${totalSteps}…（y=${actualY}/${maxScroll}）`);

      if (actualY >= maxScroll - 1) break;
      if (stepIndex > totalSteps + 6) break;
    }

    const bottomY = await scrollToY(tabId, maxScroll + 100);
    await sleep(waitMs + settleExtra);
    if (bottomY >= parts[parts.length - 1].y + 2) {
      const img = await captureOne(tabId, gutterCrop);
      if (!framesAlmostSame(parts[parts.length - 1].img, img)) {
        parts.push({ img, y: bottomY });
        setStatus("截取中 贴底收尾…");
      }
    } else if (parts.length === 1 && maxScroll > 1) {
      const img = await captureOne(tabId, gutterCrop);
      parts.push({ img, y: bottomY });
    }
  }

  setStatus("拼接中…");
  const stitched = await stitchByOverlap(parts, dpr);
  return {
    blob: stitched.blob,
    canvas: stitched.canvas,
    title,
    scrollHeight,
    clientHeight,
    clientWidth,
    dpr,
    frames: parts.length,
    width: stitched.width,
    outH: stitched.height,
  };
}

async function cleanupPage(tabId) {
  try {
    await preparePageForCapture(tabId, false, captureMode);
  } catch (_) {}
  try {
    if (captureMode === "container") {
      await scrollContainerToY(tabId, 0);
      await clearContainerPick(tabId);
    } else {
      await scrollToY(tabId, 0);
    }
  } catch (_) {}
}

async function onStart() {
  cancelled = false;
  hideSaveBar();
  startBtn.disabled = true;
  refreshBtn.disabled = true;
  cancelBtn.hidden = false;
  progressEl.hidden = true;
  progressEl.value = 0;
  setStatus("准备中…");
  await fitPanelToContent();

  const waitSec = clampNum(waitSecEl.value, 0, 10, 3);
  const firstWaitSec = clampNum(firstWaitSecEl.value, 0, 10, 1.2);
  const waitMs = Math.round(waitSec * 1000);
  const firstWaitMs = Math.round(firstWaitSec * 1000);

  let saveDir = null;

  try {
    try {
      await persistSettings();
    } catch (_) {}

    const tab = await getTargetTab();
    activeTabId = tab.id;

    // 容器：先出点选蒙层（以前卡在系统选目录时，蒙层永远不出现，像「点了没反应」）
    if (captureMode === "container") {
      setStatus("请到目标大窗口：移到列表出现绿虚线，再单击确认");
      const picked = await pickScrollContainer(tab.id);
      if (!picked?.ok) {
        if (picked?.reason === "cancel" || cancelled) {
          setStatus("已取消点选。");
          return;
        }
        if (picked?.reason === "inject") {
          throw new Error("无法在目标页注入点选（请确认已打开 Solid 页并重载扩展）");
        }
        throw new Error(picked?.message || "未选中可滚容器（需绿虚线高亮后再点）");
      }
      if (cancelled) {
        setStatus("已取消。");
        return;
      }
      setStatus(`已选 ${picked.label || "容器"} · 可滚 ${picked.maxScroll}px，开始截取…`);
    }

    // 目录：有写入服务路径则跳过；绝不在点选前强弹系统文件夹窗
    try {
      saveDir = await ensureSaveDirInGesture();
    } catch (err) {
      if (err?.name === "AbortError") {
        setStatus("已取消。");
        return;
      }
      // 无目录不阻断截取
      console.warn(err);
    }

    const scale = normalizeCaptureScale(captureScale);
    const result = await withCaptureZoom(tab.id, scale, () =>
      captureMode === "container"
        ? captureLoopContainer(tab.id, waitMs, firstWaitMs)
        : captureLoop(tab.id, waitMs, firstWaitMs)
    );
    const filename = defaultSaveFilename();
    const outTip =
      result?.width && result?.outH
        ? `输出 ${result.width}×${result.outH}px` + (scale > 1 ? ` · ${scale}×` : "")
        : "";
    // 截完后再出保存条（可改名）。系统 showSaveFilePicker 此时会被手势拦截，故用目录直写 / 下载另存为。
    await showSaveBar(result.blob, saveDir || saveDirHandle, filename, result.canvas);
    if (outTip) {
      setStatus(
        pendingDir || saveDirHandle
          ? `截完了 · ${outTip} · 将保存到「${(pendingDir || saveDirHandle).name}」`
          : `截完了 · ${outTip}`
      );
    }
  } catch (err) {
    console.error(err);
    setStatus(String(err?.message || err), true);
  } finally {
    if (activeTabId) await cleanupPage(activeTabId);
    startBtn.disabled = false;
    refreshBtn.disabled = false;
    cancelBtn.hidden = true;
    activeTabId = null;
    await fitPanelToContent();
  }
}

cancelBtn.addEventListener("click", () => {
  cancelled = true;
  setStatus("正在取消…");
});
startBtn.addEventListener("click", () => onStart());
if (saveBtn) saveBtn.addEventListener("click", () => savePendingBlob());
if (saveNameEl) {
  saveNameEl.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      savePendingBlob();
    }
  });
}
if (changeDirBtn) changeDirBtn.addEventListener("click", (ev) => onChangeDirClick(ev));
if (saveChangeDirBtn) saveChangeDirBtn.addEventListener("click", (ev) => onChangeDirClick(ev));
refreshBtn.addEventListener("click", () => refreshViewportInfo());
waitSecEl.addEventListener("change", () => persistSettings());
firstWaitSecEl.addEventListener("change", () => persistSettings());
if (modePageBtn) {
  modePageBtn.addEventListener("click", () => {
    setCaptureMode("page").catch((err) => console.warn(err));
  });
}
if (modeBoxBtn) {
  modeBoxBtn.addEventListener("click", () => {
    setCaptureMode("container").catch((err) => console.warn(err));
  });
}
if (fmtPngBtn) {
  fmtPngBtn.addEventListener("click", () => {
    setExportFormat("png").catch((err) => console.warn(err));
  });
}
if (fmtJpgBtn) {
  fmtJpgBtn.addEventListener("click", () => {
    setExportFormat("jpg").catch((err) => console.warn(err));
  });
}
if (scale1Btn) {
  scale1Btn.addEventListener("click", () => {
    setCaptureScale(1).catch((err) => console.warn(err));
  });
}
if (scale15Btn) {
  scale15Btn.addEventListener("click", () => {
    setCaptureScale(1.5).catch((err) => console.warn(err));
  });
}
if (scale2Btn) {
  scale2Btn.addEventListener("click", () => {
    setCaptureScale(2).catch((err) => console.warn(err));
  });
}

(async () => {
  try {
    await loadSettings();
  } catch (err) {
    console.warn(err);
  }
  refreshViewportInfo();
  try {
    const helper = await ensureWriteHelperRunning();
    const got = await chrome.storage.local.get([STORAGE_KEYS.absDir]);
    const absDir = got[STORAGE_KEYS.absDir] || helper.absDir || "";
    setHelperLine(helper, absDir);
  } catch (_) {
    await refreshHelperLine();
  }
  await fitPanelToContent();
  setInterval(() => {
    refreshHelperLine().catch(() => {});
  }, 4000);
})();
