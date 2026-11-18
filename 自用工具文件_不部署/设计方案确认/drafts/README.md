# 淘宝确认页 · 磁盘持久草稿

本目录由本地 `18080` 静态服务写入，**不部署上站**。

| 文件 / 目录 | 作用 |
|------|------|
| `tb-product-detail-slots.json` | 当前权威磁盘稿（点「保存草稿」覆写） |
| `tb-product-detail-slots.prev.json` | 上一次覆写前的副本 |
| `history/tb-draft_*.json` | 短历史（最多约 12 份） |
| `assets/` | **贴图原文件**（换图时写入；草稿 JSON 只记相对链接） |

## 怎么存图（2026-11-16）

- **推荐**：开着 `18080` 换图 → 原图进 `assets/`，槽位 `src` 为站内相对链接（例如 `/自用工具文件_不部署/设计方案确认/drafts/assets/….jpg`）。  
  这样浏览器库只记路径，**不必手工压成小图**，大图也能做设计。  
- **回退**：服务没开时仍可能内嵌 dataURL（易顶满 localStorage）。  
- **保存**：浏览器库满时，只要磁盘写入成功，仍算保住稿（Toast 会说明）。  
- API：  
  - `GET/POST /__api/tb-product-detail-draft`（草稿 JSON）  
  - `POST /__api/tb-product-detail-asset`（贴图文件，仅本机）  
- 冒烟只用 `?slot=qa` → `tb-product-detail-slots.qa.json`，**禁止**写主稿。  
- `assets/` 与 JSON 均可能很大，**勿提交 git**（本目录除本 README 外已 ignore）。

## 注意

- 换机 / 归档：拷走 `tb-product-detail-slots.json` **以及** `assets/` 整夹；只拷 JSON 没有链接图。  
- 「导出草稿」JSON 若含链接，同样依赖同机 `assets/` 或相对路径仍可访问。  
- 打开时磁盘与浏览器比对：贴图数明显更少的一侧丢掉，再比 `updatedAt`。
