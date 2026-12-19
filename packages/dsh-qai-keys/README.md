# dsh-qai-keys（Q AI 密钥版）

DSH（DeepSeek Harness）插件：在 DSH 里**列出、新建、删除你自己的 Q AI API 密钥**（`sk-` 开头的模型密钥）。

- **默认不显示完整密钥**：列表只显示脱敏密钥（例如 `sk-abcd**********wxyz`）。
- **不申请 `api_key:reveal` 权限**：插件不会调用「查看完整密钥」接口，访问令牌只需要 `api_key:read` + `api_key:write`。
- **新建时最多展示一次**：只有站点在新建响应里一次性返回完整密钥时，插件才在新建成功后的提示框里显示一次（关闭提示/切换页面/刷新后消失）。若站点当前版本的新建接口不返回完整密钥，插件会提示你到 Q AI 网站「API 密钥」页面复制，绝不绕过权限去读取完整密钥。
- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本

## 一、在 Q AI 网站创建访问令牌

1. 打开 `https://api.helloltq.dpdns.org:3002/security` 并登录你自己的 Q AI 账号。
2. 找到「访问令牌（PAT）」→ 新建令牌，名称随意（例如 `dsh-keys`），有效期按需选择（默认 30 天，建议到期前轮换）。
3. 只勾选：
   - `api_key:read`（查看你的 API 密钥列表，密钥已脱敏）
   - `api_key:write`（新建、删除 API 密钥）
4. **不要勾选 `api_key:reveal`**（查看完整密钥）——本插件不需要它。也不要把 `sk-` 开头的模型 API 密钥或站点密码填进来，插件只接受 `nap_` 开头的访问令牌。

## 二、安装

先拿到 `dsh-qai-keys-0.1.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-keys-0.1.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 密钥」入口。

## 三、使用

1. 打开「设置 → Q AI 密钥」，粘贴 `nap_...` 访问令牌，点「保存并验证」。插件会先用该令牌读取一次密钥列表验证权限，通过后才保存到本机 DSH 凭据存储。
2. **查看**：列表显示名称、脱敏密钥、状态（启用/已禁用/已过期/已用尽）、额度与创建时间。
3. **新建**：填写名称（最多 50 个字符），默认「无限额度」；取消勾选后可填额度（元）。点「新建密钥」。
   - 如果站点一次性返回了完整密钥，页面顶部会出现「新密钥（只显示这一次）」提示框，请立即点「复制密钥」并妥善保存；点「我已保存，关闭」后不再显示。
   - 如果提示「站点当前版本没有在新建时返回完整密钥」，请打开 Q AI 网站「API 密钥」页面复制。
4. **删除**：点「删除」→ 再点「确认删除？」即可。删除后不可恢复，请先确认没有服务在用这个密钥。
5. 也可以在 DSH 对话里说「我有哪些 Q AI 密钥」，助手会调用只读工具 `qai_keys`（只返回脱敏信息，不会新建/删除，也不会返回完整密钥）。

## 四、清除令牌与撤销

- 在插件页面点「清除令牌」（再点一次「确认清除？」）：会从本机 DSH 凭据存储删除令牌。
- 到 `https://api.helloltq.dpdns.org:3002/security` 找到对应访问令牌并撤销/删除，旧令牌立即失效。
- 卸载插件（插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-keys`）不会自动删除 DSH 凭据存储里的令牌，请先点「清除令牌」并到网站撤销。

## 五、隐私与安全

- 只请求 `https://api.helloltq.dpdns.org:3002` 的 `/api/status`、`/api/token/`、`/api/token/:id`，不发遥测、不经过第三方。
- 令牌只存 DSH 凭据存储（`ctx.credentials`，引用名 `QAI_KEYS_ACCESS_TOKEN`），不写入插件目录、仓库、浏览器存储或日志。
- 列表/工具输出永远只有脱敏密钥；插件不调用 `POST /api/token/:id/key` 或 `POST /api/token/batch/keys`。
- 页面接口仅限本机 DSH 用户（owner）访问；写请求要求 JSON Content-Type 并限制大小。
- 插件不含任何内置令牌、账号或权限；也不触碰任何管理端接口。
