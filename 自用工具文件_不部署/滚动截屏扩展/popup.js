/**
 * 启动器：记住目标页 → 靠右打开紧凑面板 → 关闭自己
 */
(async () => {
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
  const height = 330;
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
