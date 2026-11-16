# 淘宝确认页 · 磁盘持久草稿

本目录由本地 `18080` 静态服务写入，**不部署上站**。

| 文件 | 作用 |
|------|------|
| `tb-product-detail-slots.json` | 当前权威磁盘稿（点「保存草稿」覆写） |
| `tb-product-detail-slots.prev.json` | 上一次覆写前的副本 |
| `history/tb-draft_*.json` | 短历史（最多约 12 份） |

- 页面同时写浏览器 `localStorage`；打开时先比贴图丰富度（明显更瘦的一侧丢掉），再比 `updatedAt`。
- 冒烟只用 `?slot=qa` → `tb-product-detail-slots.qa.json`，**禁止**写主稿。
- 含贴图 dataURL，体积可能很大，**勿提交 git**。
- API：`GET/POST /__api/tb-product-detail-draft`（仅本机）。
