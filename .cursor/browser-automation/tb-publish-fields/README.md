# 千牛发品 · 本地字段定稿（手绘工坊 + 约画）

## 怎么用（给站长）

1. 我们在聊天里按品讨论：要填哪些字段、填什么、依据是什么。  
2. Agent 把结论写进本目录 `{品id}.json` 的 `fields[]`（`value` / `status` / `basis`）。  
3. 你只拍板本地 JSON；**千牛草稿由脚本创建/续写**，默认只「保存草稿」、不上架。  
4. 详情切图仍以确认页为准；齐了以后脚本按区灌进详情（旺铺/文本路径以当时主路径为准）。

## 状态怎么懂

| status | 含义 |
|--------|------|
| `todo` | 还没定 |
| `proposed` | 有建议，等你说「用」 |
| `agreed` | 你已定，脚本才允许写 |
| `blocked` | 卡在价/图/类目等依赖 |

## 常用命令

```powershell
cd .cursor\browser-automation

# 看全部品字段完备度（不碰千牛）
npm run tb:qn-fields

# 单品干跑：打印将写哪些 agreed 字段
npm run tb:qn-orch -- --product=geo --dry-run

# 只读：附着已开的发品页，扫出当前可见字段清单（讨论用）
$env:TB_QN_CDP='http://127.0.0.1:9222'
npm run tb:qn-probe-fields

# 真写草稿（须显式 --apply；且字段多为 agreed）
node scripts/tb-qianniu-session.js   # 终端1，长开
$env:TB_QN_CDP='http://127.0.0.1:9222'
node scripts/tb-qianniu-draft-orchestrate.js --product=geo --apply
```

## 品 id

发品草稿（每品一份）：`geo` `port` `jie` `se` `mu` `vb` `vp` `pro` `custom` `customDep`  

Pro：**单草稿**，规格选三个月/一年/三年（`pro3m/1y/3y` 仅存档）。

主计划：`店铺落地_分步计划.md`  

**定稿网页**（推荐协作面）：`自用工具文件_不部署/设计方案确认/淘宝发品字段定稿.html`  
主图详情确认页顶栏 → **发品字段**。需 `npm run serve:repo`（18080）。
