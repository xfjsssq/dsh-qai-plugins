# dsh-qai-all（Q AI 小助手 · 全功能合集）

DSH（DeepSeek Harness）插件合集：一个包提供 **签到 + 站点公告 + API 密钥管理 + 订阅管理 + 最近用量** 五个功能，页面内用标签切换。

> 只想用其中一个功能？可以改装对应的独立版：`dsh-qai-checkin`（签到）、`dsh-qai-announcements`（公告，不需要令牌）、`dsh-qai-keys`（密钥）、`dsh-qai-subscription`（订阅）、`dsh-qai-usage`（用量）。
> **不要同时安装合集与同功能的独立版**（工具名会重复，先装的生效，后装的会跳过并记录日志）；公告独立版可以和合集/其他独立版共存。

- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本
- **绝无自动/定时签到**：签到只在你在设置页点按钮或明确对助手说「签到」时执行
- **订阅功能不做购买/换卡/支付**；两个限额开关只在设置页由用户手动切换，模型工具只读

## 一、在 Q AI 网站创建访问令牌

1. 打开 `https://api.helloltq.dpdns.org:3002/security` 并登录你自己的 Q AI 账号。
2. 找到「访问令牌（PAT）」→ 新建令牌，名称随意（例如 `dsh-qai`），有效期按需选择（默认 30 天，建议到期前轮换）。
3. 勾选以下权限（合集只需要这些，不需要任何管理员权限，也不需要 `api_key:reveal`）：
   - `checkin:read`、`checkin:write`（签到状态与签到）
   - `profile:read`（显示当前额度）
   - `api_key:read`、`api_key:write`（查看/新建/删除你的 API 密钥）
   - `subscription:read`、`subscription:write`（查看订阅/窗口/重置卡，并修改两个限额开关；只有 `subscription:read` 也能看，但开关不可改）
   - `usage:read`（查看最近请求、今日/近 7 天用量汇总与提示；只读）
4. 完成安全验证，复制生成的 `nap_` 开头令牌。

> 说明：`checkin:read` / `checkin:write` 是站点为签到新增的专用权限；若安全页暂时没有这两项，说明站点尚未升级，旧版页面的 `wallet:read` / `wallet:write` 在兼容期内可用；也可以暂时只勾 `api_key:*` 使用密钥功能（保存令牌时会提示缺少哪些权限）。
> **公告功能不需要令牌**；只把令牌填给签到和密钥功能使用。**不要填写**站点密码、两步验证码、模型 API 密钥（`sk-` 开头）或管理员/站长令牌。

## 二、安装

先拿到 `dsh-qai-all-0.3.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-all-0.3.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 小助手」入口。

## 三、使用

打开「设置 → Q AI 小助手」，上方是「访问令牌」卡片，下方是「签到 / 公告 / 密钥 / 订阅 / 用量」五个标签：

- **签到**：查看今天是否已签到、今日奖励、累计签到、本月记录、当前可用/钱包本金/限时额度；点「立即签到」才会签到，已签到时按钮变灰。只在您主动点击（或明确对助手说「签到」）时执行，不会自动签到。
- **公告**：只读查看公开公告，匿名拉取、不需要令牌、不会读取或修改个人已读状态；正文按纯文本显示。
- **密钥**：列出/新建/删除你的 API 密钥；列表只显示脱敏密钥。新建时若站点一次性返回完整密钥，会在顶部提示框显示一次（请立即复制保存）；否则会提示你到 Q AI 网站「API 密钥」页面复制。不申请 `api_key:reveal`，不会读取完整密钥。
- **订阅**：查看当前订阅/套餐名、是否有生效订阅；显示周额度与 5 小时窗口的已用/剩余百分比与重置时间、重置卡张数与两个开关状态。两个可视化开关（限额后自动使用重置卡、5 小时窗口用完后继续使用余额）会真实写回并读回核对，保存时保留当前 `billing_preference` 与另一个开关当前值；没有 `subscription:write` 时只读并提示不可修改。购买/换卡请点页面链接去 Q AI 站点 `/subscription`，插件不提供购买/支付。
- **用量**：只读、手动刷新（不后台轮询）。显示今日/近 7 天请求数、总 tokens、总花费（按站点额度换算）、平均首字延迟；最近请求列表（时间、请求的模型名、成功/失败、输入/输出 tokens、缓存命中与命中率、花费、首字延迟、总耗时、速度）；大白话提示上下文偏大/很大（≥32k/≥64k tokens）、首字延迟慢（≥5s/≥10s）、缓存命中率偏低、请求失败。严格白名单，不展示渠道/上游/令牌/IP/请求 ID 等敏感字段。
- **对话工具**：`qai_checkin`（查询状态/明确要求时签到）、`qai_announcements`（查公告）、`qai_keys`（只读列出脱敏密钥）、`qai_subscription`（只读查询订阅/窗口/重置卡与开关状态，不能改开关）、`qai_usage`（只读查询用量汇总与最近请求）。

## 四、清除令牌与撤销

- 在插件页面点「清除令牌」（再点一次「确认清除？」）：会从本机 DSH 凭据存储删除令牌。
- 到 `https://api.helloltq.dpdns.org:3002/security` 找到对应访问令牌并撤销/删除，旧令牌立即失效。
- 卸载插件（插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-all`）不会自动删除 DSH 凭据存储里的令牌，请先点「清除令牌」并到网站撤销。

## 五、隐私与安全

- 只请求 `https://api.helloltq.dpdns.org:3002` 的 `/api/status`、`/api/announcements`、`/api/user/checkin`、`/api/user/self`、`/api/token/`、`/api/token/:id`、`/api/subscription/self`、`/api/subscription/refill/mine`、`/api/subscription/self/preference`、`/api/log/self`、`/api/data/self`，不发遥测、不经过第三方。
- 令牌只存 DSH 凭据存储（`ctx.credentials`，引用名 `QAI_ASSISTANT_ACCESS_TOKEN`），不写入插件目录、仓库、浏览器存储或日志。
- 页面接口仅限本机 DSH 用户（owner）访问；写请求要求 JSON Content-Type 并限制大小。
- 插件不含任何内置令牌、账号或权限；也不触碰任何管理端接口。
