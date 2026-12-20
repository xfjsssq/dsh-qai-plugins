# dsh-qai-usage（Q AI 用量版）

DSH（DeepSeek Harness）插件：只读查看 Q AI **最近使用情况 / 请求日志**，帮你发现“上下文太大、首字延迟慢、缓存没命中、请求失败”等问题。

- **只读、手动刷新**：不做后台定时轮询，没有任何写操作。
- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本

## 一、在 Q AI 网站创建访问令牌

1. 打开 `https://api.helloltq.dpdns.org:3002/security` 并登录你自己的 Q AI 账号。
2. 新建「访问令牌（PAT）」，名称随意（例如 `dsh-usage`），有效期按需选择（默认 30 天，建议到期前轮换）。
3. 只勾选：
   - `usage:read`（读取你自己的用量日志与日/模型聚合）
4. 完成安全验证，复制生成的 `nap_` 开头令牌。

> 不要勾任何管理员权限；不要填站点密码或 `sk-` 模型密钥。登录「Q AI 用量」时只接受 `nap_` 访问令牌。

## 二、安装

先拿到 `dsh-qai-usage-0.3.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-usage-0.3.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 用量」入口。

## 三、使用

1. 打开「设置 → Q AI 用量」，粘贴 `nap_...` 令牌，点「保存并验证」。
2. 页面会显示（只读，只在你打开/点「刷新用量」时拉取）：
   - **今日 / 近 7 天汇总卡片**：请求数、总 tokens、总花费（按站点额度换算成元）、平均首字延迟（基于最近含首字延迟的请求；无数据时显示“暂无数据”）。
   - **最近请求列表（最新在前）**：时间、你请求的模型名（`model_name`）、成功/失败、输入 tokens（上下文大小）、输出 tokens、缓存命中 tokens 与命中率、本次花费（元）、首字延迟（`other.frt` 毫秒换算为秒）、总耗时（`use_time` 秒）、速度（输出 tokens/秒，可选）。
   - **大白话提示**：上下文偏大/很大（≥32k/≥64k tokens）、首字延迟较慢/偏慢（≥5s/≥10s）、上下文较大且缓存命中率偏低（<20%）、请求失败。这些只是经验提醒，不代表任何模型的上下文上限。
   - 如果站点日/模型聚合数据暂时不可用，汇总会按最近日志统计并在页面提示“可能不完整”；没有日志时显示“暂无请求记录”。
3. 也可以在 DSH 对话里说「看看最近的用量 / 最近请求 / 为什么这么慢」，助手会调用只读工具 `qai_usage`（`action=recent`，默认最近 5 条，最多 20 条；只返回白名单字段）。

## 四、隐私与安全（严格白名单）

- 只请求 `https://api.helloltq.dpdns.org:3002` 的 `GET /api/log/self`、`GET /api/data/self`，不发遥测、不经过第三方、不触碰任何管理端接口。
- 日志只取：时间（`created_at`）、类型（仅用于判断成功/失败）、你请求的模型名（`model_name`）、输入/输出 tokens、缓存命中（`other.cache_tokens`）、首字延迟（`other.frt`）、总耗时、花费额度；聚合只取：时间、请求数、额度、总 tokens、缓存读/写 tokens。
- **不会展示、转发或记录**：渠道/上游字段（`channel*`、`upstream*`、`response_model`、`is_model_mapped` 等）、`admin_info`/`root_info`/`audit_info`、`use_channel`、`billing_model`、`username`、`ip`、`request_id`、`token_id`、`token_name`、`group`、原始错误内容等；即使接口意外多返回字段也会被丢弃。
- 令牌只存 DSH 凭据存储（`ctx.credentials`，引用名 `QAI_USAGE_ACCESS_TOKEN`），不写入插件目录、仓库、浏览器存储或日志。
- 页面接口仅限本机 DSH 用户（owner）访问；插件不含任何内置令牌、账号或权限。

## 五、清除令牌与撤销

- 在插件页面点「清除令牌」（再点一次「确认清除？」）：会从本机 DSH 凭据存储删除令牌。
- 到 `https://api.helloltq.dpdns.org:3002/security` 找到对应访问令牌并撤销/删除，旧令牌立即失效。
- 卸载插件（插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-usage`）不会自动删除 DSH 凭据存储里的令牌，请先点「清除令牌」并到网站撤销。
