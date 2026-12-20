# v0.2.0（订阅功能）测试与真机验证记录

> 日期：2026-12-20（Asia/Shanghai）
> 版本：`0.2.0`（在 v0.1.0 基础上新增订阅功能，保留签到版/公告版/密钥版）
> 性质：隔离干净 DSH profile 真机验证；**未修改站点代码**；**未使用任何真实令牌/密钥**、**未签到真实用户**、**未产生上游费用**；除本阶段另行要求的 desktop 合集升级外，未动用户其它配置。
> 环境：Windows；DSH Desktop `0.3.0-rc.4`（`D:\Agent\Agent\DSH desktop\azb`，CLI `...\resources\runtime\cli\bin\dsh.cmd`，pnpm 11.28.5）；本机 Node `v24.15.0`；界面用独立 profile 的 headless Edge + CDP。

---

## 0. 结论摘要

| 项目 | 结果 |
|---|---|
| 自动化测试（unit + host 集成 + subscription 专项 + package 静态） | **56 / 56 通过** |
| 静态验收（`tools/verify-static.mjs`） | **82 项全部通过** |
| 5 个安装包（新增 `dsh-qai-subscription`，其余 4 个保留） | 全部生成并写入 `dist/SHA256SUMS.txt` |
| 隔离干净 profile 官方 CLI 安装订阅版/合集 | **退出码 0，宿主加载成功** |
| 订阅设置页（`settings.section`）真机渲染 | 独立「Q AI 订阅」与合集「Q AI 小助手 → 订阅」均正常（见 `docs/screenshots-v02/`） |
| 订阅工具 `qai_subscription` 在真实宿主注册表 | 独立订阅包注册 `visible`；同 profile 另装合集时订阅工具在独立包中可见，合集不重复注册（按设计去重） |
| 两个开关真实写回并读回核对 | 通过：`auto_refill_card`、`window_overflow_to_wallet` 均可切换，保留 `billing_preference` 与另一开关当前值 |
| 无订阅 / 重置卡为 0 / 缺写权限 | 页面与工具均优雅提示；缺写权限仍可看，开关提示不可修改 |
| 不输出真实令牌/密钥 | 通过：仅使用合成 mock 令牌；DOM/响应/工具输出均无完整令牌；密钥接口仍 `revealCalls=0` |
| 既有功能回归（签到/公告/密钥） | 通过：合集 4 标签可切换，公告匿名、密钥脱敏、签到只手动触发 |

---

## 1. 交付物与指纹

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dist/dsh-qai-checkin-0.2.0.tgz` | 45,216 B | `1afe4ebad9db4980749c95c90f5e00746e435a2f83de0612213365224a2954f8` |
| `dist/dsh-qai-announcements-0.2.0.tgz` | 44,220 B | `46a0918a323b01ed0517330dc6a6226c8101d037b54f9c1fd148194c0861b3e9` |
| `dist/dsh-qai-keys-0.2.0.tgz` | 45,132 B | `e75e8757d50926a2ef82c10a11ebf61dc026b5a71e3fe6d127b84977c077988d` |
| `dist/dsh-qai-subscription-0.2.0.tgz` | 45,325 B | `fb67acad01d2069324950e25196666b81ce750c2a209a27efab96665245f5f36` |
| `dist/dsh-qai-all-0.2.0.tgz` | 45,785 B | `c66b2a6f55ffd2f93dea12459eefee48284c8f853d96c22315c0a219e3194a72` |

- 客户文档：根目录 `README.md`（新增订阅章节、权限表、错误说明、接口清单）、`packages/dsh-qai-subscription/README.md`、`packages/dsh-qai-all/README.md`（合集新增订阅标签与 `subscription:*` 权限）。
- Release 说明：`docs/release-notes-v0.2.0.md`。
- 真机证据：`docs/screenshots-v02/`（6 张）、`docs/evidence-v02/`（隔离 profile 配置节选与包清单）。

---

## 2. 自动化测试

```powershell
cd D:\Agent\zhonzhuan\new-api\dsh-qai-plugins
node tools/build-packages.mjs --check
node --test test/unit.test.mjs test/host.test.mjs test/subscription.test.mjs test/package.test.mjs
node tools/verify-static.mjs
```

结果：`tests 56 / pass 56 / fail 0`；`verify-static` 82 项全部通过。

新增 `test/subscription.test.mjs` 覆盖（10 项）：

1. `normalizeSubscriptionSelf` / `normalizeRefill`：`plan_title`、周/5h 已用与剩余百分比、重置时间、`billing_preference`、两个开关、字段缺失/无窗口/无重置卡。
2. 订阅版注册、`health`、`toolVisibility`、缺令牌/无效令牌/过期/缺 `subscription:read` 的拒绝与人话提示。
3. 只读视图：生效套餐名、周/5h 百分比与重置时间、重置卡张数、两个开关当前值、购买链接。
4. **缺 `subscription:write`**：仍可查看，保存令牌时给出“订阅开关不可修改”的警告；`can-write=false`；开关写回返回 403 并指出缺少 `subscription:write`，不改变开关状态。
5. **两个开关写回**：分别切换 `autoRefillCard` 与 `windowOverflowToWallet`，断言写回携带当前 `billing_preference`（`priority_limited`）与另一开关当前值，保存后重新读取核对，两个开关不会互相重置，`billing_preference` 不被重置。
6. **写后字段未生效**：模拟服务端异常，断言插件回滚到修改前状态并提示 `PREFERENCE_VERIFY_FAILED`。
7. **写接口业务失败**：人话提示“开关没有保存成功”，本地偏好不变。
8. **无订阅 + 重置卡为 0**：页面 `暂无生效订阅`、窗口“站点未提供”、重置卡 0 张；工具同样输出，购买链接正确。
9. **工具只读**：完整订阅下输出 plan_title、周/5h 百分比与重置时间、重置卡与开关；非法 action 不改开关、不产生上游 PUT。
10. **合集订阅集成**：`features` 与工具列表含 `qai_subscription`，令牌 probe 含订阅读/写检查，合集开关写回通过。

其它既有测试保留并随新功能更新期望（合集 4 个工具、独立版共存、卸载回收、匿名公告、密钥脱敏等）。

---

## 3. 真机验证（隔离干净 DSH profile）

- 隔离 `DSH_HOME`：`%TEMP%\qai-dsh-v02-verify\home`（本次验证专用，结束后删除）。
- 两个 profile（均由官方 `dsh.cmd --profile <name> --from-default-profile web` 创建 + `plugin add <tgz>` 安装，退出码均 0）：
  - `qai-sub`：安装 `dsh-qai-subscription-0.2.0.tgz` + `dsh-qai-all-0.2.0.tgz`，mock 上游 `http://127.0.0.1:3921`（含生效订阅、重置卡 2+1、两个开关初始均关）。
  - `qai-sub-empty`：仅安装 `dsh-qai-subscription-0.2.0.tgz`，mock 上游 `http://127.0.0.1:3922`（`--no-subscription`，无订阅、无窗口、重置卡 0）。
- 组合配置证据：`docs/evidence-v02/dump-config-subscription-rows.txt`（两条插件行均 `enabled: true`、mock 回环 baseUrl；客户默认配置仍为官方地址）。
- mock 令牌为合成测试令牌（非真实令牌、真实站点无效），未使用任何真实用户/管理员令牌。

### 用例与结果

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| S1 | 订阅独立版：设置页出现「Q AI 订阅」，令牌 scope 提示为 `subscription:read`、`subscription:write`；未绑定时提示绑定 | 通过 | `screenshots-v02/01-subscription-initial.png` |
| S2 | 保存令牌：校验通过并显示脱敏预览；输入框消失；DOM 无完整令牌 | 通过 | `02-subscription-bound.png` |
| S3 | 生效订阅展示：`Claude 系列 · Pro`、生效中、订阅数 1 | 通过 | `02-subscription-bound.png` |
| S4 | 周额度：已用 2.9% / 剩余 97.1% / 重置时间；5 小时窗口：已用 14.6% / 剩余 85.4% / 重置时间（与站点字段一致，未换算金额） | 通过 | `02-subscription-bound.png`、`04-subscription-switches-on.png` |
| S5 | 重置卡：5 小时 2 张、周额度 1 张、自动使用状态开关 | 通过 | `02-subscription-bound.png` |
| S6 | 点「限额后自动使用重置卡（优先于扣余额）」开关：提示“开关已保存并核对生效。”，`aria-checked` 变 true，`autoRefillCard=true`、重置卡自动使用状态变“开”；另一开关不变 | 通过 | `03-subscription-switch1-on.png` |
| S7 | 点「5 小时窗口用完后继续使用余额」开关：同样保存并核对生效，两个开关均为 true；`billing_preference=standard` 保留 | 通过 | `04-subscription-switches-on.png` |
| S8 | 合集：设置页只有「Q AI 小助手」；标签为「签到 / 公告 / 密钥 / 订阅」；订阅标签内套餐名、周额度、重置卡与两个开关状态与独立版一致（独立版先注册订阅工具，合集去重） | 通过 | `05-all-in-one-subscription-tab.png` |
| S9 | 合集绑定同一 mock 令牌后 4 个标签回归：公告 5 条且无 img、密钥列表仅脱敏值、签到今日未签且额度正常 | 通过 | S9 运行记录 |
| S10 | 无订阅场景（独立版）：显示“暂无生效订阅”，购买链接指向 `https://api.helloltq.dpdns.org:3002/subscription`；周/5h 窗口提示“站点未提供…”，重置卡 0 张、自动使用关；两个开关仍可按预期保存并核对 | 通过 | `06-subscription-empty.png` |
| S11 | mock 请求审计：两个开关写回均为 `PUT /api/subscription/self/preference`（mock 返回 `billing_preference=standard`），无 reveal 接口调用、无购买/支付接口调用；公告与 `/api/status` 均匿名 | 通过 | mock `/__mock/state` 汇总 |

---

## 4. 验证中发现并修复的问题

| 问题 | 原因 | 修复 |
|---|---|---|
| mock 站点默认令牌 scopes 未包含订阅权限 | 新增订阅路由后 mock CLI 默认 scopes 仍是 v0.1.0 列表，导致真机保存令牌报“缺少 subscription:read” | `tools/mock-qai-site.mjs` 默认 scopes 加入 `subscription:read,subscription:write`（并新增 `--no-subscription` 场景），重启 mock 后验证通过 |
| 同一 profile 同时安装订阅独立版与合集时订阅工具归属 | 工具名相同，先注册的独立版占用 `qai_subscription`，合集按设计跳过重复工具（不崩溃） | 属预期去重行为；验证中确认独立版工具 `visible`、合集 `skippedTools=['qai_subscription']`，两者页面均可用；README 已说明不建议同功能重复安装 |

## 5. 联调项与遗留事项

1. **站点订阅专用权限**：`subscription:read` / `subscription:write` 由并行站点任务上线；本阶段验证使用本地 mock（含无订阅、缺写权限、0 重置卡、写后未生效回滚）。站点上线后需用真实测试账号做一次「只勾 subscription:read/write」联调：读取订阅/窗口/重置卡、切换两个开关并读回核对、只有 read 时开关提示不可修改。未使用真实令牌做写操作。
2. **窗口字段缺失**：站点未配置窗口时页面/工具显示“站点未提供”，不估算百分比；`reset_at=0` 表示暂无消费/窗口未开始计时。
3. **既有 v0.1.0 行为未变**：签到仍只手动触发、公告仍匿名、密钥仍不申请 `api_key:reveal`；合集默认 baseUrl 仍为官方地址（验证仅在隔离 profile 覆盖为 mock）。
4. **本阶段另一个独立步骤**：本机正式 desktop profile 的合集从 0.1.0 升级到 0.2.0 的备份与结果记录见 `dsh-qai-desktop-backup-20261220-133337\install-record-v0.2.0.md`（不重启 DSH，由用户自行重启并 Ctrl+F5）。
