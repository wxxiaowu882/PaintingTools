chrome.runtime.onInstalled.addListener(() => {
  console.log("[滚动截屏] 1.5.3：点选蒙层不再被选目录挡住");
});

// 故意不写 chrome.runtime.onStartup：不要随浏览器/系统开机去拉写入服务。
