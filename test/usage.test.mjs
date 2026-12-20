// 用量功能专项测试：白名单过滤、阈值提示、汇总计算、权限/空日志/失败日志/回退、工具输出。

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMockSite, MOCK_SENSITIVE_MARKERS } from '../tools/mock-qai-site.mjs'
import {
  USAGE_LIMITS, projectLog, normalizeLogs, normalizeDataRows, sumDataRows, computeIssues, formatTime, shanghaiDayStart,
} from '../packages/dsh-qai-usage/lib/feature-usage.js'
import { mkToken, mountPackage, callPlugin } from './helpers.mjs'

const TOK = {
  usage: mkToken('usageReadOnly'),
  profile: mkToken('usageProfileOnly'),
  expired: mkToken('usageExpiredToken'),
  full: mkToken('usageFullScopes'),
}
const SECRETS = Object.values(TOK)
const SITE = { quotaPerUnit: 500000, usdExchangeRate: 7.3, price: 7.3 }

async function startMock(t, options = {}) {
  const mock = await createMockSite({
    tokens: [
      { token: TOK.usage, scopes: ['usage:read'], label: 'usage' },
      { token: TOK.profile, scopes: ['profile:read'], label: 'profile' },
      { token: TOK.expired, scopes: ['usage:read'], label: 'expired', expired: true },
      { token: TOK.full, scopes: ['checkin:read', 'checkin:write', 'profile:read', 'api_key:read', 'api_key:write', 'subscription:read', 'subscription:write', 'usage:read'], label: 'full' },
    ],
    ...options,
  })
  t.after(() => mock.close())
  return mock
}
async function mount(t, pkgName, mock) {
  const mounted = await mountPackage(pkgName, mock)
  t.after(() => mounted.ctx.disposeAll())
  return mounted
}
async function saveToken(ctx, pkg, token) {
  return callPlugin(ctx, pkg, 'POST', '/token', { json: { token } })
}
function assertNoSecrets(text, extra = []) {
  const haystack = typeof text === 'string' ? text : JSON.stringify(text)
  for (const secret of [...SECRETS, ...extra]) {
    assert.ok(!haystack.includes(secret), 'must not leak secret ' + secret.slice(0, 10) + '…')
  }
}
function assertNoSensitive(text) {
  const haystack = typeof text === 'string' ? text : JSON.stringify(text)
  for (const marker of MOCK_SENSITIVE_MARKERS) {
    assert.ok(!haystack.includes(marker), 'must not expose sensitive marker: ' + marker)
  }
}

const ITEM_KEYS = [
  'cacheHitRatePct', 'cacheHitRateText', 'cacheHitTokens', 'completionTokens', 'costQuota', 'costYuan',
  'firstTokenMs', 'firstTokenSec', 'hints', 'modelName', 'promptTokens', 'speedTps', 'status', 'statusLabel',
  'time', 'timeText', 'useTimeSec',
].sort()
const SUMMARY_KEYS = ['avgFirstTokenSec', 'latencySamples', 'message', 'requestCount', 'source', 'totalCostYuan', 'totalQuota', 'totalTokens'].sort()

test('projectLog：白名单字段、成功/失败判断、缓存命中率、首字延迟换算与阈值提示', () => {
  const big = projectLog({
    created_at: 1766200000, type: 2, model_name: 'deepseek-v4.1-flash-1214',
    prompt_tokens: 78000, completion_tokens: 1200, quota: 12345, use_time: 9,
    other: JSON.stringify({ frt: 12500, cache_tokens: 12000, admin_info: { secret: 'x' }, response_model: { requested_model: 'a', returned_model: 'secret' }, upstream_model_name: 'secret' }),
    channel: 'secret-channel', channel_name: 'secret', ip: '10.9.8.7', request_id: 'req-secret', token_name: 'secret', username: 'secret', content: 'secret', group: 'secret',
  }, SITE)
  assert.deepEqual(Object.keys(big).sort(), ITEM_KEYS)
  assert.equal(big.status, 'success')
  assert.equal(big.statusLabel, '成功')
  assert.equal(big.modelName, 'deepseek-v4.1-flash-1214')
  assert.equal(big.promptTokens, 78000)
  assert.equal(big.completionTokens, 1200)
  assert.equal(big.cacheHitTokens, 12000)
  assert.equal(big.cacheHitRatePct, 15.4)
  assert.equal(big.cacheHitRateText, '15.4%')
  assert.equal(big.costYuan, '0.18')
  assert.equal(big.firstTokenMs, 12500)
  assert.equal(big.firstTokenSec, '12.50')
  assert.equal(big.useTimeSec, 9)
  assert.equal(big.speedTps, '133.3')
  assert.ok(big.hints.some((h) => h.includes('上下文很大') && h.includes('64k')))
  assert.ok(big.hints.some((h) => h.includes('首字延迟偏慢') && h.includes('10 秒')))
  assert.ok(big.hints.some((h) => h.includes('缓存命中率偏低')))
  assertNoSensitive(big)

  const warn = projectLog({ created_at: 1766200000, type: 2, model_name: 'claude-sonnet-4', prompt_tokens: 32000, completion_tokens: 800, quota: 8000, use_time: 6, other: JSON.stringify({ frt: 5000, cache_tokens: 6400 }) }, SITE)
  assert.ok(warn.hints.some((h) => h.includes('上下文偏大') && h.includes('32k')))
  assert.ok(warn.hints.some((h) => h.includes('首字延迟较慢') && h.includes('5 秒')))
  assert.ok(!warn.hints.some((h) => h.includes('缓存命中率偏低')), '20% 不算偏低')

  const normal = projectLog({ created_at: 1766200000, type: 2, model_name: 'm', prompt_tokens: 8000, completion_tokens: 400, quota: 1234, use_time: 3, other: JSON.stringify({ frt: 800, cache_tokens: 6000 }) }, SITE)
  assert.equal(normal.cacheHitRatePct, 75)
  assert.equal(normal.hints.length, 0)

  const failed = projectLog({ created_at: 1766200000, type: 5, model_name: 'gpt-5-mini', prompt_tokens: 0, completion_tokens: 0, quota: 0, use_time: 2, other: '{}' }, SITE)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.statusLabel, '失败')
  assert.equal(failed.cacheHitRatePct, -1)
  assert.equal(failed.firstTokenSec, '')
  assert.equal(failed.costYuan, '0.00')
  assert.ok(failed.hints.some((h) => h.includes('请求失败')))

  // 其他类型（充值/系统/登录/退款）与缺失对象直接丢弃
  assert.equal(projectLog({ created_at: 1, type: 3, model_name: 'x' }, SITE), null)
  assert.equal(projectLog({ created_at: 1, type: 1 }, SITE), null)
  assert.equal(projectLog(null, SITE), null)
  assert.equal(projectLog({ created_at: 1, type: 2, model_name: 'x', prompt_tokens: 0, other: 'not json' }, SITE).cacheHitRatePct, -1)
  assert.equal(projectLog({ created_at: 1, type: 2, model_name: 'x', prompt_tokens: 100, other: { cache_tokens: 500 } }, SITE).cacheHitRatePct, 100, '缓存命中率最高 100%')
  assert.equal(USAGE_LIMITS.contextWarnTokens, 32000)
  assert.equal(USAGE_LIMITS.contextHighTokens, 64000)
  assert.equal(USAGE_LIMITS.firstTokenWarnMs, 5000)
  assert.equal(USAGE_LIMITS.firstTokenSlowMs, 10000)
})

test('normalizeLogs / normalizeDataRows / sumDataRows / computeIssues：排序、过滤与汇总', () => {
  const now = Math.floor(Date.now() / 1000)
  const payload = {
    success: true,
    data: {
      items: [
        { created_at: now - 100, type: 5, model_name: 'fail', quota: 0, prompt_tokens: 0, completion_tokens: 0, use_time: 1, other: '{}', channel_name: 'secret-channel-name' },
        { created_at: now - 10, type: 2, model_name: 'ok', quota: 68500, prompt_tokens: 1000, completion_tokens: 100, use_time: 2, other: JSON.stringify({ frt: 1500, cache_tokens: 500 }), username: 'tester-username' },
        { created_at: now - 20, type: 3, model_name: 'system-secret-model' },
      ],
    },
  }
  const logs = normalizeLogs(payload, SITE)
  assert.equal(logs.length, 2)
  assert.equal(logs[0].modelName, 'ok')
  assert.equal(logs[1].modelName, 'fail')
  assert.equal(logs[0].costYuan, '1.00')
  assertNoSensitive(logs)

  const rows = normalizeDataRows({
    success: true,
    data: [
      { created_at: 1000, count: 2, quota: 68500, token_used: 5000, cache_read_tokens: 1000, cache_creation_tokens: 50, username: 'tester-username', channel_id: 7, node_name: 'node-name-secret' },
      { created_at: 2000, count: 1, quota: 0, token_used: 0, cache_read_tokens: 0, cache_creation_tokens: 0 },
      { invalid: true },
    ],
  })
  assert.equal(rows.length, 2)
  assert.deepEqual(Object.keys(rows[0]).sort(), ['cacheCreationTokens', 'cacheReadTokens', 'count', 'createdAt', 'quota', 'tokenUsed'])
  assertNoSensitive(rows)
  const sum = sumDataRows(rows, 500, 1500, SITE)
  assert.equal(sum.requestCount, 2)
  assert.equal(sum.totalTokens, 5000)
  assert.equal(sum.totalQuota, 68500)
  assert.equal(sum.totalCostYuan, '1.00')
  const issues = computeIssues([
    { status: 'failed', promptTokens: 0, firstTokenMs: 0 },
    { status: 'success', promptTokens: 32000, firstTokenMs: 5000 },
    { status: 'success', promptTokens: 10, firstTokenMs: 4999 },
  ])
  assert.deepEqual(issues, { total: 3, failedCount: 1, bigContextCount: 1, slowFirstTokenCount: 1 })
  assert.ok(formatTime(1766200000).match(/^2025-12-20/))
  assert.equal(formatTime(0), '时间未知')
  const dayStart = shanghaiDayStart(new Date('2026-12-20T13:00:00+08:00'))
  assert.equal(dayStart, Math.floor(Date.parse('2026-12-20T00:00:00+08:00') / 1000))
})

test('用量版：注册、工具、令牌权限与错误提示', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  assert.equal(ctx.routes[0].path, '/dsh-qai-usage/api')
  assert.equal(ctx.routes[0].auth, 'required')
  assert.deepEqual(Array.from(ctx.tools.keys()), ['qai_usage'])
  const health = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/health')
  assert.deepEqual(health.body.data.features, ['usage'])
  assert.equal(health.body.data.tokenRequired, true)
  assert.equal(health.body.data.toolVisibility.qai_usage, 'visible')

  const noToken = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  assert.equal(noToken.status, 400)
  assert.equal(noToken.body.code, 'NO_TOKEN')

  const invalid = await saveToken(ctx, 'dsh-qai-usage', mkToken('unknownUsageToken'))
  assert.equal(invalid.body.code, 'TOKEN_INVALID')
  assert.equal(ctx.refs.size, 0)

  const expired = await saveToken(ctx, 'dsh-qai-usage', TOK.expired)
  assert.equal(expired.body.code, 'TOKEN_EXPIRED')
  assert.match(expired.body.message, /已过期/)
  assert.equal(ctx.refs.size, 0)

  const noScope = await saveToken(ctx, 'dsh-qai-usage', TOK.profile)
  assert.equal(noScope.status, 400)
  assert.equal(noScope.body.code, 'TOKEN_REJECTED')
  assert.match(noScope.body.message, /usage:read/)
  assert.match(noScope.body.message, /security|安全 → 访问令牌/)
  assert.equal(ctx.refs.size, 0)
  assertNoSecrets(invalid.text + expired.text + noScope.text)

  const saved = await saveToken(ctx, 'dsh-qai-usage', TOK.usage)
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(ctx.refs.get('QAI_USAGE_ACCESS_TOKEN'), TOK.usage)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'usage').ok, true)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'usage-summary').ok, true)
  assert.deepEqual(saved.body.data.warnings, [])
  assertNoSecrets(saved.text)
  assertNoSensitive(saved.text)

  // 上游把权限收回：给出人话提示（指出缺少 usage:read）
  mock.state.tokens.get(TOK.usage).scopes.delete('usage:read')
  const denied = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'SCOPE_DENIED')
  assert.match(denied.body.message, /usage:read/)
  mock.state.tokens.get(TOK.usage).scopes.add('usage:read')
  assertNoSensitive(denied.text)
})

test('用量版：最近请求列表与今日/近 7 天汇总（白名单、提示、敏感字段过滤）', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  await saveToken(ctx, 'dsh-qai-usage', TOK.usage)

  const res = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  assert.equal(res.status, 200)
  const d = res.body.data
  assert.equal(d.readOnly, true)
  assert.equal(d.dataAvailable, true)
  assert.equal(d.logs.length, 6, '应过滤掉 type=3 系统日志，保留 5 条成功 + 1 条失败')
  assert.deepEqual(Object.keys(d.logs[0]).sort(), ITEM_KEYS)

  // 最新在前
  for (let i = 1; i < d.logs.length; i++) assert.ok(d.logs[i - 1].time >= d.logs[i].time)
  const first = d.logs[0]
  assert.equal(first.modelName, 'deepseek-v4.1-flash-1214')
  assert.equal(first.status, 'success')
  assert.equal(first.promptTokens, 78000)
  assert.equal(first.cacheHitTokens, 12000)
  assert.equal(first.cacheHitRatePct, 15.4)
  assert.equal(first.costYuan, '0.18')
  assert.equal(first.firstTokenMs, 12500)
  assert.equal(first.firstTokenSec, '12.50')
  assert.equal(first.useTimeSec, 9)
  assert.ok(first.hints.some((h) => h.includes('上下文很大')))
  assert.ok(first.hints.some((h) => h.includes('首字延迟偏慢')))

  const second = d.logs[1]
  assert.equal(second.modelName, 'claude-sonnet-4')
  assert.ok(second.hints.some((h) => h.includes('上下文偏大')))
  assert.ok(second.hints.some((h) => h.includes('首字延迟较慢')))
  assert.ok(second.hints.some((h) => h.includes('缓存命中率偏低')))

  const failed = d.logs[2]
  assert.equal(failed.modelName, 'gpt-5-mini')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.statusLabel, '失败')
  assert.ok(failed.hints.some((h) => h.includes('请求失败')))

  const normal = d.logs[3]
  assert.equal(normal.modelName, 'deepseek-v4.1-flash-1214')
  assert.equal(normal.hints.length, 0)

  // 汇总：今日 3 次 / 124400 tokens / 21579 quota → ¥0.32；近 7 天 5 次 / 174400 tokens / 41579 quota → ¥0.61
  assert.deepEqual(Object.keys(d.summary.today).sort(), SUMMARY_KEYS)
  assert.equal(d.summary.today.source, 'data')
  assert.equal(d.summary.today.requestCount, 3)
  assert.equal(d.summary.today.totalTokens, 124400)
  assert.equal(d.summary.today.totalQuota, 21579)
  assert.equal(d.summary.today.totalCostYuan, '0.32')
  assert.equal(d.summary.today.avgFirstTokenSec, '6.50')
  assert.equal(d.summary.today.latencySamples, 3)
  assert.equal(d.summary.week.source, 'data')
  assert.equal(d.summary.week.requestCount, 5)
  assert.equal(d.summary.week.totalTokens, 174400)
  assert.equal(d.summary.week.totalQuota, 41579)
  assert.equal(d.summary.week.totalCostYuan, '0.61')
  assert.equal(d.summary.week.avgFirstTokenSec, '5.10')
  assert.equal(d.summary.week.latencySamples, 4)
  assert.deepEqual(d.issues, { total: 6, failedCount: 1, bigContextCount: 2, slowFirstTokenCount: 2 })

  // 严格白名单：响应文本、工具、日志里都不能出现任何敏感哨兵
  assertNoSensitive(res.text)
  assertNoSecrets(res.text)
  assert.ok(!res.text.includes('secret-channel'))
  assert.ok(!res.text.includes('secret-model'))
  assert.ok(!res.text.includes('system-secret-model'))
  assert.ok(!res.text.includes('tester-username'))
  const logText = ctx.logs.join('\n')
  assertNoSensitive(logText)

  // mock 请求：/api/log/self 与 /api/data/self 带令牌；/api/status 匿名
  const logReq = mock.state.requests.find((r) => r.path.startsWith('/api/log/self'))
  assert.ok(logReq && logReq.authPresent === true)
  const dataReq = mock.state.requests.find((r) => r.path.startsWith('/api/data/self'))
  assert.ok(dataReq && dataReq.authPresent === true && /start_timestamp=\d+&end_timestamp=\d+/.test(dataReq.path))
  const statusReq = mock.state.requests.find((r) => r.path === '/api/status')
  assert.ok(statusReq && statusReq.authPresent === false)
})

test('用量版：空日志/空聚合数据时优雅显示', async (t) => {
  const mock = await startMock(t, { usage: { logs: [], dataRows: [] } })
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  await saveToken(ctx, 'dsh-qai-usage', TOK.usage)
  const res = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  assert.equal(res.status, 200)
  const d = res.body.data
  assert.equal(d.logs.length, 0)
  assert.deepEqual(d.issues, { total: 0, failedCount: 0, bigContextCount: 0, slowFirstTokenCount: 0 })
  assert.equal(d.summary.today.source, 'data')
  assert.equal(d.summary.today.requestCount, 0)
  assert.equal(d.summary.today.totalTokens, 0)
  assert.equal(d.summary.today.totalCostYuan, '0.00')
  assert.equal(d.summary.today.avgFirstTokenSec, '')
  assert.equal(d.summary.today.latencySamples, 0)
  assert.match(d.summary.today.message, /暂无请求记录/)
  assert.equal(d.summary.week.requestCount, 0)
  assertNoSensitive(res.text)

  const tool = ctx.tools.get('qai_usage')
  const value = await tool.execute({ action: 'recent' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.items.length, 0)
  assert.equal(value.today.requestCount, 0)
  assert.match(value.message, /最近 0 条请求/)
  const rendered = tool.output.render({ action: 'recent' }, value)[0].text
  assert.match(rendered, /最近没有请求记录/)
})

test('用量版：/api/data/self 失败时回退到最近日志统计并明确提示可能不完整', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  await saveToken(ctx, 'dsh-qai-usage', TOK.usage)
  mock.state.failNext = { method: 'GET', path: '/api/data/self', mode: '500' }
  const res = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  assert.equal(res.status, 200)
  const d = res.body.data
  assert.equal(d.dataAvailable, false)
  assert.match(d.dataWarning, /聚合数据暂时不可用/)
  assert.match(d.dataWarning, /可能不完整/)
  assert.equal(d.summary.today.source, 'logs')
  assert.equal(d.summary.week.source, 'logs')
  assert.match(d.summary.today.message, /按最近日志统计/)
  // 最近日志里今日 3 条成功、近 7 天 4 条成功（9 天前那条不计入 7 天）
  assert.equal(d.summary.today.requestCount, 3)
  assert.equal(d.summary.today.totalTokens, 124400)
  assert.equal(d.summary.today.totalQuota, 21579)
  assert.equal(d.summary.today.totalCostYuan, '0.32')
  assert.equal(d.summary.week.requestCount, 4)
  assert.equal(d.summary.week.totalTokens, 131700)
  assert.equal(d.summary.week.totalCostYuan, '0.34')
  assertNoSensitive(res.text)
  assertNoSecrets(res.text)
})

test('用量版：只有失败日志时也能显示失败提示，成功统计为 0', async (t) => {
  const now = Math.floor(Date.now() / 1000)
  const failLog = {
    id: 1, created_at: now - 30, type: 5, model_name: 'gpt-5-mini', prompt_tokens: 0, completion_tokens: 0,
    quota: 0, use_time: 2, other: JSON.stringify({ frt: 0, error: 'secret-log-content' }),
    channel_name: 'secret-channel-name', username: 'tester-username', content: 'secret-log-content',
  }
  const mock = await startMock(t, { usage: { logs: [failLog], dataRows: [] } })
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  await saveToken(ctx, 'dsh-qai-usage', TOK.usage)
  const res = await callPlugin(ctx, 'dsh-qai-usage', 'GET', '/usage')
  const d = res.body.data
  assert.equal(d.logs.length, 1)
  assert.equal(d.logs[0].status, 'failed')
  assert.equal(d.logs[0].statusLabel, '失败')
  assert.equal(d.logs[0].costYuan, '0.00')
  assert.ok(d.logs[0].hints.some((h) => h.includes('请求失败')))
  assert.equal(d.issues.failedCount, 1)
  assert.equal(d.summary.today.requestCount, 0)
  assert.equal(d.summary.week.requestCount, 0)
  assertNoSensitive(res.text)
})

test('用量版：工具 qai_usage 只读、白名单、limit 限制与非法 action', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-usage', mock)
  await saveToken(ctx, 'dsh-qai-usage', TOK.usage)
  const tool = ctx.tools.get('qai_usage')
  assert.deepEqual(tool.parameters.properties.action.enum, ['recent'])
  assert.ok(tool.description.includes('只读'))

  const value = await tool.execute({ action: 'recent', limit: 3 }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.deepEqual(Object.keys(value.today).sort(), SUMMARY_KEYS)
  assert.deepEqual(Object.keys(value.week).sort(), SUMMARY_KEYS)
  assert.equal(value.items.length, 3)
  assert.deepEqual(Object.keys(value.items[0]).sort(), ITEM_KEYS)
  assert.equal(value.today.requestCount, 3)
  assert.equal(value.today.totalCostYuan, '0.32')
  assert.equal(value.week.requestCount, 5)
  assert.equal(value.week.totalCostYuan, '0.61')
  assert.deepEqual(value.issues, { total: 6, failedCount: 1, bigContextCount: 2, slowFirstTokenCount: 2 })
  assertNoSensitive(JSON.stringify(value))
  assertNoSecrets(JSON.stringify(value))
  const rendered = tool.output.render({ action: 'recent', limit: 3 }, value)[0].text
  assert.match(rendered, /\[Q AI 用量\]/)
  assert.match(rendered, /今日：请求 3 次，总 tokens 124400，约 ¥0\.32/)
  assert.match(rendered, /近 7 天：请求 5 次，总 tokens 174400，约 ¥0\.61/)
  assert.match(rendered, /上下文很大/)
  assert.match(rendered, /首字延迟偏慢/)
  assertNoSensitive(rendered)
  assertNoSecrets(rendered)

  const clamped = await tool.execute({ action: 'recent', limit: 999 }, { signal: new AbortController().signal })
  assert.equal(clamped.ok, true)
  assert.equal(clamped.items.length, 6)
  const bad = await tool.execute({ action: 'clear', limit: 3 }, { signal: new AbortController().signal })
  assert.equal(bad.ok, false)
  assert.equal(bad.errorCode, 'BAD_REQUEST')
  assert.match(bad.message, /只读|只支持 action=recent/)
  // 工具不产生任何写请求
  assert.ok(mock.state.requests.every((r) => r.method === 'GET'))
  assertNoSensitive(ctx.logs.join('\n'))
  assertNoSecrets(ctx.logs.join('\n'))
})

test('合集：用量功能加入 features/工具/令牌 probe 并可与其它功能共存', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-all', mock)
  assert.deepEqual(Array.from(ctx.tools.keys()).sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])
  const health = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/health')
  assert.deepEqual(health.body.data.features, ['checkin', 'announcements', 'keys', 'subscription', 'usage'])
  assert.deepEqual(health.body.data.tools.slice().sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])

  // 只有 usage:read 的令牌：用量可用，其它功能缺权限并给出警告，仍能保存
  const saved = await saveToken(ctx, 'dsh-qai-all', TOK.usage)
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'usage').ok, true)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'checkin').ok, false)
  assert.ok(saved.body.data.warnings.some((w) => w.includes('checkin:read')))
  assert.ok(saved.body.data.warnings.some((w) => w.includes('subscription:read')))
  assertNoSecrets(saved.text)

  const res = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/usage')
  assert.equal(res.status, 200)
  assert.equal(res.body.data.logs.length, 6)
  assert.equal(res.body.data.summary.today.totalCostYuan, '0.32')
  assertNoSensitive(res.text)
  assertNoSecrets(res.text)

  const tool = ctx.tools.get('qai_usage')
  const value = await tool.execute({ action: 'recent', limit: 2 }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.items.length, 2)
  assertNoSensitive(JSON.stringify(value))
})
