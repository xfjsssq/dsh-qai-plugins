# Q AI 小助手 DSH 插件 v0.2.0

面向 **DSH Desktop 0.3.0-rc.4**（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）。v0.2.0 在 v0.1.0 基础上新增**订阅功能**（独立插件 + 加入合集），保留签到版、公告版、密钥版全部行为。零运行时依赖、无安装脚本。

## 安装包（Release 附件 / `dist/`）

| 文件 | 功能 | 需要的访问令牌权限 |
|---|---|---|
| `dsh-qai-checkin-0.2.0.tgz` | 签到版：查看今日是否已签、今日奖励、当前额度；手动点按钮或对话里说「签到」才签到（**绝无自动/定时签到**） | `checkin:read`、`checkin:write`、`profile:read` |
| `dsh-qai-announcements-0.2.0.tgz` | 公告版：只读公开公告（**匿名、不需要令牌**，不碰个人已读状态） | 无 |
| `dsh-qai-keys-0.2.0.tgz` | 密钥版：列出/新建/删除自己的 API 密钥（只显示脱敏密钥，**不申请 `api_key:reveal`**） | `api_key:read`、`api_key:write` |
| `dsh-qai-subscription-0.2.0.tgz` | **新增·订阅版**：当前订阅、周额度/5 小时窗口、重置卡与两个限额开关（不做购买/换卡/支付） | `subscription:read`、`subscription:write` |
| `dsh-qai-all-0.2.0.tgz` | 合集：签到 + 公告 + 密钥 + **订阅**（一个令牌，页面内四个标签） | `checkin:read`、`checkin:write`、`profile:read`、`api_key:read`、`api_key:write`、`subscription:read`、`subscription:write` |

`SHA256SUMS.txt` 为 5 个安装包的 SHA-256 校验值。

## v0.2.0 新增：订阅功能

- **当前订阅/套餐名**（`plan_title`）与是否有生效订阅；无订阅时提示“暂无生效订阅”，引导到 Q AI 站点 `https://api.helloltq.dpdns.org:3002/subscription` 查看/购买（插件里不做购买/换卡/支付）。
- **周额度**：已用百分比 + 剩余百分比 + 重置时间；**5 小时窗口**：已用百分比 + 剩余百分比 + 重置时间。字段直接来自 `GET /api/subscription/self`（`week_used_pct`、`reset_at`、`window_5h_used_pct`、`window_5h_reset_at`），不做人民币换算；未配置窗口或字段缺失时优雅提示“站点未提供”。
- **重置卡**：5 小时重置卡与周额度重置卡张数、自动使用状态（`GET /api/subscription/refill/mine` 的 `summary.window5h`、`summary.week`、`auto_refill_enabled`）。
- **两个可视化开关**，真实写回并读回核对：
  - 「限额后自动使用重置卡（优先于扣余额）」→ `auto_refill_card`
  - 「5 小时窗口用完后继续使用余额」→ `window_overflow_to_wallet`
  
  写接口为 `PUT /api/subscription/self/preference`，请求始终携带当前 `billing_preference` 与另一个开关当前值，避免把其它设置重置；保存后重新读取核对，未按预期生效时回滚到修改前状态并提示。模型工具 `qai_subscription` 只读，不能修改开关。
- 令牌勾选 `subscription:read`、`subscription:write`（由并行站点任务新增上线）。缺 `subscription:write` 时仍可查看，开关会提示不可修改。

## 安全与兼容

- 插件不内置任何令牌/账号/权限；令牌只保存到 DSH 凭据存储（`ctx.credentials`），不进日志、工具输出、聊天记录、仓库或浏览器存储。
- 公告仍匿名请求，不需要令牌、不读取或修改个人已读状态。
- 签到仍然只在用户主动触发时执行，没有自动签到或定时任务。
- 密钥版仍不调用、也不申请 `api_key:reveal`；列表与工具只显示脱敏密钥。
- 页面后台路由仅本机 DSH owner 可用，写请求要求 JSON Content-Type 且限制 16 KB；baseUrl 固定官方地址（仅本机 mock 联调可改回环地址）。
- 合集与同功能独立版不建议同时安装（工具名重复，先装的生效，后装的跳过并记日志）；4 个独立版之间可共存。

## 验证

- 自动化：`node --test test/unit.test.mjs test/host.test.mjs test/subscription.test.mjs test/package.test.mjs`（本地 mock Q AI 站点，不联网、不产生费用）。新增 `test/subscription.test.mjs` 覆盖：读视图与百分比、无订阅、重置卡为 0、缺读/写权限、两个开关写回且保留 `billing_preference` 与另一开关、写后未生效回滚、合集订阅集成。
- 真机：隔离干净 DSH profile（0.3.0-rc.4）安装验证宿主加载、工具注册与订阅设置页/开关交互；见 `docs/verification-v0.2.0-2026-12-20.md`。
- 发布前静态检查：`node tools/verify-static.mjs`。

## 已知限制与站点联调项

1. **订阅专用权限**：`subscription:read` / `subscription:write` 由并行站点任务上线；上线前旧 `wallet:read` / `wallet:write` 在兼容期内可用。站点上线后建议用真实测试账号做一次「只勾 subscription:read/write」联调（读订阅/窗口/重置卡、切换两个开关并读回、只有 read 时开关提示不可修改）。
2. **窗口字段**：未配置窗口或字段缺失时显示“站点未提供”，插件不自行估算；百分比与重置时间以站点返回为准。
3. **新建密钥「展示一次」**：站点当前 `POST /api/token/` 不返回完整密钥；插件不申请 `api_key:reveal`，会提示到官网复制（与 v0.1.0 相同）。
4. 单账号单站点；多账号/多站点暂不支持。
