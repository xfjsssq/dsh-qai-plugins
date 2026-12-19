# dsh-qai-announcements（Q AI 公告版）

DSH（DeepSeek Harness）插件：在 DSH 里**只读**查看 Q AI 站点公开公告（`GET /api/announcements`）。

- **不需要访问令牌**：不登录、不绑令牌、不读取或修改你的个人已读状态（始终匿名拉取，不会写 `seen_at`）。
- 适用：DSH Desktop `0.3.0-rc.4`（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）
- 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`
- 零运行时依赖、无安装脚本

## 一、安装

先拿到 `dsh-qai-announcements-0.1.0.tgz`（本仓库 Release 附件，或 `dist/` 目录）。

**方式 A：桌面端界面**：侧边栏「插件」→「添加插件」→ 选择/粘贴 `.tgz` 的绝对路径 → 安装。

**方式 B：命令行**（把路径换成你的实际路径）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-announcements-0.1.0.tgz"
```

安装后**重启 DSH 并刷新页面（Ctrl+F5）**。在「设置」里能看到「Q AI 公告」入口。

## 二、使用

- 打开「设置 → Q AI 公告」，即可看到站点公告列表（发布时间、类型、正文纯文本）；长公告可点「展开全文」。
- 点「刷新公告」会拉取最新公告；插件内置 10 分钟缓存与 ETag 协商，刷新失败时会保留上次内容并给出提示。
- 也可以在 DSH 对话里说「看看 Q AI 有什么公告」，助手会调用只读工具 `qai_announcements`。
- 公告正文按纯文本渲染，不会把公告内容当 HTML 执行。

## 三、隐私与安全

- 只请求 `https://api.helloltq.dpdns.org:3002/api/announcements`，**不携带任何令牌或 Cookie**，不发遥测、不经过第三方。
- 不读取、不保存、不修改任何个人信息或个人已读状态。
- 插件不含任何内置令牌、账号或权限；不触碰任何管理端接口。
- 卸载：插件页停用/卸载，或 `dsh plugin --profile desktop remove dsh-qai-announcements`。
