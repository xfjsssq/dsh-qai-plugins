// 宿主侧集成测试：4 个包 × 本地 mock Q AI 站点（真实 HTTP，不联网、不产生费用）。
// 覆盖：令牌保存/清除/验证、签到（手动/幂等/并发/超时对账/legacy 兼容）、公告（匿名/缓存/304/stale）、
// 密钥（脱敏/一次展示/不调用 reveal/删除）、合集、工具、路由安全与“不泄漏令牌”断言。

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { createMockSite } from '../tools/mock-qai-site.mjs'
import { PACKAGES } from '../tools/package-meta.mjs'
import {
  mkToken, mountPackage, callPlugin, countRequests, todayShanghai, createFakeCtx, loadPackageModule, repoRoot, GUEST_PEER,
} from './helpers.mjs'

const ALL_SCOPES = ['checkin:read', 'checkin:write', 'profile:read', 'api_key:read', 'api_key:write']
const TOK = {
  full: mkToken('full'),
  checkin: mkToken('checkin'),
  checkinOnly: mkToken('checkinOnly'),
  keys: mkToken('keys'),
  keysWriteOnly: mkToken('keysWriteOnly'),
  profile: mkToken('profile'),
  wallet: mkToken('wallet'),
  expired: mkToken('expiredToken'),
  revoked: mkToken('revokedToken'),
  subscription: mkToken('subscriptionOnly'),
}
const TOKEN_LABELS = new Map(Object.entries(TOK).map(([k, v]) => [v, k]))
const ALL_SECRETS = Object.values(TOK)

function baseTokens() {
  return [
    { token: TOK.full, scopes: ALL_SCOPES, label: 'full' },
    { token: TOK.checkin, scopes: ['checkin:read', 'checkin:write', 'profile:read'], label: 'checkin' },
    { token: TOK.checkinOnly, scopes: ['checkin:read', 'checkin:write'], label: 'checkin-only' },
    { token: TOK.keys, scopes: ['api_key:read', 'api_key:write'], label: 'keys' },
    { token: TOK.keysWriteOnly, scopes: ['api_key:write'], label: 'keys-write' },
    { token: TOK.profile, scopes: ['profile:read'], label: 'profile' },
    { token: TOK.wallet, scopes: ['wallet:read', 'wallet:write'], label: 'wallet' },
    { token: TOK.subscription, scopes: ['subscription:read', 'subscription:write'], label: 'subscription' },
    { token: TOK.expired, scopes: ALL_SCOPES, label: 'expired', expired: true },
  ]
}

async function startMock(t, options = {}) {
  const mock = await createMockSite({ tokens: baseTokens(), ...options })
  t.after(() => mock.close())
  return mock
}

async function mount(t, pkgName, mock, config = {}) {
  const mounted = await mountPackage(pkgName, mock, config)
  t.after(() => mounted.ctx.disposeAll())
  return mounted
}

function assertNoSecrets(text, extra = []) {
  const haystack = typeof text === 'string' ? text : JSON.stringify(text)
  for (const secret of [...ALL_SECRETS, ...extra]) {
    assert.ok(!haystack.includes(secret), 'response/text must not contain secret: ' + secret.slice(0, 8) + '…')
  }
}

function assertLogsClean(ctx, extra = []) {
  const text = ctx.logs.join('\n')
  for (const secret of [...ALL_SECRETS, ...extra]) {
    assert.ok(!text.includes(secret), 'logs must not contain secret: ' + secret.slice(0, 8) + '…')
  }
  assert.ok(!/Bearer\s+[A-Za-z0-9]/i.test(text), 'logs must not contain Authorization headers')
}

async function saveToken(ctx, pkg, token, options) {
  return callPlugin(ctx, pkg, 'POST', '/token', { json: { token }, ...options })
}

// ============================================================================
// 公告版
// ============================================================================

test('公告版：注册路由/工具，健康检查，无需令牌', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-announcements', mock)
  assert.equal(ctx.routes.length, 1)
  assert.equal(ctx.routes[0].kind, 'prefix')
  assert.equal(ctx.routes[0].path, '/dsh-qai-announcements/api')
  assert.equal(ctx.routes[0].auth, 'required')
  assert.deepEqual(Array.from(ctx.tools.keys()), ['qai_announcements'])

  const health = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/health')
  assert.equal(health.status, 200)
  assert.equal(health.body.ok, true)
  assert.deepEqual(health.body.data.features, ['announcements'])
  assert.equal(health.body.data.tokenRequired, false)
  assert.equal(health.body.data.autoCheckin, false)
  assert.deepEqual(health.body.data.tools, ['qai_announcements'])
  assert.equal(health.body.data.toolVisibility.qai_announcements, 'visible')

  const token = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/token')
  assert.equal(token.status, 404)
})

test('公告版：匿名拉取、白名单字段、缓存、304 与刷新失败保留旧值', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-announcements', mock)

  const first = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/announcements')
  assert.equal(first.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.data.count, 5)
  assert.equal(first.body.data.stale, false)
  const firstItem = first.body.data.items[0]
  assert.deepEqual(Object.keys(firstItem).sort(), ['content', 'id', 'publishDate', 'type'])
  assert.ok(!first.text.includes('ignored'))
  // 公告内容里的简单 HTML 已被转成可读纯文本（不保留标签/脚本），长公告正文完整保留
  const warningItem = first.body.data.items.find((item) => item.type === 'warning')
  assert.ok(warningItem.content.includes('安全提醒'))
  assert.ok(warningItem.content.includes('应当按纯文本显示'))
  assert.ok(!warningItem.content.includes('<img'))
  assert.ok(!warningItem.content.includes('<script'))
  assert.ok(!warningItem.content.includes('window.__dqXss'))
  const longItem = first.body.data.items.find((item) => item.type === 'success')
  assert.ok(longItem.content.startsWith('这是一条很长的测试公告'))
  assert.ok(longItem.content.length > 200)
  assert.equal(countRequests(mock, 'GET', '/api/announcements'), 1)
  const annReq = mock.state.requests.find((r) => r.path.startsWith('/api/announcements'))
  assert.equal(annReq.authPresent, false, '公告请求必须是匿名的，不能带 Authorization')
  assert.ok(!first.text.includes('tester@example'))

  // 10 分钟内再次读取走内存缓存，不再请求上游
  const second = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/announcements')
  assert.equal(second.body.data.count, 5)
  assert.equal(countRequests(mock, 'GET', '/api/announcements'), 1)

  // 强制刷新：带 If-None-Match -> mock 返回 304 -> 复用缓存
  const third = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/announcements?refresh=1')
  assert.equal(third.status, 200)
  assert.equal(third.body.data.count, 5)
  assert.equal(third.body.data.stale, false)
  assert.equal(countRequests(mock, 'GET', '/api/announcements'), 2)
  const lastReq = mock.state.requests.filter((r) => r.path.startsWith('/api/announcements')).pop()
  assert.equal(lastReq.status, 304)

  // 刷新失败（500）且已有缓存：返回旧内容 + stale + warning
  mock.state.failNext = { method: 'GET', path: '/api/announcements', mode: '500' }
  const stale = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/announcements?refresh=1')
  assert.equal(stale.status, 200)
  assert.equal(stale.body.ok, true)
  assert.equal(stale.body.data.stale, true)
  assert.equal(stale.body.data.count, 5)
  assert.match(stale.body.data.warning, /刷新失败/)
  assert.match(stale.body.data.warning, /暂时繁忙/)
  assertLogsClean(ctx)
})

test('公告版：首次就失败时返回人话错误；工具输出被截断且不含敏感信息', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-announcements', mock)
  mock.state.failNext = { method: 'GET', path: '/api/announcements', mode: '429' }
  const failed = await callPlugin(ctx, 'dsh-qai-announcements', 'GET', '/announcements')
  assert.equal(failed.status, 429)
  assert.equal(failed.body.ok, false)
  assert.equal(failed.body.code, 'RATE_LIMITED')
  assert.match(failed.body.message, /太频繁/)

  const tool = ctx.tools.get('qai_announcements')
  assert.ok(tool.description.includes('不需要令牌'))
  const value = await tool.execute({ limit: 2 }, { signal: new AbortController().signal })
  // 校验工具输出符合 schema 的基本形状（必需字段齐全、enum/类型正确）
  assert.equal(value.ok, true)
  assert.equal(value.total, 5)
  assert.equal(value.items.length, 2)
  assert.ok(value.items.every((item) => item.content.length <= 600))
  const rendered = tool.output.render({ limit: 2 }, value)
  assert.equal(rendered[0].type, 'text')
  assert.match(rendered[0].text, /Q AI 公告/)
  assert.match(rendered[0].text, /共 5 条/)

  const limited = await tool.execute({ limit: 999 }, { signal: new AbortController().signal })
  assert.ok(limited.items.length <= 10)
  const errorValue = await tool.execute({ limit: 2 }, { signal: new AbortController().signal })
  assert.equal(errorValue.ok, true)
  assertLogsClean(ctx)
})

// ============================================================================
// 签到版
// ============================================================================

test('签到版：路由/工具注册；源码与运行期均无自动/定时签到', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)
  assert.equal(ctx.routes[0].path, '/dsh-qai-checkin/api')
  assert.equal(ctx.routes[0].auth, 'required')
  assert.deepEqual(Array.from(ctx.tools.keys()), ['qai_checkin'])
  const health = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/health')
  assert.equal(health.body.data.autoCheckin, false)
  assert.deepEqual(health.body.data.tools, ['qai_checkin'])
  assert.equal(health.body.data.toolVisibility.qai_checkin, 'visible')

  // 静态断言：签到版所有文件都没有 setInterval / setTimeout / 定时器；也没有自动调用 /checkin 的启动逻辑
  const pkgDir = path.join(repoRoot, 'packages', 'dsh-qai-checkin')
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.js')) files.push(full)
    }
  }
  walk(pkgDir)
  assert.ok(files.length >= 10)
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    assert.ok(!/setInterval\s*\(/.test(text), file + ' must not use setInterval')
    assert.ok(!/setTimeout\s*\(/.test(text), file + ' must not use setTimeout')
    assert.ok(!/requestAnimationFrame|setImmediate/.test(text), file + ' must not schedule timers')
  }
  // 启动后不产生任何上游请求（插件加载本身绝不联网）
  assert.equal(mock.state.requests.length, 0)
})

test('签到版：未绑定令牌 / 令牌格式错误 / 无效令牌 / 权限不足都不保存', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)

  const noToken = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/token')
  assert.equal(noToken.body.data.configured, false)

  const check = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(check.status, 400)
  assert.equal(check.body.ok, false)
  assert.equal(check.body.code, 'NO_TOKEN')
  assert.match(check.body.message, /还没有绑定/)
  assert.equal(mock.state.requests.length, 0)
  assert.equal(ctx.refs.size, 0)

  const sk = await saveToken(ctx, 'dsh-qai-checkin', 'sk-' + 'a'.repeat(48))
  assert.equal(sk.status, 400)
  assert.equal(sk.body.code, 'BAD_TOKEN_FORMAT')
  assert.match(sk.body.message, /sk-/)
  assert.equal(ctx.refs.size, 0)

  for (const bad of ['', 'nap_123', 'not-a-token', 'nap_' + 'a'.repeat(10) + ' ' + 'b'.repeat(12)]) {
    const res = await saveToken(ctx, 'dsh-qai-checkin', bad)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.code, 'BAD_TOKEN_FORMAT')
  }
  assert.equal(mock.state.requests.length, 0)

  const revoked = await saveToken(ctx, 'dsh-qai-checkin', TOK.revoked)
  assert.equal(revoked.status, 400)
  assert.equal(revoked.body.code, 'TOKEN_INVALID')
  assert.match(revoked.body.message, /无效或已被撤销/)
  assert.equal(ctx.refs.size, 0)
  assertNoSecrets(revoked.text, [TOK.revoked])

  const expired = await saveToken(ctx, 'dsh-qai-checkin', TOK.expired)
  assert.equal(expired.status, 400)
  assert.equal(expired.body.code, 'TOKEN_EXPIRED')
  assert.match(expired.body.message, /已过期/)
  assert.equal(ctx.refs.size, 0)
  assertNoSecrets(expired.text, [TOK.expired])

  const wrongScope = await saveToken(ctx, 'dsh-qai-checkin', TOK.profile)
  assert.equal(wrongScope.status, 400)
  assert.equal(wrongScope.body.code, 'TOKEN_REJECTED')
  assert.match(wrongScope.body.message, /checkin:read/)
  assert.equal(ctx.refs.size, 0)
  assertLogsClean(ctx, [TOK.revoked, TOK.expired])
})

test('签到版：保存令牌（专用权限校验）→ 查询状态 → 手动签到 → 幂等不重复 POST', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)

  // 只有 checkin:read/write、没有 profile:read：仍可保存，但提示额度不可用
  const partial = await saveToken(ctx, 'dsh-qai-checkin', TOK.checkinOnly)
  assert.equal(partial.status, 200)
  assert.equal(partial.body.ok, true)
  assert.equal(partial.body.data.configured, true)
  assert.ok(Array.isArray(partial.body.data.warnings) && partial.body.data.warnings.some((w) => w.includes('profile:read')))
  assert.equal(ctx.refs.get('QAI_CHECKIN_ACCESS_TOKEN'), TOK.checkinOnly)
  assertNoSecrets(partial.text, [TOK.checkinOnly])
  assert.ok(!partial.text.includes(TOK.checkinOnly))
  assert.ok(partial.body.data.masked && partial.body.data.masked !== TOK.checkinOnly)

  const partialStatus = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(partialStatus.body.ok, true)
  assert.equal(partialStatus.body.data.checkedInToday, false)
  assert.equal(partialStatus.body.data.quota.available, false)
  assert.match(partialStatus.body.data.quota.message, /profile:read/)
  assertNoSecrets(partialStatus.text, [TOK.checkinOnly])

  // 更换为完整权限令牌：警告消失
  const saved = await saveToken(ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal(saved.body.ok, true)
  assert.deepEqual(saved.body.data.warnings, [])
  assert.equal(ctx.refs.get('QAI_CHECKIN_ACCESS_TOKEN'), TOK.checkin)
  // 保存时用临时令牌验证，之后才落盘；返回中绝不出现明文
  assertNoSecrets(saved.text, [TOK.checkin])
  assert.ok(!JSON.stringify(saved.body).includes(TOK.checkin))

  const status = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(status.status, 200)
  const data = status.body.data
  assert.equal(data.checkedInToday, false)
  assert.equal(data.checkinEnabled, true)
  assert.equal(data.turnstileRequired, false)
  assert.equal(data.todayRewardQuota, null)
  assert.equal(data.todayRewardYuan, '')
  assert.equal(data.quota.available, true)
  assert.equal(data.quota.totalYuan, '29.20')
  assert.equal(data.quota.walletYuan, '21.90')
  assert.equal(data.quota.limitedYuan, '7.30')
  assertNoSecrets(status.text, [TOK.checkin])
  assert.ok(!status.text.includes('tester@example'))
  assert.ok(!status.text.includes('aff_code'))
  assert.ok(!status.text.includes('today_award_marker'))
  assert.equal(countRequests(mock, 'POST', '/api/user/checkin'), 0)

  // 手动签到
  const checked = await callPlugin(ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(checked.status, 200)
  const c = checked.body.data
  assert.equal(c.already, false)
  assert.equal(c.justCheckedIn, true)
  assert.equal(c.checkedInToday, true)
  assert.equal(c.rewardQuota, 150000)
  assert.equal(c.rewardYuan, '2.19')
  assert.match(c.message, /签到成功/)
  assert.equal(c.confirmedByStatus, true)
  assert.equal(c.quota.totalYuan, '31.39')
  assert.equal(c.quota.limitedYuan, '9.49')
  assert.equal(mock.state.checkins.length, 1)
  assert.equal(countRequests(mock, 'POST', '/api/user/checkin'), 1)
  assertNoSecrets(checked.text, [TOK.checkin])

  // 再次签到：预检发现今日已签，直接返回已签到，不再发 POST
  const again = await callPlugin(ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(again.status, 200)
  assert.equal(again.body.data.already, true)
  assert.equal(again.body.data.justCheckedIn, false)
  assert.match(again.body.data.message, /今日已签到/)
  assert.equal(again.body.data.rewardYuan, '2.19')
  assert.equal(countRequests(mock, 'POST', '/api/user/checkin'), 1)

  // 状态反映今日已签与奖励
  const after = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(after.body.data.checkedInToday, true)
  assert.equal(after.body.data.todayRewardYuan, '2.19')
  assert.equal(after.body.data.totalCheckins, 1)
  assert.equal(after.body.data.records.length, 1)
  assert.equal(after.body.data.records[0].date, todayShanghai().date)

  // 上游收到的请求：带 Bearer 的签到 GET/POST、额度 GET；/api/status 匿名
  const checkinGets = mock.state.requests.filter((r) => r.method === 'GET' && r.path.startsWith('/api/user/checkin'))
  assert.ok(checkinGets.length > 0)
  assert.ok(checkinGets.every((r) => r.authPresent === true))
  const statusReq = mock.state.requests.find((r) => r.path === '/api/status')
  assert.ok(statusReq && statusReq.authPresent === false, '/api/status 必须匿名调用')
  assertLogsClean(ctx, [TOK.checkin, TOK.checkinOnly])
})

test('签到版：清除令牌后立即失效；权限被收回/令牌过期时给出人话提示', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)
  await saveToken(ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal((await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/token')).body.data.configured, true)

  // 上游把令牌标记为过期
  mock.state.tokens.get(TOK.checkin).expired = true
  const expired = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(expired.status, 401)
  assert.equal(expired.body.code, 'TOKEN_EXPIRED')
  assert.match(expired.body.message, /已过期/)
  assertNoSecrets(expired.text, [TOK.checkin])

  // 恢复有效但收回 checkin:read 权限
  mock.state.tokens.get(TOK.checkin).expired = false
  mock.state.tokens.get(TOK.checkin).scopes.delete('checkin:read')
  const denied = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(denied.status, 403)
  assert.equal(denied.body.code, 'SCOPE_DENIED')
  assert.match(denied.body.message, /checkin:read/)
  mock.state.tokens.get(TOK.checkin).scopes.add('checkin:read')

  // 清除令牌
  const cleared = await callPlugin(ctx, 'dsh-qai-checkin', 'DELETE', '/token')
  assert.equal(cleared.body.ok, true)
  assert.equal(cleared.body.data.configured, false)
  assert.equal(ctx.refs.has('QAI_CHECKIN_ACCESS_TOKEN'), false)
  const afterClear = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(afterClear.body.code, 'NO_TOKEN')
  assertLogsClean(ctx, [TOK.checkin])
})

test('签到版：legacy wallet:read/write 在兼容期内可用；关闭兼容后只认 checkin:* 专用权限', async (t) => {
  const legacyMock = await startMock(t, { legacyScopes: true })
  const a = await mount(t, 'dsh-qai-checkin', legacyMock)
  const savedLegacy = await saveToken(a.ctx, 'dsh-qai-checkin', TOK.wallet)
  assert.equal(savedLegacy.body.ok, true)
  assert.equal(savedLegacy.body.data.warnings.length, 1) // profile:read 缺失 -> 只有额度提示
  const st = await callPlugin(a.ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(st.body.ok, true)
  const ck = await callPlugin(a.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(ck.body.ok, true)
  assert.equal(ck.body.data.already, false)

  const strictMock = await startMock(t, { legacyScopes: false })
  const b = await mount(t, 'dsh-qai-checkin', strictMock)
  const deniedLegacy = await saveToken(b.ctx, 'dsh-qai-checkin', TOK.wallet)
  assert.equal(deniedLegacy.body.ok, false)
  assert.equal(deniedLegacy.body.code, 'TOKEN_REJECTED')
  assert.match(deniedLegacy.body.message, /checkin:read/)
  const okDedicated = await saveToken(b.ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal(okDedicated.body.ok, true)
  const ck2 = await callPlugin(b.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(ck2.body.ok, true)
})

test('签到版：Turnstile 开启时拒绝代签且不发 POST；站点关闭签到时给出友好状态', async (t) => {
  const turnstileMock = await startMock(t, { turnstileCheck: true })
  const a = await mount(t, 'dsh-qai-checkin', turnstileMock)
  const saved = await saveToken(a.ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal(saved.body.ok, true)
  const status = await callPlugin(a.ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(status.body.data.turnstileRequired, true)
  const res = await callPlugin(a.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(res.status, 400)
  assert.equal(res.body.code, 'TURNSTILE_REQUIRED')
  assert.match(res.body.message, /人机验证/)
  assert.equal(countRequests(turnstileMock, 'POST', '/api/user/checkin'), 0)

  const disabledMock = await startMock(t, { checkinEnabled: false })
  const b = await mount(t, 'dsh-qai-checkin', disabledMock)
  const savedB = await saveToken(b.ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal(savedB.body.ok, true, '站点关闭签到时应仍允许保存格式与权限正确的令牌')
  const statusB = await callPlugin(b.ctx, 'dsh-qai-checkin', 'GET', '/checkin')
  assert.equal(statusB.status, 200)
  assert.equal(statusB.body.data.checkinEnabled, false)
  assert.equal(statusB.body.data.checkedInToday, false)
  const postB = await callPlugin(b.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(postB.status, 400)
  assert.equal(postB.body.code, 'CHECKIN_DISABLED')
  assert.equal(countRequests(disabledMock, 'POST', '/api/user/checkin'), 0)
})

test('签到版：POST 并发/已签业务错误/断网对账（不重试 POST）', async (t) => {
  // 1) 预检未签但 POST 时已被别的请求签上（Already checked in today）
  const mock1 = await startMock(t)
  const a = await mount(t, 'dsh-qai-checkin', mock1)
  await saveToken(a.ctx, 'dsh-qai-checkin', TOK.checkin)
  mock1.state.alreadyOnPost = true
  const race = await callPlugin(a.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(race.status, 200)
  assert.equal(race.body.data.already, true)
  assert.equal(race.body.data.checkedInToday, true)
  assert.equal(race.body.data.rewardYuan, '2.19')
  assert.equal(countRequests(mock1, 'POST', '/api/user/checkin'), 1)

  // 2) 断网但服务端其实已记账 -> 只 GET 对账，返回成功
  const mock2 = await startMock(t)
  const b = await mount(t, 'dsh-qai-checkin', mock2)
  await saveToken(b.ctx, 'dsh-qai-checkin', TOK.checkin)
  mock2.state.failNext = { method: 'POST', path: '/api/user/checkin', mode: 'drop-after-commit' }
  const reconciled = await callPlugin(b.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(reconciled.status, 200)
  assert.equal(reconciled.body.ok, true)
  assert.equal(reconciled.body.data.already, true)
  assert.equal(reconciled.body.data.reconciled, true)
  assert.equal(reconciled.body.data.checkedInToday, true)
  assert.match(reconciled.body.data.message, /已通过签到记录确认/)
  assert.equal(countRequests(mock2, 'POST', '/api/user/checkin'), 1)
  assert.equal(mock2.state.checkins.length, 1)

  // 3) 断网且服务端未记账 -> 不能重试 POST；提示结果不确定
  const mock3 = await startMock(t)
  const c = await mount(t, 'dsh-qai-checkin', mock3)
  await saveToken(c.ctx, 'dsh-qai-checkin', TOK.checkin)
  mock3.state.failNext = { method: 'POST', path: '/api/user/checkin', mode: 'drop-before-commit' }
  const uncertain = await callPlugin(c.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(uncertain.status, 504)
  assert.equal(uncertain.body.ok, false)
  assert.equal(uncertain.body.code, 'CHECKIN_UNCERTAIN')
  assert.match(uncertain.body.message, /不要连续重复点击/)
  assert.equal(countRequests(mock3, 'POST', '/api/user/checkin'), 1)
  assert.equal(mock3.state.checkins.length, 0)

  // 4) 上游业务失败（签到失败，请稍后重试）-> 对账未签 -> 不确定，不重试
  const mock4 = await startMock(t, { businessFailureOnCheckin: true })
  const d = await mount(t, 'dsh-qai-checkin', mock4)
  await saveToken(d.ctx, 'dsh-qai-checkin', TOK.checkin)
  const failed = await callPlugin(d.ctx, 'dsh-qai-checkin', 'POST', '/checkin', { json: {} })
  assert.equal(failed.body.ok, false)
  assert.equal(failed.body.code, 'CHECKIN_UNCERTAIN')
  assert.equal(countRequests(mock4, 'POST', '/api/user/checkin'), 1)
  assertLogsClean(a.ctx, [TOK.checkin])
  assertLogsClean(b.ctx, [TOK.checkin])
  assertLogsClean(c.ctx, [TOK.checkin])
  assertLogsClean(d.ctx, [TOK.checkin])
})

test('签到版：工具 qai_checkin 的 status/checkin 与输出约束', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)
  const tool = ctx.tools.get('qai_checkin')
  assert.ok(tool.description.includes('严禁自动、定时或预测性调用'))
  assert.deepEqual(tool.parameters.properties.action.enum, ['status', 'checkin'])
  assert.equal(tool.parameters.required[0], 'action')

  const noToken = await tool.execute({ action: 'status' }, { signal: new AbortController().signal })
  assert.equal(noToken.ok, false)
  assert.equal(noToken.errorCode, 'NO_TOKEN')
  assert.equal(typeof noToken.message, 'string')
  assert.deepEqual(Object.keys(noToken).sort(), [...tool.output.schema.required].sort())

  await saveToken(ctx, 'dsh-qai-checkin', TOK.checkin)
  const status = await tool.execute({ action: 'status' }, { signal: new AbortController().signal })
  assert.equal(status.ok, true)
  assert.equal(status.checkedInToday, false)
  assert.equal(status.quotaAvailable, true)
  assert.equal(status.totalAvailableYuan, '29.20')
  assert.equal(status.walletYuan, '21.90')
  assert.equal(status.limitedYuan, '7.30')
  assertNoSecrets(JSON.stringify(status), [TOK.checkin])
  const statusText = tool.output.render({ action: 'status' }, status)[0].text
  assert.match(statusText, /今日：未签到/)
  assert.match(statusText, /当前额度：总可用 ¥29\.20/)
  assertNoSecrets(statusText, [TOK.checkin])

  const done = await tool.execute({ action: 'checkin' }, { signal: new AbortController().signal })
  assert.equal(done.ok, true)
  assert.equal(done.checkedInToday, true)
  assert.equal(done.alreadyCheckedIn, false)
  assert.equal(done.rewardYuan, '2.19')
  assert.match(done.message, /签到成功/)
  assertNoSecrets(JSON.stringify(done), [TOK.checkin])
  const doneText = tool.output.render({ action: 'checkin' }, done)[0].text
  assert.match(doneText, /签到成功/)
  assert.match(doneText, /今日：已签到/)
  assertNoSecrets(doneText, [TOK.checkin])

  const again = await tool.execute({ action: 'checkin' }, { signal: new AbortController().signal })
  assert.equal(again.ok, true)
  assert.equal(again.alreadyCheckedIn, true)
  assert.equal(countRequests(mock, 'POST', '/api/user/checkin'), 1)
  assertLogsClean(ctx, [TOK.checkin])
})

// ============================================================================
// 密钥版
// ============================================================================

test('密钥版：令牌验证只接受 api_key:read/write；保存后列表强制脱敏', async (t) => {
  const mock = await startMock(t, { existingKeys: [{ name: 'existing-key' }] })
  const rawKey = mock.state.keys[0].key
  const fullKey = 'sk-' + rawKey
  const { ctx } = await mount(t, 'dsh-qai-keys', mock)

  const health = await callPlugin(ctx, 'dsh-qai-keys', 'GET', '/health')
  assert.deepEqual(health.body.data.tools, ['qai_keys'])
  assert.deepEqual(health.body.data.features, ['keys'])

  const wrongScope = await saveToken(ctx, 'dsh-qai-keys', TOK.profile)
  assert.equal(wrongScope.body.ok, false)
  assert.equal(wrongScope.body.code, 'TOKEN_REJECTED')
  assert.match(wrongScope.body.message, /api_key:read/)
  assert.equal(ctx.refs.size, 0)

  const writeOnly = await saveToken(ctx, 'dsh-qai-keys', TOK.keysWriteOnly)
  assert.equal(writeOnly.body.ok, false)
  assert.match(writeOnly.body.message, /api_key:read/)

  const saved = await saveToken(ctx, 'dsh-qai-keys', TOK.keys)
  assert.equal(saved.body.ok, true)
  assert.deepEqual(saved.body.data.warnings, [])
  assert.equal(ctx.refs.get('QAI_KEYS_ACCESS_TOKEN'), TOK.keys)
  assertNoSecrets(saved.text, [TOK.keys])

  const list = await callPlugin(ctx, 'dsh-qai-keys', 'GET', '/keys')
  assert.equal(list.status, 200)
  assert.equal(list.body.data.total, 1)
  const item = list.body.data.items[0]
  assert.equal(item.name, 'existing-key')
  assert.match(item.maskedKey, /^sk-.+\*{5,}.+$/)
  assert.ok(!list.text.includes(rawKey))
  assert.ok(!list.text.includes(fullKey))
  assert.equal(item.statusLabel, '启用')
  assert.equal(item.unlimitedQuota, true)
  assertNoSecrets(list.text, [TOK.keys, rawKey])

  const tool = ctx.tools.get('qai_keys')
  const value = await tool.execute({ action: 'list' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.equal(value.count, 1)
  assert.match(value.keys[0].maskedKey, /^sk-.+\*{5,}/)
  assert.ok(!JSON.stringify(value).includes(fullKey))
  assert.ok(!JSON.stringify(value).includes(rawKey))
  const rendered = tool.output.render({ action: 'list' }, value)[0].text
  assert.match(rendered, /Q AI 密钥/)
  assert.match(rendered, /existing-key/)
  assert.ok(!rendered.includes(fullKey))
  assertNoSecrets(JSON.stringify(value) + rendered, [TOK.keys])
  assertLogsClean(ctx, [TOK.keys])
})

test('密钥版：新建（当前站点不返回明文时引导官网复制）、不调用 reveal、完整密钥不进日志/列表', async (t) => {
  const mock = await startMock(t, { existingKeys: [{ name: 'existing-key' }], oneTimeKeyInCreate: false })
  const { ctx } = await mount(t, 'dsh-qai-keys', mock)
  await saveToken(ctx, 'dsh-qai-keys', TOK.keys)

  const created = await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'dsh-chat' } })
  assert.equal(created.status, 200)
  const d = created.body.data
  assert.equal(d.created, true)
  assert.equal(d.name, 'dsh-chat')
  assert.equal(d.oneTimeKey, '')
  assert.equal(d.oneTimeKeyAvailable, false)
  assert.match(d.message, /没有在新建时返回完整密钥/)
  assert.match(d.message, /api_key:reveal/)
  assert.ok(d.maskedKey.startsWith('sk-'))
  assert.ok(d.maskedKey.includes('*'))

  assert.equal(mock.state.keys.length, 2)
  const newEntry = mock.state.keys.find((k) => k.name === 'dsh-chat')
  assert.ok(newEntry)
  assert.equal(newEntry.unlimited_quota, true)
  assert.equal(newEntry._lastCreateBody.name, 'dsh-chat')
  assert.equal(newEntry._lastCreateBody.unlimited_quota, true)
  assert.equal(newEntry._lastCreateBody.remain_quota, 0)
  assert.equal(newEntry._lastCreateBody.expired_time, -1)
  assert.equal(newEntry._lastCreateBody.allow_user_quota_query, true)
  assert.equal(newEntry._lastCreateBody.group, '')

  // 绝不调用完整密钥接口
  assert.equal(mock.state.revealCalls, 0)
  assert.ok(!mock.state.requests.some((r) => /\/key$|\/batch\/keys$/.test(r.path.split('?')[0])))
  const fullKey = 'sk-' + newEntry.key
  assertNoSecrets(created.text, [TOK.keys, newEntry.key])

  const list = await callPlugin(ctx, 'dsh-qai-keys', 'GET', '/keys')
  assert.equal(list.body.data.total, 2)
  assert.ok(!list.text.includes(newEntry.key))
  assert.ok(!list.text.includes(fullKey))
  assert.ok(mock.state.requests.every((r) => r.tokenLabel === 'keys' || r.path === '/api/status'))

  assertLogsClean(ctx, [TOK.keys, newEntry.key])
})

test('密钥版：站点一次性返回明文时只展示一次；列表仍脱敏；额度换算；上限与删除错误', async (t) => {
  const mock = await startMock(t, { oneTimeKeyInCreate: true, existingKeys: [{ name: 'existing-key' }], maxTokens: 3 })
  const { ctx } = await mount(t, 'dsh-qai-keys', mock)
  await saveToken(ctx, 'dsh-qai-keys', TOK.keys)

  const created = await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'one-time', unlimitedQuota: true } })
  assert.equal(created.status, 200)
  const d = created.body.data
  const entry = mock.state.keys.find((k) => k.name === 'one-time')
  const fullKey = 'sk-' + entry.key
  assert.equal(d.oneTimeKeyAvailable, true)
  assert.equal(d.oneTimeKey, fullKey)
  assert.equal(d.id, entry.id)
  assert.match(d.message, /只显示这一次/)
  assert.equal(mock.state.revealCalls, 0)

  // 之后列表接口绝不再出现完整密钥
  const list = await callPlugin(ctx, 'dsh-qai-keys', 'GET', '/keys')
  assert.ok(!list.text.includes(entry.key))
  assert.ok(!list.text.includes(fullKey))
  assert.equal(list.body.data.total, 2)

  // 按金额设置额度：73 元 -> 73 / 7.3 * 500000 = 5,000,000 quota（站点自动换算）
  const limited = await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'limited-key', unlimitedQuota: false, quotaYuan: 73 } })
  assert.equal(limited.status, 200)
  const limitedEntry = mock.state.keys.find((k) => k.name === 'limited-key')
  assert.equal(limitedEntry.unlimited_quota, false)
  assert.equal(limitedEntry.remain_quota, 5000000)

  // 达到上限：key limit reached -> 人话错误
  const over = await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'too-many' } })
  assert.equal(over.body.ok, false)
  assert.equal(over.body.code, 'KEY_LIMIT_REACHED')
  assert.match(over.body.message, /数量已经达到站点上限/)

  // 名称校验
  assert.equal((await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: '   ' } })).body.code, 'BAD_REQUEST')
  assert.equal((await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'x'.repeat(51) } })).body.code, 'BAD_REQUEST')
  assert.equal((await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'a\nb' } })).body.code, 'BAD_REQUEST')
  const badQuota = await callPlugin(ctx, 'dsh-qai-keys', 'POST', '/keys', { json: { name: 'q', unlimitedQuota: false, quotaYuan: -1 } })
  assert.equal(badQuota.body.code, 'BAD_REQUEST')

  // 删除
  const removed = await callPlugin(ctx, 'dsh-qai-keys', 'DELETE', '/keys/' + entry.id)
  assert.equal(removed.status, 200)
  assert.equal(removed.body.data.deleted, true)
  assert.ok(!mock.state.keys.some((k) => k.id === entry.id))
  const listAfter = await callPlugin(ctx, 'dsh-qai-keys', 'GET', '/keys')
  assert.equal(listAfter.body.data.total, 2)
  assert.ok(!listAfter.text.includes('one-time'))

  // 再删同一个（不存在）：404 人话
  const again = await callPlugin(ctx, 'dsh-qai-keys', 'DELETE', '/keys/' + entry.id)
  assert.equal(again.status, 404)
  assert.equal(again.body.ok, false)
  assert.equal(again.body.code, 'NOT_FOUND')
  assert.match(again.body.message, /已经被删除或不存在/)

  const badId = await callPlugin(ctx, 'dsh-qai-keys', 'DELETE', '/keys/not-a-number')
  assert.equal(badId.status, 400)
  assert.equal(badId.body.code, 'BAD_REQUEST')

  assert.equal(mock.state.revealCalls, 0)
  assert.ok(!mock.state.requests.some((r) => /\/key$|\/batch\/keys$/.test(r.path.split('?')[0])))
  assertLogsClean(ctx, [TOK.keys, entry.key, limitedEntry.key])
})

test('密钥版：工具只读且不泄漏完整密钥；无令牌提示绑定', async (t) => {
  const mock = await startMock(t, { existingKeys: [{ name: 'existing-key' }] })
  const { ctx } = await mount(t, 'dsh-qai-keys', mock)
  const tool = ctx.tools.get('qai_keys')
  assert.deepEqual(tool.parameters.properties.action.enum, ['list'])
  assert.ok(tool.description.includes('只读'))

  const noToken = await tool.execute({ action: 'list' }, { signal: new AbortController().signal })
  assert.equal(noToken.ok, false)
  assert.equal(noToken.errorCode, 'NO_TOKEN')
  const badAction = await tool.execute({ action: 'create' }, { signal: new AbortController().signal })
  assert.equal(badAction.ok, false)
  assert.equal(badAction.errorCode, 'BAD_REQUEST')
  assert.equal(mock.state.keys.length, 1)

  await saveToken(ctx, 'dsh-qai-keys', TOK.keys)
  const value = await tool.execute({ action: 'list' }, { signal: new AbortController().signal })
  assert.equal(value.ok, true)
  assert.ok(!JSON.stringify(value).includes('sk-' + mock.state.keys[0].key))
  assertLogsClean(ctx, [TOK.keys, mock.state.keys[0].key])
})

// ============================================================================
// 合集
// ============================================================================

test('合集：一个令牌覆盖五功能；部分权限缺失时保存并给出警告；公告始终匿名', async (t) => {
  const mock = await startMock(t, { existingKeys: [{ name: 'existing-key' }] })
  const { ctx } = await mount(t, 'dsh-qai-all', mock)
  assert.equal(ctx.routes[0].path, '/dsh-qai-all/api')
  assert.deepEqual(Array.from(ctx.tools.keys()).sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])
  const health = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/health')
  assert.deepEqual(health.body.data.features, ['checkin', 'announcements', 'keys', 'subscription', 'usage'])
  assert.equal(health.body.data.tokenRequired, true)
  assert.equal(health.body.data.autoCheckin, false)
  assert.deepEqual(health.body.data.tools.slice().sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])

  // 只有 profile:read：所有必需检查都失败 -> 拒绝保存
  const none = await saveToken(ctx, 'dsh-qai-all', TOK.profile)
  assert.equal(none.body.ok, false)
  assert.equal(none.body.code, 'TOKEN_REJECTED')
  assert.equal(ctx.refs.size, 0)

  // 只有签到权限：签到可用、密钥不可用 -> 保存并警告缺少 api_key:read
  const partial = await saveToken(ctx, 'dsh-qai-all', TOK.checkin)
  assert.equal(partial.status, 200)
  assert.equal(partial.body.ok, true)
  assert.equal(ctx.refs.get('QAI_ASSISTANT_ACCESS_TOKEN'), TOK.checkin)
  const warn = partial.body.data.warnings.join('\n')
  assert.match(warn, /api_key:read/)
  const checks = partial.body.data.checks
  assert.ok(checks.find((c) => c.feature === 'checkin').ok)
  assert.ok(checks.find((c) => c.feature === 'quota').ok)
  assert.equal(checks.find((c) => c.feature === 'keys').ok, false)
  assertNoSecrets(partial.text, [TOK.checkin])

  const ann = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/announcements')
  assert.equal(ann.body.ok, true)
  assert.equal(ann.body.data.count, 5)
  const annReq = mock.state.requests.filter((r) => r.path.startsWith('/api/announcements')).pop()
  assert.equal(annReq.authPresent, false, '合集里公告也必须匿名请求')

  const ck = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/checkin')
  assert.equal(ck.body.ok, true)
  const keysDenied = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/keys')
  assert.equal(keysDenied.status, 403)
  assert.equal(keysDenied.body.code, 'SCOPE_DENIED')
  assert.match(keysDenied.body.message, /api_key:read/)

  // 换成全权限令牌：全部通过
  // 先用「签到 + 密钥 + 订阅」三类权限齐全的令牌验证所有检查项通过
  const completeToken = mkToken('completeV2Scopes')
  mock.state.tokens.set(completeToken, { scopes: new Set(['checkin:read', 'checkin:write', 'profile:read', 'api_key:read', 'api_key:write', 'subscription:read', 'subscription:write', 'usage:read']), label: 'complete' })
  const full = await saveToken(ctx, 'dsh-qai-all', completeToken)
  assert.equal(full.body.ok, true)
  assert.deepEqual(full.body.data.warnings, [])
  assert.ok(full.body.data.checks.every((c) => c.ok))
  assert.equal(ctx.refs.get('QAI_ASSISTANT_ACCESS_TOKEN'), completeToken)

  const keys = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/keys')
  assert.equal(keys.body.ok, true)
  assert.equal(keys.body.data.total, 1)
  const created = await callPlugin(ctx, 'dsh-qai-all', 'POST', '/keys', { json: { name: 'all-key' } })
  assert.equal(created.body.ok, true)
  assert.equal(created.body.data.created, true)
  const ckPost = await callPlugin(ctx, 'dsh-qai-all', 'POST', '/checkin', { json: {} })
  assert.equal(ckPost.body.ok, true)
  assert.equal(ckPost.body.data.already, false)
  assert.equal(ckPost.body.data.rewardYuan, '2.19')

  const ann2 = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/announcements?refresh=1')
  const annReq2 = mock.state.requests.filter((r) => r.path.startsWith('/api/announcements')).pop()
  assert.equal(annReq2.authPresent, false, '绑定令牌后公告仍必须匿名请求')
  assert.equal(ann2.body.ok, true)

  // 工具都能用，输出不含令牌或完整密钥
  for (const [name, args] of [['qai_checkin', { action: 'status' }], ['qai_announcements', { limit: 2 }], ['qai_keys', { action: 'list' }], ['qai_subscription', { action: 'status' }]]) {
    const tool = ctx.tools.get(name)
    const value = await tool.execute(args, { signal: new AbortController().signal })
    assert.equal(value.ok, true)
    assertNoSecrets(JSON.stringify(value), [completeToken, TOK.full, ...mock.state.keys.map((k) => k.key)])
    assertNoSecrets(tool.output.render(args, value)[0].text, [completeToken, TOK.full, ...mock.state.keys.map((k) => k.key)])
  }
  assert.equal(mock.state.revealCalls, 0)
  assertLogsClean(ctx, [completeToken, TOK.full, TOK.checkin, ...mock.state.keys.map((k) => k.key)])
})

// ============================================================================
// 安全 / 路由 / 降级 / 共存
// ============================================================================

test('路由安全：仅 owner、要求 JSON Content-Type、请求体上限、方法/路径/非法 JSON', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-checkin', mock)

  for (const peer of [GUEST_PEER, null, { principal: { kind: 'remote-viewer' } }]) {
    const denied = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/health', { peer })
    assert.equal(denied.status, 403)
    assert.equal(denied.body.code, 'OWNER_ONLY')
  }

  const noCt = await saveToken(ctx, 'dsh-qai-checkin', TOK.checkin, { omitContentType: true })
  assert.equal(noCt.status, 415)
  assert.equal(noCt.body.code, 'JSON_REQUIRED')
  assert.equal(ctx.refs.size, 0)

  const big = await callPlugin(ctx, 'dsh-qai-checkin', 'POST', '/token', {
    headers: { 'content-type': 'application/json' },
    rawBody: JSON.stringify({ token: 'x'.repeat(17000) }),
  })
  assert.equal(big.status, 413)
  assert.equal(big.body.code, 'BODY_TOO_LARGE')

  const badJson = await callPlugin(ctx, 'dsh-qai-checkin', 'POST', '/token', { headers: { 'content-type': 'application/json' }, rawBody: '{not-json' })
  assert.equal(badJson.status, 400)
  assert.equal(badJson.body.code, 'INVALID_JSON')

  const arrayJson = await callPlugin(ctx, 'dsh-qai-checkin', 'POST', '/token', { headers: { 'content-type': 'application/json' }, rawBody: '[1,2]' })
  assert.equal(arrayJson.status, 400)
  assert.equal(arrayJson.body.code, 'INVALID_JSON')

  const wrongMethod = await callPlugin(ctx, 'dsh-qai-checkin', 'PUT', '/token', { json: {} })
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.body.code, 'METHOD_NOT_ALLOWED')

  const wrongMethod2 = await callPlugin(ctx, 'dsh-qai-checkin', 'DELETE', '/checkin')
  assert.equal(wrongMethod2.status, 405)

  const missing = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/nope')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.code, 'NOT_FOUND')

  // 响应头：no-store / nosniff，无 CORS 放行
  const ok = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/health')
  assert.equal(ok.headers['Cache-Control'], 'no-store')
  assert.equal(ok.headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(ok.headers['Access-Control-Allow-Origin'], undefined)
})

test('enabled:false：不注册任何路由、工具或上游请求', async (t) => {
  const mock = await startMock(t)
  const mod = await loadPackageModule('dsh-qai-all')
  const ctx = createFakeCtx()
  mod.apply(ctx, { enabled: false, baseUrl: mock.url })
  assert.equal(ctx.routes.length, 0)
  assert.equal(ctx.tools.size, 0)
  assert.equal(mock.state.requests.length, 0)
})

test('baseUrl 校验：拒绝非官方 https 与带路径地址，插件加载即失败', async () => {
  for (const pkgName of ['dsh-qai-checkin', 'dsh-qai-announcements', 'dsh-qai-keys', 'dsh-qai-all']) {
    const mod = await loadPackageModule(pkgName)
    for (const bad of ['https://evil.example.com', 'http://api.helloltq.dpdns.org:3002', 'https://api.helloltq.dpdns.org:3002/path']) {
      const ctx = createFakeCtx()
      assert.throws(() => mod.apply(ctx, { baseUrl: bad }), /baseUrl/, pkgName + ' should reject ' + bad)
      assert.equal(ctx.routes.length, 0)
    }
  }
})

test('DSH 凭据服务缺失时给出人话错误，不崩溃', async (t) => {
  const mock = await startMock(t)
  const mod = await loadPackageModule('dsh-qai-checkin')
  const ctx = createFakeCtx()
  const originalGet = ctx.get
  ctx.get = (name) => (name === 'credentials' ? undefined : originalGet(name))
  mod.apply(ctx, { baseUrl: mock.url, timeoutMs: 2000 })
  t.after(() => ctx.disposeAll())
  const token = await callPlugin(ctx, 'dsh-qai-checkin', 'GET', '/token')
  assert.equal(token.status, 200)
  assert.equal(token.body.data.configured, false)
  assert.match(token.body.data.error, /凭据服务不可用/)
  const saved = await saveToken(ctx, 'dsh-qai-checkin', TOK.checkin)
  assert.equal(saved.body.ok, false)
  assert.equal(saved.body.code, 'CREDENTIALS_UNAVAILABLE')
  assert.match(saved.body.message, /凭据服务不可用/)
})

test('共存：3 个独立版一起装不冲突；合集与独立版同装时重复工具被跳过而非崩溃', async (t) => {
  const mock = await startMock(t, { existingKeys: [{ name: 'existing-key' }] })
  const ctx = createFakeCtx()
  t.after(() => ctx.disposeAll())
  for (const name of ['dsh-qai-checkin', 'dsh-qai-announcements', 'dsh-qai-keys']) {
    const mod = await loadPackageModule(name)
    mod.apply(ctx, { baseUrl: mock.url, timeoutMs: 3000 })
  }
  assert.deepEqual(Array.from(ctx.tools.keys()).sort(), ['qai_announcements', 'qai_checkin', 'qai_keys'])
  assert.equal(ctx.routes.length, 3)
  for (const name of ['dsh-qai-checkin', 'dsh-qai-announcements', 'dsh-qai-keys']) {
    const h = await callPlugin(ctx, name, 'GET', '/health')
    assert.equal(h.body.ok, true)
    assert.equal(h.body.data.skippedTools.length, 0)
  }

  const allMod = await loadPackageModule('dsh-qai-all')
  allMod.apply(ctx, { baseUrl: mock.url, timeoutMs: 3000 })
  assert.equal(ctx.routes.length, 4)
  const allHealth = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/health')
  assert.equal(allHealth.body.ok, true)
  assert.deepEqual(allHealth.body.data.tools, ['qai_subscription', 'qai_usage'], '合集与 3 个独立版共存时只有订阅与用量工具由合集新增')
  assert.deepEqual(allHealth.body.data.skippedTools.slice().sort(), ['qai_announcements', 'qai_checkin', 'qai_keys'])
  assert.deepEqual(Array.from(ctx.tools.keys()).sort(), ['qai_announcements', 'qai_checkin', 'qai_keys', 'qai_subscription', 'qai_usage'])
  // 合集的页面/路由仍然可用
  const ann = await callPlugin(ctx, 'dsh-qai-all', 'GET', '/announcements')
  assert.equal(ann.body.ok, true)
  assert.ok(ctx.logs.some((line) => line.includes('was not registered')))
})

test('dispose：卸载后路由、工具被回收', async (t) => {
  const mock = await startMock(t)
  const { ctx } = await mount(t, 'dsh-qai-all', mock)
  assert.equal(ctx.routes.length, 1)
  assert.equal(ctx.tools.size, 5)
  ctx.disposeAll()
  assert.equal(ctx.routes.length, 0)
  assert.equal(ctx.tools.size, 0)
})

test('每个包元数据与注册命名一致', () => {
  for (const pkg of PACKAGES) {
    assert.equal(pkg.apiPrefix, '/' + pkg.name + '/api')
    assert.equal(pkg.tokenRequired, pkg.features.some((f) => f === 'checkin' || f === 'keys' || f === 'subscription' || f === 'usage'))
    assert.ok(pkg.features.length >= 1)
    assert.ok(pkg.version)
  }
})
