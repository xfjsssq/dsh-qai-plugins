# DSH Q AI 小助手插件第一版 · 测试与真机验证记录

> 日期：2026-12-19（Asia/Shanghai）
> 版本：`0.1.0` · 4 个安装包（3 个独立版 + 合集）
> 性质：隔离干净 DSH profile 真机验证；**未触碰** `C:\Users\17768\.dsh\profiles\desktop`；**未修改站点代码**；**未使用任何真实令牌/密钥**、**未签到真实用户**、**未产生上游费用**。
> 验证环境：Windows；DSH Desktop `0.3.0-rc.4`（`D:\Agent\Agent\DSH desktop\azb`，CLI `...\resources\runtime\cli\bin\dsh.cmd`，pnpm 11.28.5，DSH 内置 Node 24.22.3）；测试/打包用本机 Node `v24.15.0`；界面驱动用独立 profile 的 Edge headless + CDP。

---

## 0. 结论摘要

| 项目 | 结果 |
|---|---|
| 自动化测试（unit + host 集成 + package 静态） | **46 / 46 通过** |
| 静态验收（`tools/verify-static.mjs`） | **66 项全部通过** |
| 4 个 `.tgz` 安装包（官方 `dsh.cmd plugin add` 安装到隔离干净 profile） | **全部退出码 0，宿主加载成功** |
| 设置页（`settings.section`）真机渲染（3 个独立版 + 合集） | **通过**（见 `docs/screenshots/`） |
| 模型工具在真实宿主注册表可见（`ctx.tools.get` 校验） | `qai_checkin`、`qai_announcements`、`qai_keys` 均 `visible` |
| 令牌只存 DSH 凭据存储、不进日志/DOM/工具输出/仓库 | **通过**（隔离 `DSH_HOME` 全盘扫描仅 `.credentials.yaml` 命中合成测试令牌） |
| 公告匿名请求、不触碰个人已读状态、纯文本安全渲染（含真实站点 35 条公告） | **通过** |
| **签到绝无自动/定时** | 源码/客户端静态断言无 `setInterval`/`setTimeout`；真实宿主加载后 mock 收到 0 次请求；仅点击按钮触发 1 次 POST |
| GitHub 推送 / Release | **阻塞**：本机 `gh auth status` 未登录；本地 git 仓库、提交、tag、4 个 tgz 与 `SHA256SUMS.txt` 已就绪，待用户授权 `gh auth login` 后运行 `tools/publish-github.ps1` |

---

## 1. 交付物与指纹（最终构建）

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dist/dsh-qai-checkin-0.1.0.tgz` | 38,069 B | `2f1deb8d42e33d61cc8db211ec69358c0990c4a582351a2564d05cc4a84492d1` |
| `dist/dsh-qai-announcements-0.1.0.tgz` | 37,072 B | `1bb36e049a422e014b7e2df5c4fff502860b767ffed009bf61124150a4494b3f` |
| `dist/dsh-qai-keys-0.1.0.tgz` | 38,019 B | `d590e4eecfb1af55bb3e28ea7bb39fd823b609b9c15aff925a55abf7a40999f2` |
| `dist/dsh-qai-all-0.1.0.tgz` | 38,215 B | `d821a73b1a9c21abacb33a3a54fd5d9bcbd68da38003ef476331ab549ecfe854` |

- 校验文件：`dist/SHA256SUMS.txt`
- 客户文档：根目录 `README.md`；每个包内 `packages/*/README.md`
- 发布说明：`docs/release-notes-v0.1.0.md`
- 真机证据：`docs/screenshots/`（13 张）、`docs/evidence/`（隔离 profile 组合配置节选）

---

## 2. 自动化测试

```powershell
cd D:\Agent\zhonzhuan\new-api\dsh-qai-plugins
node tools/build-packages.mjs --check
node --test test/unit.test.mjs test/host.test.mjs test/package.test.mjs
node tools/verify-static.mjs
```

结果：`tests 46 / pass 46 / fail 0`；`verify-static` 66 项全部通过。

覆盖内容：

- **单元**（`test/unit.test.mjs`）：令牌格式（拒绝 `sk-`、空值、空白、过短、超长；接受 `Bearer` 前缀）、错误映射（401 过期/无效/旧令牌、403 缺少 scope 指出具体权限名、已签到、未开启签到、Turnstile、签到失败、限流、5xx、密钥上限、名称过长、record not found 等）、`redactText`/脱敏、baseUrl 白名单校验（官方 https / 本机回环 http；拒绝其他域名、路径、查询参数、账号密码）、上海时区日期、额度换算（`quota/500000*7.3`）、签到数据归一化与白名单字段、密钥脱敏、公告 HTML→纯文本转换、底层 `qaiRequest`（匿名不带 Authorization、304、业务失败、网络错误、超时、无令牌、`redirect:'error'`）。
- **宿主集成**（`test/host.test.mjs`，真实本地 HTTP mock 站点，不联网）：4 个包分别与合并挂载；令牌保存/验证/更换/清除；签到手动触发、幂等（已签不发 POST）、并发“已签到”业务错误、断网后只 GET 对账（服务端已记账 → 成功；未记账 → `CHECKIN_UNCERTAIN` 且不重试 POST）、Turnstile 开启拒绝代签、站点关闭签到、legacy `wallet:read/write` 兼容与关闭兼容后只认 `checkin:*`、过期/权限被收回的人话提示；公告匿名（断言 mock 收到的请求 `authPresent=false`）、缓存、ETag/304、刷新失败保留旧缓存 `stale`、首次失败人话错误、XSS 内容被转成纯文本；密钥保存只接受 `api_key:read/write`、列表强制脱敏、新建两种站点行为（不返回明文 → 引导官网复制；一次性返回明文 → 只在该次响应展示）、按金额换算额度、上限/名称/删除错误、**不调用 reveal 接口**；合集单令牌、部分权限缺失保存并警告、公告始终匿名；路由安全（非 owner 403、缺 JSON Content-Type 415、请求体 > 16 KB 413、非法 JSON 400、方法 405、未知路径 404、无 CORS 头）；`enabled:false` 零注册；baseUrl 非法加载即失败；凭据服务缺失人话报错；3 独立版共存、合集与独立版重复工具跳过不崩溃；卸载回收路由/工具；**所有响应/工具输出/日志均断言不含令牌与完整密钥**。
- **包与静态**（`test/package.test.mjs`）：`engines.dsh: >=0.3.0-rc.1 <0.4.0`、零依赖、无 `scripts`（无 prepare/install/postinstall）、`dsh.bundle.patch`、`dsh.client.platform='web'`、exports/files 完整；生成物与 `shared/` 一致；`client.js` 语法与 classic bundle 模块 id、slots 注册；全部 JS `node --check`；**包内无任何定时器**、无危险 DOM/求值 API、无浏览器持久化、无 reveal 接口调用；仓库源码/文档防泄漏扫描（`nap_` 长串、`sk-` 长串、GitHub/AWS 令牌、私钥块均 0 命中）；tgz 内容与 SHA-256 复核。

---

## 3. 真机验证环境与隔离措施

- **隔离 `DSH_HOME`**：`%TEMP%\qai-dsh-verify\home`（独立临时目录，仅用于本次验证）。
- **未触碰用户桌面 profile**：所有命令都带 `DSH_HOME=<隔离目录>` 与独立 `--profile qai-*`；验证后只读核对 `C:\Users\17768\.dsh\profiles\desktop\package.json`：修改时间仍为 `2026-12-18 13:40:28`（早于本任务），内容不含 `qai`。
- **浏览器**：独立 user-data-dir 的 headless Edge（CDP 127.0.0.1:9346），仅访问隔离 DSH 实例。
- **三个隔离 profile**（均通过官方 CLI `dsh.cmd --profile <name> --from-default-profile web` 创建 + `dsh.cmd plugin --profile <name> add <tgz>` 安装，退出码均为 0）：

| profile | 安装的安装包 | 上游地址 | 用途 |
|---|---|---|---|
| `qai-indiv` | `dsh-qai-checkin`、`dsh-qai-announcements`、`dsh-qai-keys`（3 个独立 tgz） | 本地 mock `http://127.0.0.1:3911`（`--one-time-key` 模式） | 3 个独立版：安装、共存、界面、交互、工具可见性 |
| `qai-all` | `dsh-qai-all`（合集 tgz） | 本地 mock `http://127.0.0.1:3912`（默认不返回一次性明文，模拟当前站点） | 合集：单令牌三功能、界面、工具、与当前站点新建密钥行为 |
| `qai-real` | `dsh-qai-announcements`（公告版 tgz，**默认官方 baseUrl，未覆盖**） | 真实 `https://api.helloltq.dpdns.org:3002`（**仅匿名只读 `GET /api/announcements`**） | 验证默认配置只连 Q AI 主入口且真实公告可读 |

> `qai-indiv` / `qai-all` 的 profile `cordis.patch.yml` 仅覆盖对应插件行的 `config.baseUrl` 到本机 mock（并重述 `enabled`、`timeoutMs`），这是只为本地测试使用的显式回环配置；客户默认配置仍固定官方地址（见 `qai-real` 证据：`baseUrl = https://api.helloltq.dpdns.org:3002`）。

- **mock 测试令牌**：验证全程使用运行时合成的测试令牌（`nap_mockVerifyTokenA…` / `nap_mockVerifyTokenB…`，非真实令牌、在真实站点无效），从未使用或输出任何真实用户/管理员令牌。
- **安装与组合配置证据**：`docs/evidence/dump-config-profile-{A,B,C}-qai-rows.txt`（`--dump-config` 节选）。

---

## 4. 真机验证用例与结果

### 4.1 三个独立版（profile `qai-indiv`）

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| A1 | 官方 CLI 安装 3 个 tgz 到干净 profile，bundle 列表追加 3 项 | 通过，exit 0，3 个包均在 `dsh.profile.bundles` | `dump-config-profile-A-qai-rows.txt` |
| A2 | 设置页出现「Q AI 签到」「Q AI 公告」「Q AI 密钥」三个入口，点击可渲染各自页面 | 通过 | `screenshots/01-settings-nav.png`、`02-checkin-bound.png` |
| A3 | 签到页未绑定时提示绑定；填 `sk-` 开头字符串点「保存并验证」→ 人话报错，不保存 | 通过：提示“这是模型 API 密钥（sk- 开头），不是访问令牌…”，`configured=false`，mock 收到 0 次请求 | 运行记录（A8 计划） |
| A4 | 粘贴合成测试 token → 保存并验证 → 提示已保存并显示脱敏预览；输入框消失；页面 DOM 不含完整令牌 | 通过：`nap_mockV••…efgh`，`domHasToken=false`，宿主 `/token` 响应仅 `configured/source/writable/masked` | `02-checkin-bound.png` |
| A5 | 签到状态：今日未签到、当前额度总 ¥29.20 / 钱包 ¥21.90 / 限时 ¥7.30 | 通过 | `02-checkin-bound.png` |
| A6 | 点「立即签到」：提示“签到成功，获得约 ¥2.19 限时额度。”；状态变今日已签到、奖励约 ¥2.19、额度变 ¥31.39 / ¥9.49；按钮置灰；mock `POST /api/user/checkin` 恰好 1 次 | 通过 | `03-checkin-done.png`；mock 请求统计 |
| A7 | **重启 DSH** 后：签到/密钥令牌仍从本机 DSH 凭据存储读取（`已绑定` + 脱敏），今日已签到与奖励保持；无需重新输入 | 通过（重启前重新安装最终包后再次验证） | `04-checkin-after-restart.png` |
| A8 | 公告页：mock 5 条公告；无需令牌卡片；匿名请求（mock `authPresent=false`）；含 `<img onerror>`/`<script>` 的公告被转纯文本，DOM 中 `img` 数量 0、`window.__dqXss` 未触发；长公告折叠/展开 | 通过：警告条无标签文本“安全提醒：… 与 应当按纯文本显示。”，`imgCount=0` | `05-announcements-mock.png` |
| A9 | 密钥页：列表只显示脱敏密钥（`sk-xxxx**********xxxx`），无完整密钥、无令牌 | 通过：1 行 `existing-key / 启用 / sk-67bb**********c54a / 无限额度 / 创建于 2026-12-18` | A8 计划与 final smoke 输出 |
| A10 | 新建密钥（mock 开启一次性明文）：出现「新密钥（只显示这一次）」提示框，`sk-` 开头 51 字符完整密钥；列表仍是脱敏值且不含完整密钥；点「我已保存，关闭」后完整密钥从 DOM 消失；刷新列表后仍不出现 | 通过：`newKeyLen=51`、`fullKeyInMaskedList=false`、`boxGone=true`、`fullKeyStillInDom=false` | `06-keys-newkey-once.png`、`07-keys-final.png` |
| A11 | 删除密钥：第一次点变「确认删除？」，第二次点删除成功并更新列表 | 通过：行数 2→1，提示“密钥「ui-key-2」已删除。” | 运行记录 |
| A12 | mock 全程请求审计：`revealCalls=0`，无 `POST /api/token/:id/key` / `batch/keys`；`GET /api/status` 与 `GET /api/announcements` 均匿名（`authPresent=false`）；`POST /api/user/checkin` 仅 1 次 | 通过 | mock `/__mock/state` 汇总 |
| A13 | 3 个包 `/health`（页面同源 fetch）：`tools` 与 `toolVisibility` 均为对应工具 `visible`；`autoCheckin=false`；`/token` 响应不含完整令牌 | 通过：`qai_checkin`、`qai_announcements`、`qai_keys` 全部 `visible` | A15 计划输出 |
| A14 | 未经 DSH 登录凭据直接请求 `http://127.0.0.1:3091/dsh-qai-*/api/health`、`POST /token` | 通过：全部被 DSH 宿主拒绝（HTTP 401 `unauthorized`） | 直连测试输出 |

### 4.2 合集（profile `qai-all`）

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| B1 | 设置页只出现「Q AI 小助手」；页面标题、三个标签（签到/公告/密钥）、5 个 scope 提示齐全 | 通过 | `08-all-in-one-bound.png` |
| B2 | 保存全权限测试令牌：验证通过无警告；`已绑定` + 脱敏；DOM 无完整令牌 | 通过：`tokenMsg=令牌已保存（nap_mockV••…efgh）。`、`warnings=false`、`domHasToken=false` | `08-all-in-one-bound.png` |
| B3 | 签到标签：今日未签到 → 点「立即签到」→ 成功约 ¥2.19；状态/奖励/按钮更新；mock `POST /api/user/checkin` 仅 1 次 | 通过 | `09-all-checkin-done.png` |
| B4 | 公告标签：5 条公告、HTML/XSS 转纯文本、DOM 无 `img`、未执行脚本；即使已绑定令牌，公告请求仍匿名（mock `authPresent=false`） | 通过 | `10-all-announcements.png`；mock 请求统计 |
| B5 | 密钥标签（**当前站点行为**：mock 新建不返回明文）：新建成功但**不出现**完整密钥框，黄色提示“密钥已创建，但站点当前版本没有在新建时返回完整密钥。请打开 Q AI 网站「API 密钥」页面复制完整密钥；本插件没有申请 api_key:reveal 权限，不会读取完整密钥。”；列表只显示脱敏值；DOM 无完整 key；`revealCalls=0` | 通过 | `11-all-keys-fallback.png` |
| B6 | 删除密钥（确认两步）→ 行数 2→1 | 通过 | `12-all-keys-final.png` |
| B7 | `/dsh-qai-all/api/health`：3 个工具均 `visible`，`skippedTools=[]`，`autoCheckin=false`；`/dsh-qai-checkin/api/health` 在该 profile 为 404（只装了合集）；`/dsh-qai-all/api/token` 不含令牌 | 通过 | 运行记录 |
| B8 | 重启 DSH 后再次打开：令牌持久化（`已绑定`），签到标签显示今日已签到与奖励；公告/密钥标签正常 | 通过（最终包 smoke） | `10-all-announcements.png`、mock 状态 |

### 4.3 真实 Q AI 主入口只读验证（profile `qai-real`，公告版默认配置）

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| C1 | 不覆盖 `baseUrl`；`/health` 返回 `baseUrl = officialBaseUrl = https://api.helloltq.dpdns.org:3002`、`tokenRequired=false`、工具 `qai_announcements` `visible` | 通过 | 运行记录 |
| C2 | 真实 `GET /api/announcements`（匿名、只读）：返回 **35 条**站点公告并渲染；公告中的 `<b>`/`<br>` 等 HTML 已转成可读纯文本（首条“Q-minimax-m4 降价 · 官方直连 … 输入 ¥2 / 输出 ¥10 / 缓存命中 ¥0.05…”），页面无 `<b>`/`<br>` 标签文本、无 `img`、无令牌输入框 | 通过 | `13-real-site-announcements.png` |
| C3 | 仅访问了公开只读公告接口；无令牌、无写请求、无签到、无上游费用 | 通过 | mock/站点请求均为匿名 GET |

> 截图说明：`06-keys-newkey-once.png` 里的 `sk-…` 是本地 mock 生成的合成密钥，在真实站点无效，仅用于演示「只显示一次」交互。

---

## 5. 令牌与密钥不泄漏核对

1. **隔离 `DSH_HOME` 全盘扫描（33 个文件，排除 `node_modules`）**：两个合成测试令牌只命中了 `<DSH_HOME>\.credentials.yaml` 一个文件；未出现在 profile 配置、日志、会话或其他文件中。
2. **凭据引用名**（只看键名，不读值）：`.credentials.yaml` 中 `QAI_CHECKIN_ACCESS_TOKEN`、`QAI_KEYS_ACCESS_TOKEN`、`QAI_ASSISTANT_ACCESS_TOKEN` 均存在（来源 `file`）。
3. **页面/DOM**：保存后输入框卸载，`document.documentElement.innerHTML` 不含完整令牌（A4/B2）；`/dsh-qai-*/api/token` 响应只有 `configured/source/writable/masked`。
4. **日志**：宿主日志统一经 `redactText` 脱敏；自动化测试断言日志不含令牌/Bearer 头；隔离实例未出现含令牌的插件日志。
5. **工具输出**：`qai_checkin`/`qai_announcements`/`qai_keys` 输出为白名单字段，测试断言不含令牌与完整 `sk-` 密钥。
6. **完整密钥接口**：mock 记录 `revealCalls = 0`，且日志中无 `/api/token/:id/key`、`/api/token/batch/keys` 请求。
7. **未触碰真实用户**：未使用任何真实 Q AI 账号/令牌；未调用真实签到/密钥写接口；真实站点只做了匿名只读公告 GET。

---

## 6. 验证过程中发现并修复的问题

| 问题 | 现象 | 修复 | 复验 |
|---|---|---|---|
| 宿主侧凭据服务获取过早 | 真机首次保存令牌报“DSH 凭据服务不可用”；原因是 `apply` 时 `ctx.get('credentials')` 仍为 `undefined`（假 ctx 单测发现不了） | 改为每次操作时惰性 `getCredentials()`（`shared/plugin.js` + `shared/token.js`） | 重装并重启隔离 DSH 后保存/读取/重启持久化全部通过 |
| 密钥名称输入框高度异常 | 密钥版/合集「密钥名称」输入框被纵向拉高（约 200px），因 `.dq-input{flex:1 1 240px}` 在纵向 flex 容器里生效 | 增加 `.dq-form-field .dq-input{flex:0 0 auto;width:100%;min-width:0}` | 真机复测高度 39px，截图 `06` 正常 |
| 真实公告 HTML 标签原样显示 | 真实站点公告正文含 `<b>`、`<br>`，直接显示较乱 | 宿主侧 `htmlToPlainText`：先移除 `script/style` 整段，`<br>`/块级闭合转换行，其余标签去除，再解码常见实体；客户端仍只用 React 文本节点渲染 | 自动化测试 + mock 页面 + 真实站点 35 条公告复验（无标签、无脚本执行） |

**与插件无关的干净 profile 基线噪声**：隔离干净 profile 中页面控制台有 6 条核心会话槽位报错（`conversation.composer.bar` / `conversation.session` 的 `sessions service unavailable`、`signal is aborted without reason` 等），均不含 `dsh-qai` 字样，来自空白 profile 的会话服务，不影响插件设置页与路由；另有空白 profile 的“预览版说明”“开始使用（登录/添加 API Key）”引导弹窗，已按正常交互关闭。

---

## 7. 联调项与遗留事项

1. **签到专用权限 `checkin:read` / `checkin:write`（并行站点任务）**：验证时线上站点尚未上线这两个 scope，因此签到逻辑用本地 mock 按“只认 `checkin:read/write`（关闭 legacy）”和“兼容 `wallet:read/write`”两种模式验证通过，插件对 403 的提示会指出缺失的具体权限。**站点上线后需做的联调**：用真实测试账号在 `/security` 只勾 `checkin:read`、`checkin:write`、`profile:read` 生成令牌，在隔离 profile 中验证：① 保存令牌通过；② 查询今日签到与额度；③ 同一令牌缺少 `checkin:write` 时 POST 返回 403 且提示包含 `checkin:write`；④ 旧 `wallet:read/write` 令牌在兼容期内仍可用。**未签到任何真实用户**。
2. **新建密钥一次性明文**：站点当前 `POST /api/token/` 不返回完整密钥，真机 `qai-all` 已验证会提示到官网复制（不申请 `api_key:reveal`）；mock `--one-time-key` 已在 `qai-indiv` 真机验证“一次性展示 + 关闭/刷新后消失”。若站点后续支持新建响应返回明文（`data.key`/`data.token` 等），插件无需改动即可自动展示一次；建议站点侧有变更后做一次真机确认。
3. **真实测试账号令牌联调**：按要求未使用真实用户令牌做写操作；签到/密钥写流程的真机验证基于本地 mock。上线前如需要，可用专用测试账号做一次只读 + 一次签到 + 一次新建/删除测试密钥的联调（会改动测试账号数据，需用户/站点确认）。
4. **GitHub 仓库与 Release**：`gh auth status` 显示未登录，无法创建远程仓库/Release。本地 git 仓库已初始化并提交（含 4 个 tgz、`SHA256SUMS.txt`、README、测试与本文档）；用户完成 `gh auth login` 授权后运行 `pwsh -File tools/publish-github.ps1` 即可创建 `xfjsssq/dsh-qai-plugins` 并上传 Release 附件。本任务未向用户索要或打印任何 GitHub token。
5. **DSH 版本**：仅在 `0.3.0-rc.4`（Windows）实测；`engines.dsh` 锁定 `>=0.3.0-rc.1 <0.4.0`，后续 rc/正式版发布后建议回归一次。
6. **已知产品取舍**：单账号单站点；密钥列表剩余额度显示站点额度原始数值；`qai_keys` 工具只读（新建/删除仅在设置页操作，避免完整密钥进入模型上下文）；合集与同功能独立版不建议同时安装（重复工具会跳过并记日志，已测试不崩溃）。

---

## 8. 收尾与清理

- 所有隔离 DSH 实例（3091/3092/3093）、本地 mock（3911/3912）、headless Edge（9346）已停止；端口无残留监听。
- 验证用临时目录 `%TEMP%\qai-dsh-verify`（含隔离 `DSH_HOME` 与合成令牌）在证据复制完成后已删除。
- 用户真实 `desktop` profile 与 `C:\Users\17768\.dsh\.credentials.yaml` 全程未写入。
