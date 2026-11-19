# 淘宝确认页 · 磁盘持久草稿

本目录由本地 `18080` 静态服务写入，**不部署上站**。

| 文件 / 目录 | 作用 | 是否进 Git |
|------|------|------|
| `tb-product-detail-slots.json` | **唯一权威最新稿**（每次保存覆写此文件） | **是**（每次 commit 由 pre-commit 自动加入） |
| `tb-product-detail-slots.prev.json` | 上一次覆写前的副本 | 否 |
| `history/tb-draft_*.json` | 版本历史（最多约 40 份） | 否 |
| `assets/` | **贴图原文件**（换图时写入；草稿 JSON 只记相对链接） | 否 |
| `README.md` | 本说明 | 是 |

## 存储规则（2026-11-19 起）

- **浏览器 localStorage 不再保存草稿正文**，避免旧浏览器稿回潮盖掉定稿。
- 打开确认页：只从磁盘最新稿加载。
- 点「保存草稿」：只写磁盘：
  1. 现稿备份为 `.prev.json`
  2. 再拷一份进 `history/`
  3. 覆写 `tb-product-detail-slots.json` 为最新版
- 未开 `18080` 时保存会失败并明确提示（不再假装“已存浏览器”）。

## Git 提交规则

- 仓库已配置 `.githooks/pre-commit`：`git commit` 时会自动 `git add` 最新的 `tb-product-detail-slots.json`。
- 永远是**同一个文件名**被更新提交，不会每次新建一份提交用草稿文件。
- `prev` / `history` / `assets` 仍忽略，避免仓库膨胀。
- 若草稿里仍大量内嵌 dataURL，单文件可能很大；换图请尽量走 `assets/` 链接。

本机若钩子未生效，执行一次：

```bash
git config core.hooksPath .githooks
```

## 怎么存图

- **推荐**：开着 `18080` 换图 → 原图进 `assets/`，槽位 `src` 为站内相对链接。
- API：
  - `GET/POST /__api/tb-product-detail-draft`（草稿 JSON）
  - `POST /__api/tb-product-detail-asset`（贴图文件，仅本机）
- 冒烟只用 `?slot=qa` → `tb-product-detail-slots.qa.json`，**禁止**写主稿。

## 注意

- 换机 / 归档：拷走 `tb-product-detail-slots.json` **以及** `assets/` 整夹；只拷 JSON 没有链接图。
- 「导出草稿」JSON 若含链接，同样依赖同机 `assets/`。
