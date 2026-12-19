# dsh-qai-checkin（Q AI 签到版）

DSH（DeepSeek Harness）插件：在 DSH 里查看 **Q AI 今天是否已签到、今日奖励、当前额度**，并在你主动点击按钮（或明确对助手说「签到」）时执行签到。

> **绝无自动/定时签到**：插件不注册任何定时器或轮询，不会在启动时、后台或无人操作时签到。只有两种触发方式：你在设置页点「立即签到」，或你在对话里明确要求签到。

- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本

## 一、在 Q AI 网站创建访问令牌

1. 打开 `https://api.helloltq.dpdns.org:3002/security` 并登录你自己的 Q AI 账号。
2. 找到「访问令牌（PAT）」→ 新建令牌，名称随意（例如 `dsh-checkin`），有效期按需选择（默认 30 天，建议到期前轮换）。
3. 勾选以下权限：
   - `checkin:read`（查看今日是否已签到、签到记录）
   - `checkin:write`（执行签到）
   - `profile:read`（显示当前额度；不勾也能签到，但额度会显示为不可用）
4. 完成站点要求的安全验证，复制生成的 `nap_` 开头令牌。

> 说明：`checkin:read` / `checkin:write` 是 Q AI 站点为签到新增的专用权限。若你的安全页暂时还没有这两个选项，说明站点还没升级到支持专用权限的版本；旧版页面的 `wallet:read` / `wallet:write` 在兼容期内同样可用。若勾选时不理解某项权限，请不要勾选无关的管理员权限。

**不要填写**：站点密码、两步验证码、模型 API 密钥（`sk-` 开头）、管理员/站长令牌。插件只接受 `nap_` 开头的访问令牌。

## 二、安装

先拿到 `dsh-qai-checkin-0.1.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-checkin-0.1.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 签到」入口。

## 三、使用

1. 打开「设置 → Q AI 签到」，把 `nap_...` 令牌粘贴到「访问令牌」输入框，点「保存并验证」。插件会先用该令牌向 Q AI 验证，通过后才保存到本机 DSH 凭据存储；令牌不会出现在日志、聊天记录、工具输出或页面源码里。
2. 页面会显示：今天是否已签到、今日奖励（约合人民币）、累计签到次数、本月记录、当前可用 / 钱包本金 / 限时额度。
3. 点「立即签到」才会签到；已签到时按钮会变灰。也可以在 DSH 对话里直接说「签到」「查一下今天签到了吗」。
4. 签到失败会用人话提示原因（令牌过期/权限不够/网络问题/今天已签过/站点繁忙/人机验证开启等）；超时不会重复提交，插件只查询一次签到记录来确认是否成功。

## 四、清除令牌与撤销

- 在插件页面点「清除令牌」（再点一次「确认清除？」）：会从本机 DSH 凭据存储删除令牌。
- 到 `https://api.helloltq.dpdns.org:3002/security` 找到对应访问令牌并撤销/删除，旧令牌立即失效。
- 卸载插件（插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-checkin`）不会自动删除 DSH 凭据存储里的令牌，请先点「清除令牌」并到网站撤销。

## 五、隐私与安全

- 只请求 `https://api.helloltq.dpdns.org:3002` 的 `/api/status`、`/api/user/checkin`、`/api/user/self`，不发遥测、不经过第三方。
- 令牌只存 DSH 凭据存储（`ctx.credentials`，引用名 `QAI_CHECKIN_ACCESS_TOKEN`），不写入插件目录、仓库、浏览器存储或日志。
- 页面接口仅限本机 DSH 用户（owner）访问；写请求要求 JSON Content-Type 并限制大小。
- 插件不含任何内置令牌、账号或权限；也不触碰任何管理端接口。
