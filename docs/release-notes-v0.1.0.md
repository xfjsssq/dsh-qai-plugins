# Q AI 小助手 DSH 插件 v0.1.0

面向 **DSH Desktop 0.3.0-rc.4**（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）的 Q AI 小助手插件第一版：3 个独立插件 + 1 个全功能合集，零运行时依赖、无安装脚本。

## 安装包（Release 附件 / `dist/`）

| 文件 | 功能 | 需要的访问令牌权限 |
|---|---|---|
| `dsh-qai-checkin-0.1.0.tgz` | 签到版：查看今日是否已签、今日奖励、当前额度；手动点按钮或对话里说「签到」才签到（**绝无自动/定时签到**） | `checkin:read`、`checkin:write`、`profile:read` |
| `dsh-qai-announcements-0.1.0.tgz` | 公告版：只读公开公告（`GET /api/announcements`，**匿名、不需要令牌**，不碰个人已读状态） | 无 |
| `dsh-qai-keys-0.1.0.tgz` | 密钥版：列出/新建/删除自己的 API 密钥（只显示脱敏密钥，**不申请 `api_key:reveal`**） | `api_key:read`、`api_key:write` |
| `dsh-qai-all-0.1.0.tgz` | 合集：签到 + 公告 + 密钥（一个令牌，页面内三个标签） | `checkin:read`、`checkin:write`、`profile:read`、`api_key:read`、`api_key:write` |

`SHA256SUMS.txt` 为 4 个安装包的 SHA-256 校验值。

## 安装（简述，详见根目录 README）

1. 在 `https://api.helloltq.dpdns.org:3002/security` 创建 `nap_` 开头的访问令牌，按上表勾选权限（公告版不需要令牌；不要勾 `api_key:reveal` 或任何管理员权限）。
2. 在 DSH 桌面端「插件 → 添加插件」选择 `.tgz` 绝对路径，或：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-checkin-0.1.0.tgz"
```

3. 重启 DSH 并刷新页面（Ctrl+F5）。
4. 打开「设置 → Q AI 签到 / Q AI 公告 / Q AI 密钥 / Q AI 小助手」，粘贴令牌并「保存并验证」。

## 安全要点

- 插件不内置任何令牌、账号或权限；令牌只保存到 DSH 凭据存储（`ctx.credentials`），不进日志、工具输出、聊天记录、仓库或浏览器存储。
- 只连接 Q AI 主入口 `https://api.helloltq.dpdns.org:3002` 的固定接口；公告与站点状态匿名请求；管理端接口从不调用。
- 页面后台路由仅本机 DSH owner 可用，写请求要求 JSON Content-Type 且限制 16 KB。
- 签到：先查后签、POST 不重试、断网只 GET 对账；Turnstile 开启时拒绝代签并提示网页签到。
- 密钥：列表/工具强制脱敏；从不调用 `POST /api/token/:id/key` 与 `POST /api/token/batch/keys`。

## 验证

- 自动化测试：`node --test test/unit.test.mjs test/host.test.mjs test/package.test.mjs`（本地 mock Q AI 站点，不联网、不产生费用）。
- 真机验证：隔离的干净 DSH profile（不触碰用户 `desktop` profile），按 DSH 0.3.0-rc.4 安装、验证宿主加载、工具注册、设置页渲染与交互；记录见 `docs/verification-2026-12-19.md`。
- 发布前静态检查：`node tools/verify-static.mjs`。

## 已知限制与站点联调项

1. **签到专用权限**：`checkin:read` / `checkin:write` 由站点侧任务上线；上线前旧 `wallet:read` / `wallet:write` 在兼容期内仍可用。站点上线后需用真实测试账号做一次「只勾 checkin:read/write/profile:read」的联调（记录在验证文档的「联调项」）。
2. **新建密钥展示一次**：站点当前 `POST /api/token/` 不返回完整密钥；插件不申请 `api_key:reveal`，所以会提示到官网「API 密钥」页面复制。若站点后续在新建响应中一次性返回明文（如 `data.key` / `data.token`），插件会自动在设置页展示一次（本地 mock 已覆盖该行为）。
3. **密钥列表剩余额度** 以站点额度原始数值显示（无限额度显示「无限额度」）；新建时按金额设置额度会按 `/api/status` 汇率自动换算。
4. 单账号单站点；多账号/多站点暂不支持。
5. **不要同时安装合集与同功能的独立版**（工具名重复：先装的生效，后装的跳过并记录日志）；三个独立版之间可共存。
