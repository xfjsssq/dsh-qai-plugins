# v0.3.0（最近使用情况 / 用量日志）测试与真机验证记录

> 日期：2026-12-20（Asia/Shanghai）
> 版本：`0.3.0`（在 v0.2.0 基础上新增用量功能，保留签到/公告/密钥/订阅全部行为）
> 性质：隔离干净 DSH profile 真机验证；**未修改站点代码**；**未使用任何真实令牌/密钥**、**未签到真实用户**、**未产生上游费用**；隔离验证未触碰用户 desktop profile（desktop 升级步骤另行记录）。
> 环境：Windows；DSH Desktop `0.3.0-rc.4`（CLI `...\resources\runtime\cli\bin\dsh.cmd`，pnpm 11.28.5）；本机 Node `v24.15.0`；独立 profile 的 headless Edge + CDP。

---

## 0. 结论摘要

| 项目 | 结果 |
|---|---|
| 自动化测试（unit + host + subscription + usage + package） | **65 / 65 通过** |
| 静态验收（`tools/verify-static.mjs`） | **98 项全部通过** |
| 6 个安装包（新增 `dsh-qai-usage`，其余 5 个保留） | 全部生成并写入 `dist/SHA256SUMS.txt` |
| 隔离干净 profile 官方 CLI 安装用量版/合集 | **退出码 0，宿主加载成功** |
| 用量页（独立「Q AI 用量」+ 合集「用量」标签）真机渲染 | 通过（`docs/screenshots-v03/`） |
| 汇总（今日/近 7 天）、最近请求列表、阈值提示 | 通过：与 mock 数据逐项核对一致 |
| 敏感字段严格白名单 | 通过：mock 故意塞入的 19 个渠道/上游/账户/请求 ID 等哨兵在页面 DOM、接口响应、工具输出中 **0 命中** |
| 空日志 / 失败日志 / 聚合失败回退 | 通过：自动化 + 真机空数据场景验证 |
| 只读、手动刷新、无后台定时轮询 | 通过：页面只有「刷新用量」按钮触发请求，源码无定时器 |
| 既有功能回归 | 通过：合集 5 个标签可切换，签到/公告/密钥/订阅行为保留 |

---

## 1. 交付物与指纹

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dist/dsh-qai-checkin-0.3.0.tgz` | 52,522 B | `1d626c86b4f489f7a8e06af2997b14dfb64c3959a0bea7eb0b3ae7c71cc79005` |
| `dist/dsh-qai-announcements-0.3.0.tgz` | 51,475 B | `2030cf4217b021cac850c01b2929d8bd190b6fe60707f1264159f1707d30f84b` |
| `dist/dsh-qai-keys-0.3.0.tgz` | 52,574 B | `cd93f7fc49c3ec354376937fed003157598b2b3b89077322f25ec3de87afda10` |
| `dist/dsh-qai-subscription-0.3.0.tgz` | 52,686 B | `b02a13ba13fa0a65609473290a63afe36f5477e01fac7f1cead2ea7329dd85de` |
| `dist/dsh-qai-usage-0.3.0.tgz` | 52,632 B | `5ecc15c7fd951bbee16adf021f8725d535d1dbb2bbaff74afc4b0e4a9f11132b` |
| `dist/dsh-qai-all-0.3.0.tgz` | 53,417 B | `abd9760f869fec0d1e9fb19c70713606dbed10f0c1f078f7700f8491d7ef7624` |

- 客户文档：根目录 `README.md`（新增用量章节、权限表、错误说明、接口清单）、`packages/dsh-qai-usage/README.md`、`packages/dsh-qai-all/README.md`（合集新增用量标签与 `usage:read` 权限）。
- Release 说明：`docs/release-notes-v0.3.0.md`。
- 真机证据：`docs/screenshots-v03/`（4 张）、`docs/evidence-v03/`（隔离 profile 配置节选与包清单）。

---

## 2. 自动化测试

```powershell
cd D:\Agent\zhonzhuan\new-api\dsh-qai-plugins
node tools/build-packages.mjs --check
node --test test/unit.test.mjs test/host.test.mjs test/subscription.test.mjs test/usage.test.mjs test/package.test.mjs
node tools/verify-static.mjs
```

结果：`tests 65 / pass 65 / fail 0`；`verify-static` 98 项全部通过。

新增 `test/usage.test.mjs`（9 项）覆盖：

1. `projectLog` 白名单字段与丢弃非白名单字段；成功/失败判断（type 2/5）；缓存命中率（含 0 prompt、上限 100%）；金额换算（额度→元）；`frt` 毫秒→秒；速度；上下文 ≥32k/≥64k、首字延迟 ≥5s/≥10s、低缓存命中、失败提示；非请求类型（1/3 等）丢弃。
2. `normalizeLogs` 排序（最新在前）与过滤；`normalizeDataRows` 只保留 6 个白名单字段；`sumDataRows` 今日/近 7 天汇总；`computeIssues`；时间格式与上海日界线。
3. 注册/health/`toolVisibility`；缺令牌、无效/过期令牌、缺 `usage:read`（提示包含 `usage:read` 与去 `/security` 补勾）；保存令牌验证日志与聚合接口可读；上游收回权限后的 403 人话提示。
4. 最近请求列表与汇总：6 条请求（过滤 type=3 系统日志）、排序、逐行字段与提示核对；今日 3 次 / 124400 tokens / ¥0.32 / 平均首字 6.50s；近 7 天 5 次 / 174400 tokens / ¥0.61 / 平均首字 5.10s；问题统计（失败 1、上下文≥32k 2、首字≥5s 2）；**响应文本、工具输出、宿主日志均断言不含 mock 的 19 个敏感哨兵与令牌**。
5. 空日志 + 空聚合：列表 0 条、汇总 0、提示“暂无请求记录”、工具正常返回。
6. `/api/data/self` 失败回退：`dataAvailable=false`、`dataWarning` 明确提示“可能不完整”、按最近日志统计今日 3 次/近 7 天 4 次，金额与 token 一致。
7. 只有失败日志：失败提示正常、成功统计为 0、花费 ¥0.00、不含敏感内容。
8. 工具 `qai_usage`：只读（非法 action 返回 BAD_REQUEST 且无写请求）、limit 默认/上限、输出不含敏感字段；渲染文本含汇总、提示与最近请求。
9. 合集：`features` 含 `usage`、5 个工具、只有 `usage:read` 的令牌保存成功并提示其它功能缺权限、合集 `/usage` 可用。

既有测试同步更新了合集 5 工具/5 功能期望，并继续覆盖签到/公告/密钥/订阅/安全/泄漏扫描等。

---

## 3. 真机验证（隔离干净 DSH profile）

- 隔离 `DSH_HOME`：`%TEMP%\qai-dsh-v03-verify\home`（验证后已删除）。
- 隔离 profile `qai-usage`：由官方 `dsh.cmd --profile qai-usage --from-default-profile web` 创建，安装 `dsh-qai-usage-0.3.0.tgz` 与 `dsh-qai-all-0.3.0.tgz`（退出码均 0），组合配置节选见 `docs/evidence-v03/dump-config-usage-rows.txt`（`enabled: true`、baseUrl 指向本机 mock `http://127.0.0.1:3931`）。
- mock 站点：`tools/mock-qai-site.mjs --port 3931`（默认用量数据含 6 条请求日志、type=3 系统日志、5 行聚合数据，并在日志/聚合行中**故意塞入** `channel*`、`upstream*`、`response_model`、`admin_info`/`root_info`/`audit_info`、`username`、`ip`、`request_id`、`token_id`、`token_name`、`group`、`content` 等敏感字段）；`--empty-usage` 模式用于空数据场景。
- 合成测试令牌（非真实令牌，真实站点无效），未使用任何真实用户/管理员令牌。

### 用例与结果

| # | 用例 | 结果 | 证据 |
|---|---|---|---|
| U1 | 用量独立版：设置页出现「Q AI 用量」，scope 提示为 `usage:read`；未绑定时提示绑定 | 通过 | `screenshots-v03/01-usage-initial.png` |
| U2 | 绑定令牌：验证通过并显示脱敏预览；DOM 不含完整令牌 | 通过 | U2 运行记录 |
| U3 | 今日汇总：请求 3 次、总 tokens 124400、花费约 ¥0.32、平均首字延迟 6.50 秒（基于最近 3 条）；近 7 天：5 次、174400、约 ¥0.61、5.10 秒（基于最近 4 条） | 通过 | `02-usage-bound.png` |
| U4 | 最近请求列表 6 条（最新在前）：首条 `deepseek-v4.1-flash-1214` 成功、输入 78000、输出 1200、缓存命中 12000（15.4%）、首字 12.50 秒、总耗时 9 秒、速度 133.3 tokens/秒、花费约 ¥0.18；第二条 `claude-sonnet-4` 输入 36000（上下文偏大 + 首字较慢 + 缓存命中率低）；第三条 `gpt-5-mini` 失败且不展示原始错误内容 | 通过 | `02-usage-bound.png` |
| U5 | 问题提示：失败 1 条、上下文≥32k 2 条、首字延迟≥5s 2 条；阈值说明标注“只是经验提醒，不代表模型上限” | 通过 | `02-usage-bound.png` |
| U6 | 敏感字段过滤：把 mock 的 19 个哨兵字符串（`secret-channel-name`、`up-secret-123`、`req-secret-xyz`、`secret-token-name`、`secret-group`、`tester-username`、`10.9.8.7`、`admin-info-secret`、`root-info-secret`、`audit-info-secret`、`upstream-secret-model`、`use-channel-secret`、`billing-model-secret`、`node-name-secret`、`use-group-secret`、`secret-log-content`、`response-returned-secret`、`system-secret-model`、`secret-channel-upstream`）在页面 DOM 与 `/dsh-qai-usage/api/usage` 响应中逐一检查：**0 命中**；`/health` 显示工具 `qai_usage` 为 `visible` | 通过 | U2/U3 运行记录 |
| U7 | 手动刷新：点「刷新用量」后重新拉取并正常显示（无后台定时轮询） | 通过 | U2 运行记录 |
| U8 | 合集：标签为「签到 / 公告 / 密钥 / 订阅 / 用量」；合集「用量」标签汇总与首条请求与独立版一致；`/dsh-qai-all/api/health` 显示 `features` 含 `usage`；由于同 profile 已装独立用量版，合集跳过重复工具 `qai_usage`（独立版 `qai_usage` 为 `visible`），页面功能正常 | 通过 | `03-all-in-one-usage-tab.png`、运行记录 |
| U9 | 空数据场景：将 mock 切换为 `--empty-usage` 后点刷新：显示“暂无请求记录（最近没有使用日志）。”，今日/近 7 天卡片显示“今日暂无请求记录。”/“近 7 天暂无请求记录。”，列表 0 条、无问题提示；独立版同样正常 | 通过 | `04-usage-empty.png` |
| U10 | 令牌存放：隔离 `DSH_HOME` 扫描（13 个非 node_modules 文件）合成令牌仅命中 `.credentials.yaml`；`QAI_USAGE_ACCESS_TOKEN`、`QAI_ASSISTANT_ACCESS_TOKEN` 均存在 | 通过 | 运行记录 |
| U11 | 验证后清理：隔离 DSH、mock、headless Edge 全部停止，临时目录删除，无残留监听端口 | 通过 | 运行记录 |

---

## 4. 验证中发现并修复的问题

| 问题 | 原因 | 修复 |
|---|---|---|
| 用量日志/聚合解析层级错误（自动化测试发现） | `normalizeLogs`/`normalizeDataRows` 初次实现多取了一层 `data.data`，导致日志列表为空 | 改为兼容完整响应 `{success,data:{items}}`、`{success,data:[...]}` 与直接数组；所有测试通过后再做真机验证 |
| mock CLI 默认 scopes 未含新权限 | 默认 scopes 列表停留在 v0.2.0 | 在 `tools/mock-qai-site.mjs` 默认 scopes 加入 `usage:read`，真机保存令牌一次通过 |

---

## 5. 联调项与遗留事项

1. **`usage:read` 权限与真实接口**：站点路由表中 `GET /api/log/self`、`GET /api/data/self` 已按 `usage:read` 声明；本阶段用本地 mock 验证了成功/失败/空数据/缺权限（403）/过期（401）/聚合失败回退/敏感字段过滤。站点上线后建议用真实测试账号做一次只读联调：在 `/security` 只勾 `usage:read` 生成令牌，确认日志与聚合字段名与本插件白名单一致、敏感字段不展示、结果无费用。
2. **聚合数据延迟**：`/api/data/self` 是站点周期汇总，刚发生的请求可能暂未进入聚合；页面优先显示聚合汇总，聚合不可用时按最近 50 条日志统计并明确提示“可能不完整”。
3. **阈值仅为经验提示**：32k/64k 上下文、5s/10s 首字延迟、20% 缓存命中率为常量阈值，不代表任何模型上下文上限；插件不编造模型上限。
4. **既有联调项保留**：签到专用权限 `checkin:read` / `checkin:write`、订阅专用权限 `subscription:read` / `subscription:write`；密钥新建「展示一次」仍受站点当前接口限制（提示到官网复制）。
5. **本阶段另一个独立步骤**：本机正式 desktop profile 的合集升级到 0.3.0 的备份与核对记录见 `dsh-qai-desktop-backup-20261220-140945\install-record-v0.3.0.md`（未重启 DSH，由用户自行重启并 Ctrl+F5）。
