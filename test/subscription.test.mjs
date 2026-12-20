// 订阅功能专项测试：独立包 dsh-qai-subscription 与合集 dsh-qai-all 的订阅视图、工具、权限、双开关写回。

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMockSite } from '../tools/mock-qai-site.mjs'
import {
  normalizeSubscriptionSelf, normalizeRefill, buildWindow, subscriptionUiValue,
} from '../packages/dsh-qai-subscription/lib/feature-subscription.js'
import { mkToken, mountPackage, callPlugin, countRequests } from './helpers.mjs'

const TOK = {
  sub: mkToken('subscriptionFull'),
  subRead: mkToken('subscriptionReadOnly'),
  other: mkToken('otherScopesOnly'),
  expired: mkToken('expiredSubToken'),
}
const SECRETS = Object.values(TOK)

async function startMock(t, options = {}) {
  const mock = await createMockSite({
    tokens: [
      { token: TOK.sub, scopes: ['subscription:read', 'subscription:write'], label: 'sub' },
      { token: TOK.subRead, scopes: ['subscription:read'], label: 'sub-read' },
      { token: TOK.other, scopes: ['profile:read'], label: 'other' },
      { token: TOK.expired, scopes: ['subscription:read', 'subscription:write'], label: 'expired', expired: true },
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
function preferenceRequests(mock) {
  return mock.state.requests.filter((r) => r.method === 'PUT' && r.path === '/api/subscription/self/preference')
}

test('normalizeSubscriptionSelf / normalizeRefill：按站点口径生成百分比与缺失处理', () => {
  const raw = {
    billing_preference: 'standard',
    auto_refill_card: true,
    window_overflow_to_wallet: false,
    window_enabled: true,
    plan_title: 'Claude 系列 · Pro',
    week_used: 50000,
    week_quota: 1712325,
    week_used_pct: 2.9,
    reset_at: 1768000000,
    window_5h_used: 120000,
    window_5h_quota: 821918,
    window_5h_used_pct: 14.6,
    window_5h_reset_at: 1768003600,
    subscriptions: [{ subscription: { id: 1 } }],
  }
  const self = normalizeSubscriptionSelf(raw)
  assert.equal(self.planTitle, 'Claude 系列 · Pro')
  assert.equal(self.hasActiveSubscription, true)
  assert.equal(self.week.usedPct, 2.9)
  assert.equal(self.week.remainingPct, 97.1)
  assert.equal(self.week.usedText, '2.9%')
  assert.equal(self.week.remainingText, '97.1%')
  assert.equal(self.week.resetAt, 1768000000)
  assert.equal(self.window5h.usedPct, 14.6)
  assert.equal(self.window5h.remainingPct, 85.4)
  assert.equal(self.window5h.resetAt, 1768003600)
  assert.equal(self.autoRefillCard, true)
  assert.equal(self.windowOverflowToWallet, false)
  assert.equal(self.billingPreference, 'standard')

  const empty = normalizeSubscriptionSelf({ billing_preference: 'standard', subscriptions: [], window_enabled: false })
  assert.equal(empty.hasActiveSubscription, false)
  assert.equal(empty.week.enabled, false)
  assert.equal(empty.window5h.enabled, false)
  assert.equal(empty.week.usedText, '站点未提供已用比例')
  assert.equal(empty.window5h.remainingText, '站点未提供剩余比例')
  assert.equal(empty.planTitle, '')

  const derived = buildWindow({ week_used: 25, week_quota: 100, reset_at: 0 }, 'week')
  assert.equal(derived.usedPct, 25)
  assert.equal(derived.remainingPct, 75)
  assert.equal(derived.resetAt, 0)

  const refill = normalizeRefill({ summary: { window5h: 2, week: 1 }, auto_refill_enabled: true })
  assert.deepEqual(refill, { window5h: 2, week: 1, autoRefillEnabled: true })
  const refillEmpty = normalizeRefill({ summary: {}, auto_refill_enabled: false })
  assert.deepEqual(refillEmpty, { window5h: 0, week: 0, autoRefillEnabled: false })

  const ui = subscriptionUiValue(empty, refillEmpty)
  assert.equal(ui.hasActiveSubscription, false)
  assert.ok(ui.messages.some((m) => m.includes('暂无生效订阅')))
})

test('订阅版：注册、health、工具、缺令牌/格式/权限错误', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  assert.equal(ctx.routes[0].path, '/dsh-qai-subscription/api')
  assert.equal(ctx.routes[0].auth, 'required')
  assert.deepEqual(Array.from(ctx.tools.keys()), ['qai_subscription'])
  const health = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/health')
  assert.equal(health.body.ok, true)
  assert.deepEqual(health.body.data.features, ['subscription'])
  assert.equal(health.body.data.tokenRequired, true)
  assert.equal(health.body.data.toolVisibility.qai_subscription, 'visible')

  const noToken = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription')
  assert.equal(noToken.status, 400)
  assert.equal(noToken.body.code, 'NO_TOKEN')

  const invalid = await saveToken(ctx, 'dsh-qai-subscription', mkToken('unknownToken'))
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.code, 'TOKEN_INVALID')
  assert.equal(ctx.refs.size, 0)

  const expired = await saveToken(ctx, 'dsh-qai-subscription', TOK.expired)
  assert.equal(expired.body.code, 'TOKEN_EXPIRED')
  assert.match(expired.body.message, /已过期/)
  assert.equal(ctx.refs.size, 0)

  const other = await saveToken(ctx, 'dsh-qai-subscription', TOK.other)
  assert.equal(other.body.code, 'TOKEN_REJECTED')
  assert.match(other.body.message, /subscription:read/)
  assert.equal(ctx.refs.size, 0)
  assertNoSecrets(invalid.text + expired.text + other.text)
})

test('订阅版：只读视图（plan_title、周/5h 百分比与重置时间、重置卡、开关）', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  const saved = await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.body.data.warnings, [])
  const checks = saved.body.data.checks
  assert.equal(checks.find((c) => c.feature === 'subscription').ok, true)
  assert.equal(checks.find((c) => c.feature === 'subscription-write').ok, true)

  const res = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription')
  assert.equal(res.status, 200)
  const d = res.body.data
  assert.equal(d.planTitle, 'Claude 系列 · Pro')
  assert.equal(d.hasActiveSubscription, true)
  assert.equal(d.week.usedPct, 2.9)
  assert.equal(d.week.remainingPct, 97.1)
  assert.equal(d.week.usedText, '2.9%')
  assert.equal(d.week.remainingText, '97.1%')
  assert.ok(d.week.resetAt > 0)
  assert.equal(d.window5h.usedPct, 14.6)
  assert.equal(d.window5h.remainingPct, 85.4)
  assert.equal(d.refill.window5h, 2)
  assert.equal(d.refill.week, 1)
  assert.equal(d.refill.autoRefillEnabled, false)
  assert.equal(d.preferences.autoRefillCard, false)
  assert.equal(d.preferences.windowOverflowToWallet, false)
  assert.equal(d.billingPreference, 'standard')
  assert.equal(d.purchaseUrl, 'https://api.helloltq.dpdns.org:3002/subscription')
  assertNoSecrets(res.text)
  // 纯读取接口没有写上游 preference（保存令牌时的 probe 会有一次无副作用写回）
  const putsAfterReadOnly = preferenceRequests(mock).length
  // can-write 用当前值原样写回做无副作用权限校验
  const cw = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription/can-write')
  assert.equal(cw.body.data.canWrite, true)
  assert.equal(cw.body.data.billingPreference, 'standard')
  assert.equal(preferenceRequests(mock).length, putsAfterReadOnly + 1, 'can-write 只多一次无副作用的当前值写回')
  assert.equal(mock.state.subscription.autoRefillCard, false)
  assert.equal(mock.state.subscription.windowOverflowToWallet, false)
})

test('订阅版：缺 subscription:write 仍可查看，开关写回被拒绝并给出人话提示', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  const saved = await saveToken(ctx, 'dsh-qai-subscription', TOK.subRead)
  assert.equal(saved.status, 200)
  const writeCheck = saved.body.data.checks.find((c) => c.feature === 'subscription-write')
  assert.equal(writeCheck.ok, false)
  assert.match(writeCheck.message, /subscription:write/)
  assert.ok(saved.body.data.warnings.some((w) => w.includes('订阅开关')))

  const overview = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription')
  assert.equal(overview.status, 200)
  assert.equal(overview.body.data.hasActiveSubscription, true)
  assert.equal(overview.body.data.week.usedPct, 2.9)

  const cw = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription/can-write')
  assert.equal(cw.body.data.canWrite, false)
  assert.match(cw.body.data.message, /subscription:write/)

  const denied = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: true } })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.ok, false)
  assert.equal(denied.body.code, 'SCOPE_DENIED')
  assert.match(denied.body.message, /subscription:write/)
  assert.equal(mock.state.subscription.autoRefillCard, false, '被拒绝时不能改变开关状态')
  assertNoSecrets(denied.text)
  // probe/can-write 的无副作用校验与本次被拒绝的写回都只是 403，不改变任何偏好字段
  assert.equal(mock.state.subscription.autoRefillEnabled, false)
  assert.equal(mock.state.subscription.windowOverflowToWallet, false)
})

test('订阅版：两个开关写回都带当前 billing_preference 与另一开关当前值，保存后读回核对', async (t) => {
  const mock = await startMock(t, {
    subscription: { autoRefillCard: false, windowOverflowToWallet: true, billingPreference: 'priority_limited', autoRefillEnabled: false },
  })
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)

  const first = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: true } })
  assert.equal(first.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.data.saved, true)
  assert.equal(first.body.data.billingPreference, 'priority_limited')
  assert.equal(first.body.data.preferences.autoRefillCard, true)
  assert.equal(first.body.data.preferences.windowOverflowToWallet, true)
  assert.equal(mock.state.subscription.autoRefillCard, true)
  assert.equal(mock.state.subscription.windowOverflowToWallet, true, '另一个开关不能被重置')
  assert.equal(mock.state.subscription.billingPreference, 'priority_limited', 'billing_preference 不能被重置')
  assert.equal(mock.state.subscription.autoRefillEnabled, true)
  assert.equal(first.body.data.overview.refill.autoRefillEnabled, true)

  const second = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'windowOverflowToWallet', value: false } })
  assert.equal(second.status, 200)
  assert.equal(second.body.data.preferences.autoRefillCard, true)
  assert.equal(second.body.data.preferences.windowOverflowToWallet, false)
  assert.equal(mock.state.subscription.autoRefillCard, true, '第一次开关改动保留')
  assert.equal(mock.state.subscription.windowOverflowToWallet, false)
  assert.equal(mock.state.subscription.billingPreference, 'priority_limited')
  const baseline = preferenceRequests(mock).length
  assert.ok(baseline >= 1)

  // 关闭 autoRefillCard：另一个开关保持
  const third = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: false } })
  assert.equal(third.body.data.preferences.autoRefillCard, false)
  assert.equal(third.body.data.preferences.windowOverflowToWallet, false)
  assert.equal(mock.state.subscription.autoRefillCard, false)
  assert.equal(preferenceRequests(mock).length, baseline + 1, '每次开关写回恰好一次上游 PUT')

  const bad = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'evil', value: true } })
  assert.equal(bad.body.code, 'BAD_REQUEST')
  const badValue = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: 'yes' } })
  assert.equal(badValue.body.code, 'BAD_REQUEST')
  assertNoSecrets(first.text + second.text + third.text)
})

test('订阅版：服务端写后字段未生效时回滚并提示', async (t) => {
  const mock = await startMock(t, {
    subscription: { autoRefillCard: false, windowOverflowToWallet: true, billingPreference: 'standard', preferenceFailure: 'ignore-overflow' },
  })
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)
  const res = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'windowOverflowToWallet', value: false } })
  assert.equal(res.body.ok, false)
  assert.equal(res.body.code, 'PREFERENCE_VERIFY_FAILED')
  assert.match(res.body.message, /已回滚/)
  // 插件把三个字段写回原状：最终状态仍是修改前的 autoRefillCard=false / overflow=true
  assert.equal(mock.state.subscription.autoRefillCard, false)
  assert.equal(mock.state.subscription.windowOverflowToWallet, true)
  assert.ok(preferenceRequests(mock).length >= 2, '应当有原始写入 + 回滚写入')
  assertNoSecrets(res.text)
})

test('订阅版：写接口失败时不改变本地偏好，错误人话化', async (t) => {
  const mock = await startMock(t, { subscription: { preferenceFailure: 'business', autoRefillCard: false, windowOverflowToWallet: false } })
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)
  const res = await callPlugin(ctx, 'dsh-qai-subscription', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: true } })
  assert.equal(res.body.ok, false)
  assert.match(res.body.message, /开关没有保存成功/)
  assert.equal(mock.state.subscription.autoRefillCard, false)
  assertNoSecrets(res.text)
})

test('订阅版：无订阅与重置卡为 0 时优雅显示；工具输出完整', async (t) => {
  const mock = await startMock(t, {
    subscription: {
      hasActive: false,
      planTitle: '',
      windowEnabled: false,
      subscriptionsCount: 0,
      refillWindow5h: 0,
      refillWeek: 0,
      billingPreference: 'standard',
      autoRefillCard: false,
      windowOverflowToWallet: false,
    },
  })
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)
  const res = await callPlugin(ctx, 'dsh-qai-subscription', 'GET', '/subscription')
  assert.equal(res.status, 200)
  const d = res.body.data
  assert.equal(d.hasActiveSubscription, false)
  assert.equal(d.planTitle, '')
  assert.equal(d.windowEnabled, false)
  assert.equal(d.week.enabled, false)
  assert.equal(d.window5h.enabled, false)
  assert.equal(d.refill.window5h, 0)
  assert.equal(d.refill.week, 0)
  assert.ok(d.messages.some((m) => m.includes('暂无生效订阅')))
  assert.equal(d.purchaseUrl, 'https://api.helloltq.dpdns.org:3002/subscription')

  const tool = ctx.tools.get('qai_subscription')
  assert.deepEqual(tool.parameters.properties.action.enum, ['status'])
  assert.ok(tool.description.includes('只读'))
  const value = await tool.execute({ action: 'status' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.hasActiveSubscription, false)
  assert.equal(value.planTitle, '')
  assert.match(value.message, /暂无生效订阅/)
  assert.equal(value.refillWindow5h, 0)
  assert.equal(value.refillWeek, 0)
  assert.equal(value.weekUsedPct, '站点未提供已用比例')
  assert.equal(value.window5hRemainingPct, '站点未提供剩余比例')
  assert.equal(value.windowEnabled, false)
  const rendered = tool.output.render({ action: 'status' }, value)[0].text
  assert.match(rendered, /暂无生效订阅/)
  assert.match(rendered, /5 小时重置卡 0 张/)
  assert.match(rendered, /周额度重置卡 0 张/)
  assertNoSecrets(JSON.stringify(value) + rendered)
})

test('订阅版：工具在完整订阅下只读展示，不开放开关给模型', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-subscription', mock)
  await saveToken(ctx, 'dsh-qai-subscription', TOK.sub)
  const tool = ctx.tools.get('qai_subscription')
  const value = await tool.execute({ action: 'status' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.planTitle, 'Claude 系列 · Pro')
  assert.equal(value.hasActiveSubscription, true)
  assert.equal(value.weekUsedPct, '2.9%')
  assert.equal(value.weekRemainingPct, '97.1%')
  assert.equal(value.window5hUsedPct, '14.6%')
  assert.equal(value.window5hRemainingPct, '85.4%')
  assert.ok(value.weekResetAt > 0)
  assert.ok(value.window5hResetAt > 0)
  assert.equal(value.refillWindow5h, 2)
  assert.equal(value.refillWeek, 1)
  assert.equal(value.autoRefillCard, false)
  assert.equal(value.windowOverflowToWallet, false)
  assert.equal(value.billingPreference, 'standard')
  const rendered = tool.output.render({ action: 'status' }, value)[0].text
  assert.match(rendered, /Claude 系列 · Pro/)
  assert.match(rendered, /已用 2\.9%，剩余 97\.1%/)
  assert.match(rendered, /已用 14\.6%，剩余 85\.4%/)
  assertNoSecrets(JSON.stringify(value) + rendered)

  const putsAfterReadOnly = preferenceRequests(mock).length
  const badAction = await tool.execute({ action: 'set' }, { signal: new AbortController().signal })
  assert.equal(badAction.ok, false)
  assert.equal(badAction.errorCode, 'BAD_REQUEST')
  assert.equal(mock.state.subscription.autoRefillCard, false)
  assert.equal(preferenceRequests(mock).length, putsAfterReadOnly, '工具 action 非法时不能触发上游 PUT')
})

test('合集：订阅加入 features、工具列表、令牌 probe 与开关写回', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-all', mock)
  assert.deepEqual(Array.from(ctx.tools.keys()).sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])
  const health = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/health')
  assert.deepEqual(health.body.data.features, ['checkin', 'announcements', 'keys', 'subscription', 'usage'])

  // 合集只有订阅权限时：签到与密钥不可用，订阅可用，保存仍成功并给出警告
  const saved = await saveToken(ctx, 'dsh-qai-all', TOK.sub)
  assert.equal(saved.status, 200)
  assert.equal(saved.body.ok, true)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'subscription').ok, true)
  assert.equal(saved.body.data.checks.find((c) => c.feature === 'subscription-write').ok, true)
  assert.ok(saved.body.data.checks.find((c) => c.feature === 'checkin').ok === false)
  assert.ok(saved.body.data.checks.find((c) => c.feature === 'keys').ok === false)
  assert.ok(saved.body.data.warnings.some((w) => w.includes('checkin:read')))

  const overview = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/subscription')
  assert.equal(overview.body.ok, true)
  assert.equal(overview.body.data.planTitle, 'Claude 系列 · Pro')
  const set = await callPlugin(ctx, 'dsh-qai-all', 'POST', '/subscription/preference', { json: { field: 'autoRefillCard', value: true } })
  assert.equal(set.body.ok, true)
  assert.equal(set.body.data.preferences.autoRefillCard, true)
  assert.equal(mock.state.subscription.autoRefillCard, true)

  const tool = ctx.tools.get('qai_subscription')
  const value = await tool.execute({ action: 'status' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.autoRefillCard, true)
  assertNoSecrets(JSON.stringify(value))
})
