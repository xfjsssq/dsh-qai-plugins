# Q AI 小助手 DSH 插件 v0.3.0

面向 **DSH Desktop 0.3.0-rc.4**（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）。v0.3.0 在 v0.2.0 基础上新增**最近使用情况 / 用量日志**功能（独立插件 `dsh-qai-usage` + 加入合集），保留签到版、公告版、密钥版、订阅版全部行为。零运行时依赖、无安装脚本。

## 安装包（Release 附件 / `dist/`）

| 文件 | 功能 | 需要的访问令牌权限 |
|---|---|---|
| `dsh-qai-checkin-0.3.0.tgz` | 签到版：今日是否已签、今日奖励、当前额度；手动点按钮或对话里说「签到」才签到（**绝无自动/定时签到**） | `checkin:read`、`checkin:write`、`profile:read` |
| `dsh-qai-announcements-0.3.0.tgz` | 公告版：只读公开公告（**匿名、不需要令牌**，不碰个人已读状态） | 无 |
| `dsh-qai-keys-0.3.0.tgz` | 密钥版：列出/新建/删除自己的 API 密钥（只显示脱敏密钥，**不申请 `api_key:reveal`**） | `api_key:read`、`api_key:write` |
| `dsh-qai-subscription-0.3.0.tgz` | 订阅版：当前订阅、周额度/5 小时窗口、重置卡与两个限额开关（不做购买/换卡/支付） | `subscription:read`、`subscription:write` |
| `dsh-qai-usage-0.3.0.tgz` | **新增·用量版**：最近请求列表、今日/近 7 天用量汇总、大白话问题提示（只读、手动刷新） | `usage:read` |
| `dsh-qai-all-0.3.0.tgz` | 合集：签到 + 公告 + 密钥 + 订阅 + **用量**（一个令牌，页面内五个标签） | `checkin:read`、`checkin:write`、`profile:read`、`api_key:read`、`api_key:write`、`subscription:read`、`subscription:write`、`usage:read` |

`SHA256SUMS.txt` 为 6 个安装包的 SHA-256 校验值。

## v0.3.0 新增：最近使用情况 / 用量日志

- **只读、手动刷新**：不做后台定时轮询，没有任何写操作。
- **最近请求列表（最新在前）**：时间、你请求的模型名（仅 `model_name`）、成功/失败、输入 tokens（上下文大小）、输出 tokens、缓存命中 tokens 与命中率、本次花费（元，按站点额度口径换算）、首字延迟（`other.frt` 毫秒→秒）、总耗时（`use_time` 秒）、速度（输出 tokens/秒，可选）。
- **汇总卡片**：今日 / 近 7 天的请求数、总 tokens、总花费、平均首字延迟。汇总优先使用 `GET /api/data/self` 的日/模型聚合；不可用时回退到最近日志统计并提示“可能不完整”；无数据时显示“暂无请求记录”/“暂无数据”。
- **大白话提示**（阈值集中在常量，仅为经验提醒，不代表模型上下文上限）：
  - 上下文偏大 / 很大：输入 tokens ≥32k / ≥64k → “上下文偏大/很大，更慢更贵，建议精简/清空对话”；
  - 首字延迟较慢 / 偏慢：`frt` ≥5s / ≥10s；
  - 上下文较大且缓存命中率 <20%；
  - 请求失败（不展示原始错误内容）。
- **严格白名单**：日志只取 `created_at`、`type`（仅用于判断成功/失败）、`model_name`、`quota`、`prompt_tokens`、`completion_tokens`、`use_time` 及 `other.frt`、`other.cache_tokens`；聚合只取 `created_at`、`count`、`quota`、`token_used`、`cache_read_tokens`、`cache_creation_tokens`。渠道/上游字段（`channel*`、`upstream*`、`response_model`、`is_model_mapped` 等）、`admin_info`/`root_info`/`audit_info`、`use_channel`、`billing_model`、`username`、`ip`、`request_id`、`token_id`、`token_name`、`group`、`content` 等一律丢弃，即使接口意外多返回也不会出现在页面、工具输出或日志里。
- **对话工具 `qai_usage`**：只读（`action=recent`，默认最近 5 条、最多 20 条），只返回白名单字段与提示；不提供任何写操作。
- **权限**：用量版令牌勾选 `usage:read`；合集令牌增加 `usage:read`（仍不勾 `api_key:reveal`）。保存令牌时验证日志接口可读；缺权限提示去 `/security` 补勾 `usage:read`。

## 安全与兼容

- 插件不内置任何令牌/账号/权限；令牌只保存到 DSH 凭据存储（`ctx.credentials`），不进日志、工具输出、聊天记录、仓库或浏览器存储。
- 公告仍匿名请求；签到仍只在用户主动触发时执行（无自动签到/定时任务）；密钥版仍不调用、也不申请 `api_key:reveal`；订阅开关仍只在设置页手动切换。
- 页面后台路由仅本机 DSH owner 可用，写请求要求 JSON Content-Type 且限制 16 KB；baseUrl 固定官方地址（仅本机 mock 联调可改回环地址）。
- 合集与同功能独立版不建议同时安装（工具名重复，先装的生效，后装的跳过并记日志）；5 个独立版之间可共存。

## 验证

- 自动化：`node --test test/unit.test.mjs test/host.test.mjs test/subscription.test.mjs test/usage.test.mjs test/package.test.mjs`（本地 mock Q AI 站点，不联网、不产生费用）。新增 `test/usage.test.mjs` 覆盖：空日志、仅失败日志、大上下文/慢首字/低缓存命中/失败提示、缓存命中率、汇总计算（今日/近 7 天/聚合失败回退）、401/403 缺 `usage:read`、敏感字段过滤（mock 故意塞入 channel*/upstream*/admin_info 等哨兵）、工具输出与 limit 限制、合集集成。
- 真机：隔离干净 DSH profile（0.3.0-rc.4）安装验证宿主加载、工具注册、用量设置页与手动刷新；见 `docs/verification-v0.3.0-2026-12-20.md`。
- 发布前静态检查：`node tools/verify-static.mjs`。

## 已知限制与站点联调项

1. **用量权限 `usage:read`**：`GET /api/log/self`、`GET /api/data/self` 在站点路由表中需要 `usage:read`（无旧 scope 兼容）。真机验证使用本地 mock（含 403 缺权限、401 过期、聚合失败回退）；上线后建议用真实测试账号做一次「只勾 usage:read」联调，确认日志与聚合字段与插件白名单一致。
2. **聚合数据延迟**：`/api/data/self` 的日/模型聚合在站点侧是周期汇总，刚发生的请求可能暂未进入聚合；页面优先显示聚合汇总，聚合不可用时按最近 50 条日志统计并提示“可能不完整”。
3. **阈值仅为经验提示**：32k/64k 上下文、5s/10s 首字延迟、20% 缓存命中率为常量阈值，不代表任何模型上下文上限；插件不编造模型上限。
4. **既有联调项**：签到专用权限 `checkin:read` / `checkin:write`、订阅专用权限 `subscription:read` / `subscription:write` 同 v0.1.0 / v0.2.0 说明；密钥新建「展示一次」仍受站点当前接口限制（提示到官网复制）。
5. 单账号单站点；多账号/多站点暂不支持。
