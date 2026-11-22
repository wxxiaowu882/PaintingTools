/**
 * 启动器：记住目标页 → 靠右打开紧凑面板 → 关闭自己
 * 点扩展图标时（用户手势内）尝试拉起本机写入服务——不是开机自启。
 */

/** 用户手势下唤起 scrollshot-write://（需已跑过一次「一点即启_注册协议.bat」） */
function wakeWriteHelperNow() {
  try {
    const a = document.createElement("a");
    a.href = "scrollshot-write://ensure";
    a.rel = "noopener";
    a.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(a);
    a.click();
    a.remove();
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
    }, 800);
  } catch (_) {}
}

(async () => {
  // 先在点击扩展图标的手势里拉服务，再开面板（面板里还会再 ensure 一次）
  wakeWriteHelperNow();

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id && tab.url && /^https?:/i.test(tab.url)) {
      await chrome.storage.session.set({ targetTabId: tab.id });
    }
  } catch (err) {
    console.warn("[滚动截屏] 记录目标标签失败", err);
  }

  const panelUrl = chrome.runtime.getURL("panel.html");
  // 初始高度盖住基础面板；截完出保存条后由 panel.js fitPanelToContent 再收紧/加高
  const width = 300;
  const height = 360;
  const gap = 16;
  const left = Math.max(0, Math.round((screen.availLeft || 0) + (screen.availWidth || 1280) - width - gap));
  const top = Math.max(0, Math.round((screen.availTop || 0) + 72));

  try {
    const wins = await chrome.windows.getAll({ populate: true });
    for (const w of wins) {
      for (const t of w.tabs || []) {
        if (t.url && (t.url === panelUrl || t.url.startsWith(panelUrl))) {
          await chrome.windows.update(w.id, {
            focused: true,
            left,
            top,
            width,
            height,
          });
          window.close();
          return;
        }
      }
    }
  } catch (_) {}

  await chrome.windows.create({
    url: panelUrl,
    type: "popup",
    width,
    height,
    left,
    top,
    focused: true,
  });
  window.close();
})();
