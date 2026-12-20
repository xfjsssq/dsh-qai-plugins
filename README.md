# Q AI 小助手 · DSH 插件（签到 / 公告 / 密钥 三合一与独立版）

在 **DSH（DeepSeek Harness）桌面端** 里使用 Q AI 的几个常用功能：看今天有没有签到并手动签到、只读看站点公告、管理自己的 API 密钥。

本项目提供 **5 个独立小插件 + 1 个全功能合集**，按需安装；每个插件都以 `.tgz` 安装包分发（Release 附件 / `dist/` 目录），零运行时依赖、无安装脚本。

| 安装包 | 功能 | 需要访问令牌？ | 需要的令牌权限（在 Q AI 网站勾选） |
|---|---|---|---|
| `dsh-qai-checkin-0.3.0.tgz` | **签到版**：今天是否已签到、今日奖励、当前额度；手动点按钮或在对话里说「签到」 | 需要 | `checkin:read`、`checkin:write`、`profile:read` |
| `dsh-qai-announcements-0.3.0.tgz` | **公告版**：只读查看站点公开公告 | **不需要** | 无 |
| `dsh-qai-keys-0.3.0.tgz` | **密钥版**：列出 / 新建 / 删除自己的 API 密钥（默认只显示脱敏密钥） | 需要 | `api_key:read`、`api_key:write`（**不要勾 `api_key:reveal`**） |
| `dsh-qai-subscription-0.3.0.tgz` | **订阅版**：当前订阅、周额度与 5 小时窗口、重置卡与两个限额开关（不购买/不支付） | 需要 | `subscription:read`、`subscription:write` |
| `dsh-qai-usage-0.3.0.tgz` | **用量版**：最近请求列表、今日/近 7 天汇总与慢请求/上下文过大提示（只读、手动刷新） | 需要 | `usage:read` |
| `dsh-qai-all-0.3.0.tgz` | **合集**：签到 + 公告 + 密钥 + 订阅 + 用量，一个页面五个标签 | 签到/密钥/订阅/用量需要（公告不需要） | `checkin:read`、`checkin:write`、`profile:read`、`api_key:read`、`api_key:write`、`subscription:read`、`subscription:write`、`usage:read` |

> 适用版本：**DSH Desktop 0.3.0-rc.4** 实测通过（`engines.dsh: >=0.3.0-rc.1 <0.4.0`）。
> 只连接 Q AI 主入口：`https://api.helloltq.dpdns.org:3002`。

---

## 一、先看安全承诺

- **插件不内置任何人的令牌、账号或权限**，也不需要站点密码/两步验证码。
- 访问令牌由**你自己**在 Q AI 网站 `/security` 创建，前缀是 `nap_`；**不要填**模型 API 密钥（`sk-` 开头）、站点密码或管理员/站长令牌。
- 令牌**只保存在本机 DSH 凭据存储**（`ctx.credentials`，每个插件用独立的引用名），不会写入插件目录、仓库、浏览器 `localStorage`、日志、聊天记录或工具输出；插件页面只显示脱敏预览。
- **签到版绝无自动/定时签到**：没有定时器、没有后台轮询、启动时不签到；只有你点击「立即签到」或在对话里明确说「签到」才会执行。
- **公告版不需要令牌**：始终匿名请求 `GET /api/announcements`，不读取也不修改你的个人已读状态，不写 `seen_at`。
- **密钥版不申请 `api_key:reveal`**：不调用「查看完整密钥」接口；列表与助手工具永远只返回脱敏密钥（`sk-xxxx**********xxxx`）。新建时完整密钥最多展示一次（见下文说明）。
- 只请求 Q AI 主入口的固定接口，不发遥测、不经过第三方、不触碰任何管理端接口。

---

## 二、第 1 步：在 Q AI 网站生成访问令牌（公告版可跳过）

1. 用浏览器打开 **`https://api.helloltq.dpdns.org:3002/security`**，登录你自己的 Q AI 账号。
2. 找到「访问令牌 / PAT」区域，点击新建令牌。
3. 填一个你能认出来的名字（例如 `dsh-checkin`、`dsh-keys`、`dsh-qai`），有效期按需选择（默认 30 天，建议到期前轮换）。
4. **按下表勾选权限**（只勾你要用的插件需要的；不要勾管理员/站长类权限）：

| 你要安装的插件 | 勾选这些权限 | 说明 |
|---|---|---|
| 签到版 | `checkin:read`、`checkin:write`、`profile:read` | `profile:read` 用于显示当前额度（不勾也能签到，但额度会显示「不可用」） |
| 公告版 | 不创建令牌 | 公告版不需要令牌 |
| 密钥版 | `api_key:read`、`api_key:write` | **不要勾 `api_key:reveal`**（查看完整密钥） |
| 订阅版 | `subscription:read`、`subscription:write` | 只有 `subscription:read` 也能看，但两个开关会提示不可修改 |
| 用量版 | `usage:read` | 只读取自己的用量日志与日/模型聚合，无写操作 |
| 合集 | `checkin:read`、`checkin:write`、`profile:read`、`api_key:read`、`api_key:write`、`subscription:read`、`subscription:write`、`usage:read` | 一个令牌覆盖签到 + 密钥 + 订阅 + 用量；公告不需要令牌，不会带它 |

5. 按站点提示完成安全验证（密码 / 两步验证 / Passkey 等）。
6. 复制生成的 **`nap_` 开头**访问令牌，临时保存好，下一步粘贴进插件。
7. 不再使用或怀疑泄漏时，随时回到 `/security` 撤销/删除该令牌。

> **关于 `checkin:read` / `checkin:write`**：这是 Q AI 站点为签到新增的专用权限（比旧的 `wallet:write` 权限范围小得多）。如果你的安全页里暂时还没有这两个选项，说明站点还没升级到支持专用权限的版本；旧版页面的 `wallet:read` / `wallet:write` 在兼容期内同样可用。遇到这种情况可以先联系站点管理员确认，或稍后再试。
>
> **关于 `subscription:read` / `subscription:write`**：这是 Q AI 站点为订阅新增的专用权限（由并行站点任务上线）。如果安全页暂时没有这两个选项，说明站点尚未升级；旧版 `wallet:read` / `wallet:write` 在兼容期内可用。插件已按专用权限实现，并在本地 mock 中验证。
>
> **关于 `usage:read`**：用量版只需要 `usage:read`（读取 `GET /api/log/self` 与 `GET /api/data/self`），没有任何写操作。缺少该权限时保存令牌会提示去 `/security` 补勾。
>
> **如果你只要密钥功能**：也可以只勾 `api_key:read`、`api_key:write`，在合集里保存令牌时会提示「签到缺少权限」，密钥功能仍可正常使用。

---

## 三、第 2 步：安装插件

先拿到对应 `.tgz` 安装包（本仓库 Release 附件，或 `dist/` 目录），并确认文件完整（可选：见「校验安装包」）。

### 方式 A：DSH 桌面端界面（推荐普通用户）

1. 打开 DSH 桌面端，进入左侧「插件」页面。
2. 点「添加插件」，选择或粘贴下载好的 `.tgz` 文件的**绝对路径**（例如 `C:\Users\你\Downloads\dsh-qai-checkin-0.1.0.tgz`）。
3. 等待安装完成。
4. **重启 DSH**，然后刷新页面（`Ctrl+F5`）。

### 方式 B：命令行

DSH 自带 `dsh.cmd`（下面以默认安装路径为例，按你的实际安装位置替换）：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\你的下载目录\dsh-qai-checkin-0.1.0.tgz"
```

把文件名换成你要装的包即可（`dsh-qai-announcements-0.3.0.tgz`、`dsh-qai-keys-0.3.0.tgz`、`dsh-qai-subscription-0.3.0.tgz`、`dsh-qai-usage-0.3.0.tgz`、`dsh-qai-all-0.3.0.tgz`）。装完后同样**重启 DSH 并刷新页面**。

- 五个独立版（签到 + 公告 + 密钥 + 订阅 + 用量）可以一起安装，互不冲突。
- **不要同时安装「合集」与同功能的独立版**：工具名会重复，先安装的那个生效，后安装的会跳过重复工具并在日志里提示；公告独立版可以和合集或其他独立版共存。
- 如果同时装了合集和某个独立版后想改回独立版：先在插件页卸载合集（或独立版），重启 DSH。

安装/升级/卸载后如果设置页没出现入口，请先**重启 DSH 并硬刷新页面（Ctrl+F5）**。

---

## 四、第 3 步：绑定令牌并使用

打开 DSH「设置」，左侧会出现对应入口：**Q AI 签到 / Q AI 公告 / Q AI 密钥 / Q AI 订阅 / Q AI 用量 / Q AI 小助手**。

### 通用：绑定访问令牌（签到版 / 密钥版 / 合集）

1. 把第 1 步复制的 `nap_...` 令牌粘贴到「访问令牌」输入框，点「保存并验证」。
2. 插件会**先用这个令牌向 Q AI 站点验证一次**（阅读该功能需要的接口）。验证不通过不会保存；验证通过后令牌写入本机 DSH 凭据存储，页面只显示脱敏预览。
3. 如果需要更换令牌：点「更换令牌」；如果不想用了：点「清除令牌」→ 再点「确认清除？」。

### 签到版 / 合集的「签到」标签

- 显示：今天是否已签到、今日奖励（约合人民币）、累计签到次数、本月签到记录、当前可用额度（总）/ 钱包本金 / 限时额度。
- 点「立即签到」才会签到；今日已签到时按钮会变灰。签到请求超时或网络波动时，插件**不会重复提交**，只会查询一次签到记录来确认结果。
- 在 DSH 对话里也可以说「签到」「查一下今天签到了吗」「看看 Q AI 额度」；只有在对话中明确要求签到时，助手才会调用签到工具。
- 额度需要令牌带 `profile:read`；没有该权限时签到照常可用，额度处会显示提示。

### 公告版 / 合集的「公告」标签

- 打开即可看到站点公开公告（发布时间、类型、正文纯文本）；长公告可「展开全文」，可点「刷新公告」。
- 不需要令牌；插件匿名拉取并缓存 10 分钟，刷新失败时会保留上次内容并提示。
- 在 DSH 对话里可以说「看看 Q AI 有什么公告」。
- 公告正文按纯文本渲染，不会把公告内容当 HTML 执行。

### 密钥版 / 合集的「密钥」标签

- **查看**：列表显示名称、脱敏密钥（`sk-xxxx**********xxxx`）、状态（启用/已禁用/已过期/已用尽）、额度与创建时间。
- **新建**：填名称（最多 50 个字符），默认勾选「无限额度」；取消勾选后可填额度（元），插件会按站点汇率换算成站点额度单位提交。点「新建密钥」。
  - 如果站点在新建响应里**一次性返回了完整密钥**，页面顶部会出现「新密钥（只显示这一次）」提示框：请立即点「复制密钥」并妥善保存；点「我已保存，关闭」、切换标签或刷新页面后，完整密钥不会再显示。
  - 如果提示「站点当前版本没有在新建时返回完整密钥」，请打开 Q AI 网站「API 密钥」页面复制（这是权限最小化的取舍：插件不申请 `api_key:reveal`，不会去读取完整密钥）。
- **删除**：点「删除」→ 再点「确认删除？」。删除后不可恢复，请先确认没有服务在用这个密钥。
- 在 DSH 对话里可以说「我有哪些 Q AI 密钥」，助手会调用只读工具 `qai_keys`（只返回脱敏信息，不会新建/删除，也不会返回完整密钥）。

### 订阅版 / 合集的「订阅」标签

- **当前订阅**：套餐名（`plan_title`）与是否有生效订阅；无订阅时显示“暂无生效订阅”，并给出到 Q AI 站点 `/subscription` 查看/购买套餐的链接（插件里不做购买/换卡/支付）。
- **周额度 / 5 小时窗口**：显示已用百分比 + 剩余百分比 + 重置时间（站点字段 `week_used_pct`、`reset_at`、`window_5h_used_pct`、`window_5h_reset_at`）。未配置窗口或字段缺失时显示“站点未提供”，不会自行换算人民币。
- **重置卡**：5 小时重置卡与周额度重置卡张数，以及自动使用重置卡的开关状态。
- **两个可视化开关**（只在这里手动切换，模型不能替你改）：
  - **限额后自动使用重置卡（优先于扣余额）**（`auto_refill_card`）
  - **5 小时窗口用完后继续使用余额**（`window_overflow_to_wallet`）
  
  保存时会同时携带当前 `billing_preference` 与另一个开关当前值，避免其它设置被重置；保存后重新读取核对，若未按预期生效会回滚到修改前状态并提示。缺少 `subscription:write` 时仍可查看，但开关不可用并提示补勾权限。
- 也可以在 DSH 对话里说「看看我的订阅 / 周额度 / 5 小时窗口 / 重置卡」，助手会调用只读工具 `qai_subscription`（只读、不返回完整额度金额，也不能改开关）。

### 用量版 / 合集的「用量」标签

- **只读、手动刷新**：不做后台定时轮询，没有任何写操作。
- **今日 / 近 7 天汇总卡片**：请求数、总 tokens、总花费（按站点额度口径换算成元）、平均首字延迟（基于最近含首字延迟的请求；无数据时显示“暂无数据”）。汇总优先来自 `GET /api/data/self` 的日/模型聚合；聚合数据暂时不可用时会按最近日志统计并提示“可能不完整”。
- **最近请求列表（最新在前）**：时间、你请求的模型名（`model_name`）、成功/失败、输入 tokens（上下文大小）、输出 tokens、缓存命中 tokens 与命中率、本次花费（元）、首字延迟（`other.frt` 毫秒换算为秒）、总耗时（`use_time` 秒）、速度（输出 tokens/秒，可选）。
- **大白话提示**：上下文偏大/很大（输入 ≥32k / ≥64k tokens，提示“更慢更贵，建议精简/清空对话”）、首字延迟较慢/偏慢（≥5s / ≥10s）、上下文较大且缓存命中率偏低（<20%）、请求失败。阈值集中在常量里，只是经验提醒，**不代表任何模型的上下文上限**。
- **严格白名单**：只展示/返回上面列出的字段与 `other.frt`、`other.cache_tokens`；渠道/上游字段（`channel*`、`upstream*`、`response_model`、`is_model_mapped` 等）、`admin_info`/`root_info`/`audit_info`、`use_channel`、`billing_model`、`username`、`ip`、`request_id`、`token_id`、`token_name`、`group`、原始错误内容等一律丢弃，即使接口意外多返回也不会出现在页面、工具输出或日志里。
- 在 DSH 对话里说「看看最近的用量 / 最近请求 / 为什么这么慢」「Q AI 花了多少钱」，助手会调用只读工具 `qai_usage`（`action=recent`，默认最近 5 条、最多 20 条）。
- 日志为空时显示“暂无请求记录”；缺 `usage:read` 时会提示到 `/security` 补勾权限。

### 对话工具一览

| 工具名 | 所属包 | 作用 |
|---|---|---|
| `qai_checkin` | 签到版 / 合集 | `action=status` 查询今日签到状态、奖励与额度；`action=checkin` 执行签到（仅在用户明确要求时） |
| `qai_announcements` | 公告版 / 合集 | 读取公开公告（只读、匿名、不需要令牌） |
| `qai_keys` | 密钥版 / 合集 | `action=list` 列出脱敏后的 API 密钥概况（只读、不返回完整密钥） |
| `qai_subscription` | 订阅版 / 合集 | `action=status` 只读查询订阅、窗口百分比与重置时间、重置卡与开关状态（不能改开关） |
| `qai_usage` | 用量版 / 合集 | `action=recent` 只读查看今日/近 7 天用量汇总与最近请求（严格白名单字段、附带问题提示，无写操作） |

工具输出中绝不包含访问令牌、完整 API 密钥或渠道/上游/令牌等敏感信息。

---

## 五、常见错误与处理

| 你看到的提示 | 原因 | 怎么办 |
|---|---|---|
| 访问令牌已过期 | 令牌到了有效期 | 到 `/security` 重新生成一个，粘贴到插件里替换 |
| 访问令牌无效或已被撤销 / 旧版令牌已停用 | 令牌被撤销、填错，或用了旧版令牌 | 到 `/security` 检查并新建 `nap_` 开头的访问令牌 |
| 令牌格式不对 / 这是模型 API 密钥（sk- 开头） | 填了 `sk-` 模型密钥、密码或别的字符串 | 插件只接受 `/security` 创建的 `nap_` 访问令牌 |
| 访问令牌权限不够：缺少 `checkin:read`（或 `checkin:write` / `profile:read` / `api_key:read` / `api_key:write`） | 令牌没勾对应权限 | 到 `/security` 编辑或重新创建令牌，勾选提示里说的权限 |
| 今日已签到，无需重复签到 | 今天已经签过了 | 正常现象，不用再点 |
| 站点暂时没有开启签到功能 | 站点关闭了签到 | 等站点开启后再试 |
| 站点当前开启了人机验证，请打开 Q AI 网站首页手动签到 | 站点开启了 Turnstile，插件无法代解验证码 | 到网页端手动签到 |
| 签到请求没有得到明确结果，暂时无法确认是否成功 | 网络超时/波动，POST 结果未知 | 稍后点「刷新状态」查看今日是否已签；**不要连续重复点击**（插件不会自动重试） |
| 连接不上 Q AI 站点 / 超时 / 站点暂时繁忙 | 网络、代理或站点繁忙 | 检查网络/代理后稍后重试 |
| 操作太频繁了，请等一两分钟再试 | 触发了站点限流 | 等一两分钟再试 |
| 密钥数量已经达到站点上限 | 你的 API 密钥数量达到上限 | 在插件或官网删除不用的密钥后再新建 |
| 没有找到对应的数据，可能已经被删除或不存在 | 密钥已被别处删除 | 点「刷新列表」 |
| 访问令牌权限不够：缺少 `subscription:read` / `subscription:write` | 令牌没勾订阅权限 | 到 `/security` 补勾；只有 `subscription:read` 也能看订阅，但开关不可改 |
| 暂无生效订阅 | 当前账号没有生效订阅卡 | 点页面链接去 Q AI 站点 `/subscription` 查看/购买套餐（插件不做支付） |
| 保存开关后核对发现未生效并已回滚 | 站点没有按预期保存偏好 | 稍后重试；如果反复出现请联系站点管理员 |
| 访问令牌权限不够：缺少 `usage:read` | 令牌没勾用量权限 | 到 `/security` 给令牌补勾 `usage:read` 后重新保存 |
| 暂无请求记录 / 今日暂无请求记录 | 最近没有使用日志 | 正常现象；去用一次模型后再点「刷新用量」 |
| 站点日/模型聚合数据暂时不可用…按最近日志统计（可能不完整） | `GET /api/data/self` 暂时失败 | 页面仍会显示按最近日志统计的结果；稍后点「刷新用量」重试 |
| 暂时读不到站点汇率，无法按金额设置额度 | `/api/status` 暂时不可用 | 稍后重试，或勾选「无限额度」 |
| DSH 凭据服务不可用 | DSH 版本过旧或凭据服务未加载 | 确认使用 DSH Desktop 0.3.0-rc.4 或更新版本，重启 DSH |
| 无法连接 DSH 插件后台服务 | 插件未启用/宿主未加载新代码 | 确认插件已启用，**重启 DSH** 并刷新页面 |
| 保存令牌后提示「部分功能暂时不可用」 | 令牌有效但缺少某些非必需权限（如合集只勾了签到权限） | 按提示到 `/security` 补勾缺少的权限后重新保存 |

---

## 六、清除令牌、撤销令牌与卸载

1. **清除本机令牌**：在插件页面点「清除令牌」→「确认清除？」。令牌会从本机 DSH 凭据存储删除；插件立刻无法再访问 Q AI。
2. **在站点撤销令牌**：打开 `https://api.helloltq.dpdns.org:3002/security`，找到对应访问令牌，撤销或删除。撤销后旧令牌立即失效（即使本机还留着）。
3. **停用/卸载插件**：在 DSH 插件页关闭开关或卸载；命令行可用：

```powershell
& "D:\Agent\Agent\DSH desktop\azb\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop remove dsh-qai-checkin
```

> 注意：**卸载插件不会自动删除 DSH 凭据存储里的令牌**（DSH 的通用行为）。请先点「清除令牌」，再到 `/security` 撤销令牌。各插件使用的凭据引用名：
> - 签到版：`QAI_CHECKIN_ACCESS_TOKEN`
> - 密钥版：`QAI_KEYS_ACCESS_TOKEN`
> - 订阅版：`QAI_SUBSCRIPTION_ACCESS_TOKEN`
> - 用量版：`QAI_USAGE_ACCESS_TOKEN`
> - 合集：`QAI_ASSISTANT_ACCESS_TOKEN`
> - 公告版：不使用令牌

---

## 七、校验安装包（可选）

`dist/SHA256SUMS.txt`（Release 附件同名文件）列出 6 个 `.tgz` 的 SHA-256。PowerShell 校验示例：

```powershell
Get-FileHash .\dsh-qai-checkin-0.3.0.tgz -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

两个哈希一致即说明安装包未被改动。

---

## 八、插件访问了哪些接口

只访问 `https://api.helloltq.dpdns.org:3002` 上的以下接口（全部为固定路径，不代理任意 URL、不跟随重定向）：

| 接口 | 是否带令牌 | 用途 | 所属功能 |
|---|---|---|---|
| `GET /api/status` | 匿名 | 读取站点是否开启签到、是否开启人机验证、额度换算汇率 | 签到 / 密钥 |
| `GET /api/announcements` | **匿名**（永不带令牌） | 读取公开公告（ETag/304 缓存 10 分钟） | 公告 |
| `GET /api/user/checkin?month=YYYY-MM` | 带令牌（`checkin:read`） | 今日是否已签、今日奖励、本月记录 | 签到 |
| `POST /api/user/checkin` | 带令牌（`checkin:write`） | 手动签到（不重试；先查后签） | 签到 |
| `GET /api/user/self` | 带令牌（`profile:read`） | 当前可用 / 钱包本金 / 限时额度 | 签到 |
| `GET /api/token/?p=0&size=...` | 带令牌（`api_key:read`） | 列出自己的 API 密钥（已脱敏） | 密钥 |
| `POST /api/token/` | 带令牌（`api_key:write`） | 新建 API 密钥 | 密钥 |
| `DELETE /api/token/:id` | 带令牌（`api_key:write`） | 删除自己的 API 密钥 | 密钥 |
| `GET /api/subscription/self` | 带令牌（`subscription:read`） | 当前订阅、窗口用量与两个开关状态 | 订阅 |
| `GET /api/subscription/refill/mine` | 带令牌（`subscription:read`） | 重置卡张数与自动使用状态 | 订阅 |
| `PUT /api/subscription/self/preference` | 带令牌（`subscription:write`） | 修改两个限额开关（携带当前 `billing_preference` 与另一开关当前值，保存后读回核对） | 订阅 |
| `GET /api/log/self?p=1&page_size=50` | 带令牌（`usage:read`） | 最近请求日志（严格白名单：只取时间/请求模型名/类型/输入输出 tokens/额度/耗时与 `other.frt`、`other.cache_tokens`） | 用量 |
| `GET /api/data/self?start_timestamp=&end_timestamp=` | 带令牌（`usage:read`） | 日/模型聚合（只取时间/请求数/额度/总 tokens/缓存读写 tokens） | 用量 |
| ~~`POST /api/token/:id/key`~~、~~`POST /api/token/batch/keys`~~ | **从不调用** | 查看完整密钥（需 `api_key:reveal`） | — |
| 管理端接口（`/api/user/checkin/overview`、`/api/user/manage`、`/api/option/*` 等） | **从不调用** | — | — |

插件页面的后台接口（`/dsh-qai-*/api/*`）由 DSH 宿主提供：`auth: 'required'`（需要 DSH 本机登录凭据），且只允许 owner（本机用户）访问；写请求要求 `Content-Type: application/json`、限制 16 KB；响应 `Cache-Control: no-store`，不返回 CORS 头。

---

## 九、仓库结构（开发者）

```text
dsh-qai-plugins/
├─ packages/
│  ├─ dsh-qai-checkin/         # 签到版（index.js、lib/、client.js、cordis.patch.yml、README.md、package.json）
│  ├─ dsh-qai-announcements/   # 公告版
│  ├─ dsh-qai-keys/            # 密钥版
│  ├─ dsh-qai-subscription/    # 订阅版
│  ├─ dsh-qai-usage/           # 用量版
│  └─ dsh-qai-all/             # 合集（含订阅与用量）
├─ shared/                     # 共享源码：errors/config/qai-client/token/http/feature-*/plugin/client.bundle.js
├─ tools/
│  ├─ package-meta.mjs         # 4 个包的元数据（版本/scope/标题）
│  ├─ build-packages.mjs       # 从 shared/ 生成各包 lib/、client.js、package.json、cordis.patch.yml、index.js
│  ├─ pack.mjs                 # 生成 dist/*.tgz 与 SHA256SUMS.txt（6 个包）
│  ├─ mock-qai-site.mjs        # 本地 Q AI mock 站点（测试 + 真机隔离验证用，不联网）
│  ├─ verify-static.mjs        # 静态检查
│  └─ publish-github.ps1       # 授权后创建 GitHub 仓库并上传 Release 的小工具
├─ test/                       # node --test 自动化测试（unit / host 集成 / package 静态）
├─ docs/                       # 验证记录、发布说明、截图
└─ dist/                       # 4 个 .tgz 安装包 + SHA256SUMS.txt
```

构建与测试（需要 Node.js ≥ 24，零第三方依赖）：

```powershell
node tools/build-packages.mjs          # 重新生成 packages/*/lib、client.js 等
node tools/build-packages.mjs --check  # 只检查生成物是否与 shared/ 同步
node --test test/unit.test.mjs test/host.test.mjs test/subscription.test.mjs test/usage.test.mjs test/package.test.mjs
node tools/pack.mjs                    # 生成 dist/*.tgz + SHA256SUMS.txt
node tools/verify-static.mjs           # 静态检查
```

### 设计要点

- **零运行时依赖、纯 ESM 宿主插件 + 手写 classic `client.js`**（`window.__ModuleLoader__.load({ id, factory })`，React 通过 `require('react')` 取共享模块）。包内无 `prepare`/`install`/`postinstall` 脚本，客户安装不需要授权构建脚本。
- 每个包独立：`index.js` 导出 `name`/`inject`/`apply`，`cordis.patch.yml` 插入一个裸包名行（0.3 中只有裸包名行会挂载 `dsh.client` 客户端半侧）。
- 宿主侧 `apply` 注册 1 个 prefix 路由 + 0..3 个模型工具，全部通过 `ctx.effect` 在卸载时回收；`enabled: false` 时什么都不注册。
- 凭据只通过 `ctx.credentials`（`resolve`/`describe`/`set`/`unset`）读写；令牌每次操作重新解析，撤销/轮换后立即生效。
- 菜单/配置之外的 `baseUrl` 默认固定为官方地址；`normalizeBaseUrl` 只接受 `https://api.helloltq.dpdns.org:3002` 或本机回环地址（`http://127.0.0.1`、`http://localhost`，仅用于本地 mock 测试/联调），拒绝其他域名、路径、查询参数和账号密码。
- 工具定义严格使用 DSH 0.3 支持的 JSON Schema 子集（`type`/`properties`/`required`/`additionalProperties`/`items`/`enum`/`description`），并声明必填的 `output.schema` 与纯函数 `output.render`。

### 本地 mock 联调（不联网、不产生费用）

```powershell
$env:QAI_MOCK_TOKEN = 'nap_' + ('a' * 30)   # 合成测试令牌，不是真实令牌
node tools/mock-qai-site.mjs --port 3910 --scopes checkin:read,checkin:write,profile:read,api_key:read,api_key:write --one-time-key
```

然后在隔离的 DSH profile 里覆盖对应插件行的 `config.baseUrl: http://127.0.0.1:3910`（同时重述 `enabled`、`timeoutMs`）即可联调。客户正式使用时不需要也不应修改 `baseUrl`。

### 验证记录

- 自动化测试与隔离干净 DSH 0.3.0-rc.4 真机验证记录：`docs/verification-2026-12-19.md`
- 真机截图：`docs/screenshots/`；隔离 profile 组合配置节选：`docs/evidence/`
- 本地验证辅助工具：`tools/dsh-ui.mjs`（独立 Edge headless + CDP 驱动设置页，仅用于隔离验证）

### 已知限制与站点联调项

1. **签到专用权限 `checkin:read` / `checkin:write`**：插件已按专用权限实现并优先按此校验；需要站点侧上线这两个 scope（旧 `wallet:read` / `wallet:write` 兼容期内仍可用）。站点上线后请做一次真机联调：在 `/security` 只勾 `checkin:read`、`checkin:write`、`profile:read` 生成令牌，验证查询与签到成功；未上线前用 `tools/mock-qai-site.mjs` 验证逻辑（见 `docs/` 验证记录）。
2. **新建密钥「展示一次」**：站点当前 `POST /api/token/` 只返回 `{success:true}`，不返回完整密钥；插件不申请 `api_key:reveal`，所以在当前站点上新建后会提示到官网「API 密钥」页面复制完整密钥。若站点后续在新建响应里一次性返回明文（例如 `data.key` 或 `data.token`），插件会自动识别并在设置页展示一次（本地 mock 已按该行为验证）。
3. **密钥列表的「剩余额度」**：列表暂未换算成人民币，显示站点额度原始数值；无限额度显示为「无限额度」。新建时按金额设置额度会用 `/api/status` 的汇率自动换算。
4. **订阅专用权限 `subscription:read` / `subscription:write`**：插件已按专用权限实现（读订阅/窗口/重置卡需要 read；两个开关写回需要 write），未上线前已用本地 mock 验证读、写、权限不足、无订阅与重置卡为 0 的情况。站点上线后请用真实测试账号做一次「只勾 subscription:read/write」联调：① 查看订阅/窗口/重置卡；② 切换两个开关并读回核对；③ 只有 `subscription:read` 时保存令牌仍可看，开关提示不可修改。
5. **用量权限 `usage:read` 与聚合延迟**：用量版只读 `GET /api/log/self`、`GET /api/data/self`，需要 `usage:read`（缺权限时会提示去 `/security` 补勾）。`/api/data/self` 的日/模型聚合在站点侧是周期汇总，刚发生的请求可能暂未进入聚合；聚合接口不可用时页面会按最近 50 条日志统计并明确提示“可能不完整”。插件不确定、也不展示任何模型的上下文上限，阈值提示只是经验提醒。
6. **单账号单站点**：每个插件只保存一个访问令牌；多账号/多站点暂不支持。
7. **DSH 0.3 仍是 rc**：`engines.dsh` 锁定 `>=0.3.0-rc.1 <0.4.0`；DSH 升级后如出现不兼容，请先在插件页查看提示，不要手改 profile。

---

## 十、发布 / GitHub

仓库地址：`https://github.com/xfjsssq/dsh-qai-plugins`。Release 附件为 6 个 `.tgz` 与 `SHA256SUMS.txt`（v0.2.0 新增订阅版，v0.3.0 新增用量版）。

发布新版本时（本机需已 `gh auth login`）：

```powershell
pwsh -File tools/publish-github.ps1 -Version 0.3.0
```

脚本会推送仓库、按 `docs/` 里的版本说明创建 Release 并上传 6 个 `.tgz` 与 `SHA256SUMS.txt`。脚本不会读取或打印任何令牌。

---

## 十一、许可证

MIT，见 [LICENSE](LICENSE)。
