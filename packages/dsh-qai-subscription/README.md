# dsh-qai-subscription（Q AI 订阅版）

DSH（DeepSeek Harness）插件：在 DSH 里查看 **当前订阅、周额度与 5 小时窗口用量、重置卡**，并可手动切换两个限额开关。

- 当前订阅/套餐名（`plan_title`）与是否有生效订阅；无订阅时提示“暂无生效订阅”，并引导到 Q AI 站点 `/subscription` 查看/购买（插件里**不做购买/换卡/支付**）。
- 周额度：已用百分比 + 剩余百分比 + 重置时间；5 小时窗口：已用百分比 + 剩余百分比 + 重置时间（站点字段：`week_used_pct`、`reset_at`、`window_5h_used_pct`、`window_5h_reset_at`；没有配置窗口或字段缺失时会提示“站点未提供”，不会猜）。
- 重置卡：5 小时重置卡与周额度重置卡张数、自动使用开关状态。
- 两个可视化开关，真实写回并读回核对：
  - **限额后自动使用重置卡（优先于扣余额）**（`auto_refill_card`）
  - **5 小时窗口用完后继续使用余额**（`window_overflow_to_wallet`）
  
  保存时会同时携带当前 `billing_preference` 与另一个开关当前值，避免把其它设置重置；保存后重新读取核对，异常会回滚并给出人话提示。模型对话工具只读，不能替你改开关。
- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本

## 一、在 Q AI 网站创建访问令牌

1. 打开 `https://api.helloltq.dpdns.org:3002/security` 并登录你自己的 Q AI 账号。
2. 新建「访问令牌（PAT）」，名称随意（例如 `dsh-subscription`），有效期按需选择（默认 30 天，建议到期前轮换）。
3. 勾选：
   - `subscription:read`（读取订阅、窗口用量与重置卡）
   - `subscription:write`（修改两个限额开关；不勾也能看，但开关会提示不可修改）
4. 完成安全验证，复制生成的 `nap_` 开头令牌。

> 说明：`subscription:read` / `subscription:write` 是站点为订阅新增的专用权限（由并行站点任务上线）。若安全页暂时没有这两个选项，说明站点尚未升级；旧版 `wallet:read` / `wallet:write` 在兼容期内可用。不要勾任何管理员权限；不要填站点密码或 `sk-` 模型密钥。

## 二、安装

先拿到 `dsh-qai-subscription-0.2.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-subscription-0.2.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 订阅」入口。

## 三、使用

1. 打开「设置 → Q AI 订阅」，粘贴 `nap_...` 令牌，点「保存并验证」。
2. 查看当前订阅、两条用量进度条、重置卡张数与两个开关。
3. 想改开关时直接点击开关：插件会写回并重新读取确认；如果没有 `subscription:write` 权限，会提示不可修改并引导你去补勾。
4. 也可以在 DSH 对话里说「看看我的 Q AI 订阅 / 周额度 / 5 小时窗口 / 重置卡」，助手会调用只读工具 `qai_subscription`（只读，不返回完整额度金额或令牌，也不能改开关）。

## 四、清除令牌与撤销

- 在插件页面点「清除令牌」（再点一次「确认清除？」）：会从本机 DSH 凭据存储删除令牌。
- 到 `https://api.helloltq.dpdns.org:3002/security` 找到对应访问令牌并撤销/删除，旧令牌立即失效。
- 卸载插件（插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-subscription`）不会自动删除 DSH 凭据存储里的令牌，请先点「清除令牌」并到网站撤销。

## 五、隐私与安全

- 只请求 `https://api.helloltq.dpdns.org:3002` 的 `/api/subscription/self`、`/api/subscription/refill/mine`、`PUT /api/subscription/self/preference`，不发遥测、不经过第三方、不触碰任何管理端接口。
- 令牌只存 DSH 凭据存储（`ctx.credentials`，引用名 `QAI_SUBSCRIPTION_ACCESS_TOKEN`），不写入插件目录、仓库、浏览器存储或日志。
- 页面接口仅限本机 DSH 用户（owner）访问；写请求要求 JSON Content-Type 并限制大小。
- 插件不含任何内置令牌、账号或权限；没有自动定时任务，也不会自动购买、换卡、支付或签到。
