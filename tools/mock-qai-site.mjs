#!/usr/bin/env node
// 本地 Q AI mock 站点（仅用于自动化测试与真机隔离验证；不联网、不产生费用）。
//
// 行为对齐 Q AI 站点（new-api fork）：
//  - 公开：GET /api/status、GET /api/announcements（ETag/304，匿名；带 Authorization 会被记录）
//  - 需要 PAT scope：GET /api/user/self (profile:read)
//                    GET /api/user/checkin (checkin:read；兼容期内 wallet:read 也可)
//                    POST /api/user/checkin (checkin:write；兼容期内 wallet:write 也可)
//                    GET /api/token/ (api_key:read)、POST /api/token/ (api_key:write)、
//                    DELETE /api/token/:id (api_key:write)
//                    POST /api/token/:id/key、POST /api/token/batch/keys (api_key:reveal) —— 插件不应调用
//  - 401 返回 {success:false, code, message}；403 返回 ACCESS_TOKEN_SCOPE_DENIED 与缺失 scope；
//    业务错误按站点习惯返回 HTTP 200 + success:false。
//
// 用法（测试）：import { createMockSite } from './mock-qai-site.mjs'
// 用法（真机验证）：
//   $env:QAI_MOCK_TOKEN='nap_...'   # 合成测试令牌，不是真实令牌
//   node tools/mock-qai-site.mjs --port 3910 --scopes checkin:read,checkin:write,profile:read,api_key:read,api_key:write --one-time-key

import http from 'node:http'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const DATE_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })

function shanghaiToday(now = new Date()) {
  const parts = DATE_FMT.formatToParts(now)
  const pick = (type) => {
    const hit = parts.find((p) => p.type === type)
    return hit ? hit.value : ''
  }
  return { date: pick('year') + '-' + pick('month') + '-' + pick('day'), month: pick('year') + '-' + pick('month') }
}

function maskKey(key) {
  if (key.length <= 8) return '********'
  return key.slice(0, 4) + '**********' + key.slice(-4)
}

function createInitialState(options = {}) {
  const now = Math.floor(Date.now() / 1000)
  const tokens = new Map()
  for (const entry of options.tokens || []) tokens.set(entry.token, { scopes: new Set(entry.scopes || []), label: entry.label || 'tester', expired: !!entry.expired })
  const keys = []
  let nextKeyId = 1
  for (const entry of options.existingKeys || []) {
    const rawKey = entry.rawKey || crypto.randomBytes(24).toString('hex')
    keys.push({
      id: nextKeyId++,
      name: entry.name,
      key: rawKey,
      status: entry.status === undefined ? 1 : entry.status,
      remain_quota: entry.remain_quota === undefined ? 0 : entry.remain_quota,
      unlimited_quota: entry.unlimited_quota !== false,
      used_quota: entry.used_quota || 0,
      created_time: entry.created_time || now - 3600,
      accessed_time: entry.accessed_time || now - 600,
      expired_time: entry.expired_time === undefined ? -1 : entry.expired_time,
      group: entry.group || '',
      model_limits_enabled: false,
      model_limits: '',
      allow_ips: '',
      allow_user_quota_query: true,
      cross_group_retry: false,
    })
  }
  return {
    tokens,
    legacyScopes: options.legacyScopes !== false,
    oneTimeKeyInCreate: !!options.oneTimeKeyInCreate,
    checkinEnabled: options.checkinEnabled !== false,
    announcementsEnabled: options.announcementsEnabled !== false,
    turnstileCheck: !!options.turnstileCheck,
    quotaPerUnit: options.quotaPerUnit || 500000,
    price: options.price || 7.3,
    usdExchangeRate: options.usdExchangeRate || 7.3,
    rewardQuota: options.rewardQuota || 150000,
    user: {
      username: 'tester',
      display_name: '测试用户',
      group: 'default',
      walletQuota: options.walletQuota === undefined ? 1500000 : options.walletQuota,
      limitedQuota: options.limitedQuota === undefined ? 500000 : options.limitedQuota,
      usedQuota: 12345,
      requestCount: 7,
      email: 'tester@example.invalid',
      aff_code: 'MOCKAFF',
    },
    checkins: Array.isArray(options.checkins) ? options.checkins.slice() : [],
    usage: options.usage !== undefined
      ? { logs: Array.isArray(options.usage.logs) ? options.usage.logs.slice() : [], dataRows: Array.isArray(options.usage.dataRows) ? options.usage.dataRows.slice() : [] }
      : { logs: defaultUsageLogs(now), dataRows: defaultUsageData(now) },
    subscription: Object.assign({
      hasActive: true,
      planTitle: 'Claude 系列 · Pro',
      planId: 7,
      subscriptionsCount: 1,
      windowEnabled: true,
      weekUsed: 50000,
      weekQuota: 1712325,
      weekUsedPct: 2.9,
      resetAt: Math.floor(Date.now() / 1000) + 3 * 86400,
      window5hUsed: 120000,
      window5hQuota: 821918,
      window5hUsedPct: 14.6,
      window5hResetAt: Math.floor(Date.now() / 1000) + 7200,
      billingPreference: 'standard',
      autoRefillCard: false,
      windowOverflowToWallet: false,
      autoRefillEnabled: false,
      refillWindow5h: 2,
      refillWeek: 1,
      preferenceFailure: '',
    }, options.subscription || {}),
    keys,
    nextKeyId,
    maxTokens: options.maxTokens === undefined ? 20 : options.maxTokens,
    announcements: options.announcements || defaultAnnouncements(),
    requests: [],
    failNext: null,
    alreadyOnPost: false,
    revealCalls: 0,
  }
}

// 故意塞进日志/聚合数据里的敏感字段标记：插件必须全部丢弃，UI/DOM/工具输出/日志里都不允许出现。
export const MOCK_SENSITIVE_MARKERS = [
  'secret-channel-name', 'secret-channel-upstream', 'up-secret-123', 'req-secret-xyz',
  'secret-token-name', 'secret-group', 'tester-username', '10.9.8.7',
  'admin-info-secret', 'root-info-secret', 'audit-info-secret', 'upstream-secret-model',
  'use-channel-secret', 'billing-model-secret', 'node-name-secret', 'use-group-secret',
  'secret-log-content', 'response-returned-secret', 'system-secret-model',
]

function shanghaiDayStartSec(nowSec) {
  const today = shanghaiToday(new Date(nowSec * 1000)).date.split('-').map((x) => Number(x))
  return Math.floor(Date.UTC(today[0], today[1] - 1, today[2]) / 1000) - 8 * 3600
}

function defaultUsageLogs(nowSec) {
  const sensitiveOther = (frt, cacheTokens, model) => JSON.stringify({
    frt,
    cache_tokens: cacheTokens,
    model_ratio: 1, group_ratio: 1, completion_ratio: 1, model_price: 0, cache_ratio: 0.1,
    admin_info: { channel: 'admin-info-secret' },
    root_info: { debug: 'root-info-secret' },
    audit_info: { trace: 'audit-info-secret' },
    upstream_model_name: 'upstream-secret-model',
    is_model_mapped: true,
    response_model: { requested_model: model, returned_model: 'response-returned-secret' },
    use_channel: 'use-channel-secret',
    billing_model: 'billing-model-secret',
    billing_source: 'wallet',
  })
  const mk = (offsetSec, type, model, prompt, completion, quota, useTime, frt, cacheTokens, i) => ({
    id: 9000 + i,
    user_id: 42,
    created_at: nowSec - offsetSec,
    type,
    content: 'secret-log-content: ' + model,
    username: 'tester-username',
    token_name: 'secret-token-name',
    token_id: 9900 + i,
    model_name: model,
    quota,
    prompt_tokens: prompt,
    completion_tokens: completion,
    use_time: useTime,
    is_stream: true,
    channel: 77,
    channel_name: 'secret-channel-name',
    upstream_channel: 'secret-channel-upstream',
    group: 'secret-group',
    ip: '10.9.8.7',
    request_id: 'req-secret-xyz',
    upstream_request_id: 'up-secret-123',
    other: sensitiveOther(frt, cacheTokens, model),
  })
  return [
    mk(3 * 86400, 2, 'deepseek-v4.1-flash-1214', 7000, 300, 1800, 3, 900, 4200, 5),
    mk(9 * 86400, 2, 'deepseek-v4.1-flash-1214', 6000, 200, 1200, 2, 700, 3000, 6),
    mk(7200, 2, 'deepseek-v4.1-flash-1214', 8000, 400, 1234, 3, 800, 6000, 4),
    mk(3600, 5, 'gpt-5-mini', 0, 0, 0, 2, 0, 0, 3),
    mk(1080, 2, 'claude-sonnet-4', 36000, 800, 8000, 6, 6200, 2000, 2),
    mk(180, 2, 'deepseek-v4.1-flash-1214', 78000, 1200, 12345, 9, 12500, 12000, 1),
    mk(60, 3, 'system-secret-model', 0, 0, 0, 0, 0, 0, 7),
  ]
}

function defaultUsageData(nowSec) {
  const dayStart = shanghaiDayStartSec(nowSec)
  const mk = (createdAt, model, count, quota, tokenUsed, cacheRead, cacheCreate, i) => ({
    id: 5000 + i,
    user_id: 42,
    username: 'tester-username',
    model_name: model,
    created_at: createdAt,
    use_group: 'use-group-secret',
    token_id: 9900 + i,
    channel_id: 77,
    node_name: 'node-name-secret',
    count,
    quota,
    token_used: tokenUsed,
    cache_read_tokens: cacheRead,
    cache_creation_tokens: cacheCreate,
  })
  return [
    mk(dayStart - 9 * 86400, 'deepseek-v4.1-flash-1214', 1, 5000, 10000, 1000, 0, 5),
    mk(dayStart - 3 * 86400, 'deepseek-v4.1-flash-1214', 2, 20000, 50000, 10000, 0, 4),
    mk(dayStart, 'deepseek-v4.1-flash-1214', 1, 12345, 79200, 12000, 500, 1),
    mk(dayStart, 'claude-sonnet-4', 1, 8000, 36800, 2000, 0, 2),
    mk(dayStart, 'deepseek-v4.1-flash-1214', 1, 1234, 8400, 6000, 0, 3),
  ]
}

function defaultAnnouncements() {
  const longText = '这是一条很长的测试公告，用来验证长公告在页面里会先折叠并可以展开。' + '内容'.repeat(110)
  return [
    { id: 101, publishDate: '2026-12-19 10:00:00', type: 'new', content: 'Q AI 小助手插件第一版上线：支持签到、公告与 API 密钥管理。', extra: 'ignored' },
    { id: 100, publishDate: '2026-12-18 09:00:00', type: 'warning', content: '安全提醒：请勿把访问令牌发给他人；<img src=x onerror="window.__dqXss=1"> 与 <script>window.__dqXss=2</scr' + 'ipt> 应当按纯文本显示。', extra: 'ignored' },
    { id: 99, publishDate: '2026-12-17 08:00:00', type: 'success', content: longText, extra: 'ignored' },
    { id: 98, publishDate: '2026-12-16 08:00:00', type: 'ongoing', content: '限时额度活动进行中。', extra: 'ignored' },
    { id: 97, publishDate: '2026-12-15 08:00:00', type: 'default', content: '欢迎使用 Q AI。', extra: 'ignored' },
  ]
}

function yuan(quota, state) {
  return ((quota / state.quotaPerUnit) * state.usdExchangeRate).toFixed(2)
}

export async function createMockSite(options = {}) {
  const state = createInitialState(options)
  let server
  const sockets = new Set()

  function json(res, status, body, extraHeaders) {
    if (res.headersSent || res.writableEnded) return
    const text = JSON.stringify(body)
    res.writeHead(status, Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }, extraHeaders || {}))
    res.end(text)
  }

  function readBody(req) {
    return new Promise((resolve) => {
      const chunks = []
      let size = 0
      req.on('data', (c) => {
        size += c.length
        if (size <= 128 * 1024) chunks.push(c)
      })
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        try {
          resolve(text ? JSON.parse(text) : {})
        } catch {
          resolve(null)
        }
      })
      req.on('error', () => resolve(null))
    })
  }

  function authenticate(req) {
    const header = req.headers.authorization
    if (!header || !/^Bearer\s+/i.test(header)) return { ok: false, status: 401, code: 'AUTH_UNAUTHORIZED', message: 'Unauthorized, invalid access token' }
    const token = header.replace(/^Bearer\s+/i, '').trim()
    const entry = state.tokens.get(token)
    if (!entry) return { ok: false, status: 401, code: 'AUTH_UNAUTHORIZED', message: 'Unauthorized, invalid access token', authPresent: true }
    if (entry.expired) return { ok: false, status: 401, code: 'ACCESS_TOKEN_EXPIRED', message: 'Unauthorized, the access token has expired', authPresent: true, label: entry.label }
    return { ok: true, entry, label: entry.label, authPresent: true }
  }

  function requireScope(auth, scope, legacyScope) {
    if (!auth.ok) return auth
    const scopes = auth.entry.scopes
    const allowed = scopes.has(scope)
      || (legacyScope && state.legacyScopes && scopes.has(legacyScope))
    if (!allowed) {
      return { ok: false, status: 403, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: ' + scope, authPresent: true, label: auth.label, missingScope: scope }
    }
    return auth
  }

  function authError(res, result) {
    json(res, result.status, { success: false, code: result.code, message: result.message, data: null })
  }

  function checkinStats(month) {
    const today = shanghaiToday()
    const records = state.checkins
      .filter((r) => r.date.startsWith(month))
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((r) => ({ checkin_date: r.date, quota_awarded: r.quota }))
    const totalCheckins = state.checkins.length
    const totalQuota = state.checkins.reduce((sum, r) => sum + r.quota, 0)
    return {
      total_quota: totalQuota,
      total_checkins: totalCheckins,
      checkin_count: records.length,
      checked_in_today: state.checkins.some((r) => r.date === today.date),
      records,
    }
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const path = url.pathname
    const method = (req.method || 'GET').toUpperCase()
    const auth = authenticate(req)
    const record = {
      method,
      path: path + url.search,
      at: Date.now(),
      authPresent: auth.authPresent === true,
      tokenLabel: auth.label || '',
      status: 0,
    }
    const originalEnd = res.end.bind(res)
    res.end = function (...args) {
      if (!record.status) record.status = res.statusCode
      state.requests.push(record)
      return originalEnd(...args)
    }

    // ---- 测试用只读状态（不暴露令牌/完整密钥） ----
    if (method === 'GET' && path === '/__mock/state') {
      const today = shanghaiToday()
      json(res, 200, {
        checkedInToday: state.checkins.some((r) => r.date === today.date),
        checkinCount: state.checkins.length,
        checkinRecords: state.checkins.map((r) => ({ date: r.date, quota: r.quota })),
        keyCount: state.keys.length,
        keyNames: state.keys.map((k) => k.name),
        usage: { logCount: state.usage.logs.length, dataRowCount: state.usage.dataRows.length },
        subscription: {
          planTitle: state.subscription.planTitle,
          hasActive: state.subscription.hasActive,
          windowEnabled: state.subscription.windowEnabled,
          billingPreference: state.subscription.billingPreference,
          autoRefillCard: state.subscription.autoRefillCard,
          windowOverflowToWallet: state.subscription.windowOverflowToWallet,
          autoRefillEnabled: state.subscription.autoRefillEnabled,
          refillWindow5h: state.subscription.refillWindow5h,
          refillWeek: state.subscription.refillWeek,
          preferenceFailure: state.subscription.preferenceFailure,
        },
        revealCalls: state.revealCalls,
        oneTimeKeyInCreate: state.oneTimeKeyInCreate,
        legacyScopes: state.legacyScopes,
        requests: state.requests.map((r) => ({ method: r.method, path: r.path, status: r.status, authPresent: r.authPresent, tokenLabel: r.tokenLabel })),
      })
      return
    }

    // ---- 故障注入（测试用） ----
    if (state.failNext && state.failNext.method === method && state.failNext.path === path) {
      const fail = state.failNext
      state.failNext = null
      if (fail.mode === '500') {
        json(res, 500, { success: false, message: 'mock internal error', data: null })
        return
      }
      if (fail.mode === '429') {
        json(res, 429, { success: false, message: 'rate limited', data: null })
        return
      }
      if (fail.mode === 'drop') {
        record.status = 0
        state.requests.push(record)
        res.destroy()
        return
      }
      if (fail.mode === 'drop-before-commit' && path === '/api/user/checkin' && method === 'POST') {
        record.status = 0
        state.requests.push(record)
        res.destroy()
        return
      }
      if (fail.mode === 'drop-after-commit' && path === '/api/user/checkin' && method === 'POST') {
        if (!auth.ok) { authError(res, auth); return }
        const scoped = requireScope(auth, 'checkin:write', 'wallet:write')
        if (!scoped.ok) { authError(res, scoped); return }
        const today = shanghaiToday()
        if (!state.checkins.some((r) => r.date === today.date)) state.checkins.push({ date: today.date, quota: state.rewardQuota })
        record.status = 0
        state.requests.push(record)
        res.destroy()
        return
      }
    }

    // ---- 公开：站点状态（不带令牌） ----
    if (method === 'GET' && path === '/api/status') {
      json(res, 200, {
        success: true,
        message: '',
        data: {
          system_name: 'Q AI (mock)',
          server_address: options.publicUrl || ('http://127.0.0.1:' + (server.address() ? server.address().port : 0)),
          version: 'v0.0.0',
          checkin_enabled: state.checkinEnabled,
          announcements_enabled: state.announcementsEnabled,
          turnstile_check: state.turnstileCheck,
          quota_per_unit: state.quotaPerUnit,
          price: state.price,
          usd_exchange_rate: state.usdExchangeRate,
          quota_display_type: 'CNY',
          register_enabled: false,
          demo_site_enabled: false,
        },
      })
      return
    }

    // ---- 公开：公告（ETag/304；插件必须匿名请求） ----
    if (method === 'GET' && path === '/api/announcements') {
      if (!state.announcementsEnabled) {
        json(res, 200, { success: false, message: 'Announcements are not enabled', data: null })
        return
      }
      const etag = '"' + crypto.createHash('sha1').update(JSON.stringify(state.announcements)).digest('hex').slice(0, 16) + '"'
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-store' })
        res.end()
        return
      }
      json(res, 200, { success: true, message: '', data: { announcements: state.announcements } }, { ETag: etag })
      return
    }

    // ---- 账户信息 ----
    if (method === 'GET' && path === '/api/user/self') {
      const scoped = requireScope(auth, 'profile:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const today = shanghaiToday()
      const todayAward = state.checkins.filter((r) => r.date === today.date).reduce((sum, r) => sum + r.quota, 0)
      const limited = state.user.limitedQuota + (state.checkins.reduce((sum, r) => sum + r.quota, 0))
      const wallet = state.user.walletQuota
      const total = wallet + limited
      json(res, 200, {
        success: true,
        message: '',
        data: {
          id: 42,
          username: state.user.username,
          display_name: state.user.display_name,
          group: state.user.group,
          quota: total,
          wallet_quota: wallet,
          limited_quota: limited,
          quota_yuan: yuan(total, state),
          wallet_yuan: yuan(wallet, state),
          limited_yuan: yuan(limited, state),
          used_quota: state.user.usedQuota,
          request_count: state.user.requestCount,
          email: state.user.email,
          aff_code: state.user.aff_code,
          role: 1,
          today_award_marker: todayAward,
        },
      })
      return
    }

    // ---- 签到状态 ----
    if (method === 'GET' && path === '/api/user/checkin') {
      const scoped = requireScope(auth, 'checkin:read', 'wallet:read')
      if (!scoped.ok) { authError(res, scoped); return }
      if (!state.checkinEnabled) {
        json(res, 200, { success: false, message: 'Check-in feature is not enabled', data: null })
        return
      }
      const month = url.searchParams.get('month') || shanghaiToday().month
      json(res, 200, {
        success: true,
        message: '',
        data: {
          enabled: state.checkinEnabled,
          min_quota: state.rewardQuota,
          max_quota: state.rewardQuota,
          peak_quota: state.rewardQuota,
          limited_quota: true,
          stats: checkinStats(month),
        },
      })
      return
    }

    // ---- 执行签到 ----
    if (method === 'POST' && path === '/api/user/checkin') {
      const scoped = requireScope(auth, 'checkin:write', 'wallet:write')
      if (!scoped.ok) { authError(res, scoped); return }
      if (!state.checkinEnabled) {
        json(res, 200, { success: false, message: 'Check-in feature is not enabled', data: null })
        return
      }
      if (state.turnstileCheck && !url.searchParams.get('turnstile')) {
        json(res, 200, { success: false, message: 'Turnstile token is empty', data: null })
        return
      }
      const today = shanghaiToday()
      if (state.checkins.some((r) => r.date === today.date)) {
        json(res, 200, { success: false, message: 'Already checked in today', data: null })
        return
      }
      if (state.alreadyOnPost) {
        // 模拟并发：预检时未签到，POST 到达时已被另一个请求签上。
        state.checkins.push({ date: today.date, quota: state.rewardQuota })
        json(res, 200, { success: false, message: 'Already checked in today', data: null })
        return
      }
      if (options.businessFailureOnCheckin) {
        json(res, 200, { success: false, message: '签到失败，请稍后重试', data: null })
        return
      }
      state.checkins.push({ date: today.date, quota: state.rewardQuota })
      json(res, 200, {
        success: true,
        message: 'Check-in successful',
        data: { quota_awarded: state.rewardQuota, checkin_date: today.date, limited_quota: true },
      })
      return
    }

    // ---- API 密钥列表 ----
    if (method === 'GET' && path === '/api/token/') {
      const scoped = requireScope(auth, 'api_key:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const page = Number(url.searchParams.get('p')) || 0
      const size = Number(url.searchParams.get('size')) || 10
      const start = page * size
      const items = state.keys.slice(start, start + size).map((k) => Object.assign({}, k, { key: maskKey(k.key) }))
      json(res, 200, { success: true, message: '', data: { page, page_size: size, total: state.keys.length, items } })
      return
    }

    // ---- 新建 API 密钥 ----
    if (method === 'POST' && path === '/api/token/') {
      const scoped = requireScope(auth, 'api_key:write')
      if (!scoped.ok) { authError(res, scoped); return }
      const body = await readBody(req)
      if (!body || typeof body !== 'object') {
        json(res, 200, { success: false, message: 'Invalid parameters', data: null })
        return
      }
      if (typeof body.name !== 'string' || body.name.length === 0) {
        json(res, 200, { success: false, message: 'Token name is required', data: null })
        return
      }
      if (body.name.length > 50) {
        json(res, 200, { success: false, message: 'Token name is too long', data: null })
        return
      }
      if (state.keys.length >= state.maxTokens) {
        json(res, 200, { success: false, message: 'Maximum number of tokens reached (' + state.maxTokens + ')', data: null })
        return
      }
      if (!body.unlimited_quota && (Number(body.remain_quota) < 0 || !Number.isFinite(Number(body.remain_quota)))) {
        json(res, 200, { success: false, message: 'Quota value cannot be negative', data: null })
        return
      }
      const now = Math.floor(Date.now() / 1000)
      const rawKey = crypto.randomBytes(24).toString('hex')
      const created = {
        id: state.nextKeyId++,
        name: body.name,
        key: rawKey,
        status: 1,
        remain_quota: body.unlimited_quota ? 0 : Math.round(Number(body.remain_quota) || 0),
        unlimited_quota: !!body.unlimited_quota,
        used_quota: 0,
        created_time: now,
        accessed_time: now,
        expired_time: body.expired_time === undefined ? -1 : Math.round(Number(body.expired_time) || -1),
        group: typeof body.group === 'string' ? body.group : '',
        model_limits_enabled: !!body.model_limits_enabled,
        model_limits: typeof body.model_limits === 'string' ? body.model_limits : '',
        allow_ips: typeof body.allow_ips === 'string' ? body.allow_ips : '',
        allow_user_quota_query: body.allow_user_quota_query !== false,
        cross_group_retry: !!body.cross_group_retry,
        _lastCreateBody: body,
      }
      state.keys.push(created)
      if (state.oneTimeKeyInCreate) {
        json(res, 200, { success: true, message: '', data: { id: created.id, key: 'sk-' + rawKey, name: created.name, masked_key: 'sk-' + maskKey(rawKey) } })
      } else {
        json(res, 200, { success: true, message: '' })
      }
      return
    }

    // ---- 订阅：当前状态（subscription:read；兼容 wallet:read） ----
    if (method === 'GET' && path === '/api/subscription/self') {
      const scoped = requireScope(auth, 'subscription:read', 'wallet:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const sub = state.subscription
      const resp = {
        billing_preference: sub.billingPreference,
        window_overflow_to_wallet: !!sub.windowOverflowToWallet,
        auto_refill_card: !!sub.autoRefillCard,
        subscriptions: sub.hasActive ? [{ subscription: { id: 1, user_id: 42, plan_id: sub.planId, status: 'active', end_time: Math.floor(Date.now() / 1000) + 20 * 86400 } }] : [],
        all_subscriptions: sub.hasActive ? [{ subscription: { id: 1, user_id: 42, plan_id: sub.planId, status: 'active' } }] : [],
        window_enabled: !!sub.windowEnabled,
      }
      if (sub.windowEnabled) {
        resp.week_used = sub.weekUsed
        resp.week_quota = sub.weekQuota
        resp.reset_at = sub.resetAt
        resp.window_5h_used = sub.window5hUsed
        resp.window_5h_quota = sub.window5hQuota
        resp.week_used_pct = sub.weekUsedPct
        resp.window_5h_used_pct = sub.window5hUsedPct
        resp.window_5h_reset_at = sub.window5hResetAt
        resp.plan_title = sub.planTitle
      }
      json(res, 200, { success: true, message: '', data: resp })
      return
    }

    // ---- 订阅：重置卡（subscription:read；兼容 wallet:read） ----
    if (method === 'GET' && path === '/api/subscription/refill/mine') {
      const scoped = requireScope(auth, 'subscription:read', 'wallet:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const sub = state.subscription
      const items = []
      for (let i = 0; i < sub.refillWindow5h; i++) items.push({ id: 100 + i, card_type: 'window5h', count: 1 })
      for (let i = 0; i < sub.refillWeek; i++) items.push({ id: 200 + i, card_type: 'week', count: 1 })
      json(res, 200, {
        success: true,
        message: '',
        data: {
          items,
          summary: { window5h: sub.refillWindow5h, week: sub.refillWeek },
          auto_refill_enabled: !!sub.autoRefillEnabled,
        },
      })
      return
    }

    // ---- 订阅：两个开关写回（subscription:write；兼容 wallet:write） ----
    if (method === 'PUT' && path === '/api/subscription/self/preference') {
      const scoped = requireScope(auth, 'subscription:write', 'wallet:write')
      if (!scoped.ok) { authError(res, scoped); return }
      const body = await readBody(req)
      if (!body || typeof body !== 'object') {
        json(res, 200, { success: false, message: 'Invalid parameters', data: null })
        return
      }
      const sub = state.subscription
      if (sub.preferenceFailure === '500') {
        json(res, 500, { success: false, message: 'mock preference error', data: null })
        return
      }
      if (sub.preferenceFailure === 'business') {
        json(res, 200, { success: false, message: '无法保存订阅偏好', data: null })
        return
      }
      // 与服务端一致：billing_preference 归一化；两个开关只在传入时修改。
      sub.billingPreference = typeof body.billing_preference === 'string' ? body.billing_preference : 'standard'
      if (Object.prototype.hasOwnProperty.call(body, 'auto_refill_card')) sub.autoRefillCard = !!body.auto_refill_card
      if (Object.prototype.hasOwnProperty.call(body, 'window_overflow_to_wallet')) sub.windowOverflowToWallet = !!body.window_overflow_to_wallet
      if (Object.prototype.hasOwnProperty.call(body, 'overflow_to_wallet')) sub.windowOverflowToWallet = !!body.overflow_to_wallet
      if (Object.prototype.hasOwnProperty.call(body, 'allow_wallet_overflow')) sub.windowOverflowToWallet = !!body.allow_wallet_overflow
      sub.autoRefillEnabled = !!sub.autoRefillCard
      if (sub.preferenceFailure === 'ignore-overflow') {
        // 模拟“写完后字段没有生效”的异常服务端，用于验证插件回滚逻辑。
        sub.windowOverflowToWallet = !sub.windowOverflowToWallet
      }
      json(res, 200, {
        success: true,
        message: '',
        data: {
          billing_preference: sub.billingPreference,
          window_overflow_to_wallet: !!sub.windowOverflowToWallet,
          auto_refill_card: !!sub.autoRefillCard,
        },
      })
      return
    }

    // ---- 用量：最近日志（usage:read；故意带敏感字段，供插件白名单测试） ----
    if (method === 'GET' && path === '/api/log/self') {
      const scoped = requireScope(auth, 'usage:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const page = Math.max(1, Number(url.searchParams.get('p')) || 1)
      const sizeRaw = Number(url.searchParams.get('page_size'))
      const size = Math.min(100, Math.max(1, Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : 10))
      const typeParam = url.searchParams.get('type')
      const typeFilter = typeParam !== null && typeParam !== '' ? Number(typeParam) : null
      let items = state.usage.logs.slice()
      if (typeFilter !== null && Number.isFinite(typeFilter)) items = items.filter((l) => Number(l.type) === typeFilter)
      items.sort((a, b) => (Number(b.created_at) - Number(a.created_at)) || (Number(b.id) - Number(a.id)))
      const total = items.length
      const start = (page - 1) * size
      const pageItems = items.slice(start, start + size)
      json(res, 200, { success: true, message: '', data: { page, page_size: size, total, items: pageItems } })
      return
    }

    // ---- 用量：日/模型聚合（usage:read；故意带敏感字段，供插件白名单测试） ----
    if (method === 'GET' && path === '/api/data/self') {
      const scoped = requireScope(auth, 'usage:read')
      if (!scoped.ok) { authError(res, scoped); return }
      const startTs = Number(url.searchParams.get('start_timestamp')) || 0
      const endTs = Number(url.searchParams.get('end_timestamp')) || 0
      const nowSec = Math.floor(Date.now() / 1000)
      const end = endTs > 0 ? endTs : nowSec
      const rows = state.usage.dataRows
        .filter((r) => Number(r.created_at) >= startTs && Number(r.created_at) <= end)
        .slice()
        .sort((a, b) => Number(a.created_at) - Number(b.created_at))
      json(res, 200, { success: true, message: '', data: rows })
      return
    }

    // ---- 查看完整密钥（需要 api_key:reveal；本插件不应调用） ----
    if (method === 'POST' && (path === '/api/token/batch/keys' || /^\/api\/token\/\d+\/key$/.test(path))) {
      state.revealCalls += 1
      const scoped = requireScope(auth, 'api_key:reveal')
      if (!scoped.ok) { authError(res, scoped); return }
      const idMatch = /^\/api\/token\/(\d+)\/key$/.exec(path)
      if (idMatch) {
        const found = state.keys.find((k) => k.id === Number(idMatch[1]))
        if (!found) { json(res, 200, { success: false, message: 'record not found', data: null }); return }
        json(res, 200, { success: true, message: '', data: { key: found.key } })
        return
      }
      json(res, 200, { success: true, message: '', data: { keys: {} } })
      return
    }

    // ---- 删除 API 密钥 ----
    if (method === 'DELETE' && /^\/api\/token\/\d+$/.test(path)) {
      const scoped = requireScope(auth, 'api_key:write')
      if (!scoped.ok) { authError(res, scoped); return }
      const id = Number(path.split('/').pop())
      const index = state.keys.findIndex((k) => k.id === id)
      if (index < 0) {
        json(res, 200, { success: false, message: 'record not found', data: null })
        return
      }
      state.keys.splice(index, 1)
      json(res, 200, { success: true, message: '' })
      return
    }

    json(res, 404, { success: false, message: 'not found', data: null })
  }

  server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      try {
        json(res, 500, { success: false, message: 'mock error: ' + (err && err.message ? err.message : 'unknown'), data: null })
      } catch { /* ignore */ }
    })
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port === undefined ? 0 : options.port, options.host || '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const url = 'http://127.0.0.1:' + address.port

  return {
    url,
    port: address.port,
    state,
    options,
    requests: state.requests,
    async close() {
      for (const socket of sockets) {
        try { socket.destroy() } catch { /* ignore */ }
      }
      await new Promise((resolve) => server.close(() => resolve()))
    },
  }
}

// ------------------------------------------------------------------ CLI

async function main() {
  const argv = process.argv.slice(2)
  const flag = (name, fallback) => {
    const i = argv.indexOf('--' + name)
    return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback
  }
  const port = Number(flag('port', process.env.QAI_MOCK_PORT || 3910))
  const token = process.env.QAI_MOCK_TOKEN || flag('token', '')
  if (!token) {
    console.error('缺少测试令牌：请设置环境变量 QAI_MOCK_TOKEN（合成测试令牌，不是真实令牌），或传 --token。')
    process.exit(2)
  }
  const scopes = String(flag('scopes', 'checkin:read,checkin:write,profile:read,api_key:read,api_key:write,subscription:read,subscription:write,usage:read')).split(',').map((s) => s.trim()).filter(Boolean)
  const site = await createMockSite({
    port,
    tokens: [{ token, scopes, label: 'mock-tester' }],
    oneTimeKeyInCreate: argv.includes('--one-time-key'),
    turnstileCheck: argv.includes('--turnstile'),
    checkinEnabled: !argv.includes('--checkin-disabled'),
    legacyScopes: !argv.includes('--no-legacy'),
    existingKeys: [{ name: 'existing-key', unlimited_quota: true, created_time: Math.floor(Date.now() / 1000) - 86400 }],
    subscription: argv.includes('--no-subscription') ? {
      hasActive: false,
      planTitle: '',
      windowEnabled: false,
      subscriptionsCount: 0,
      refillWindow5h: 0,
      refillWeek: 0,
      autoRefillCard: false,
      windowOverflowToWallet: false,
    } : {},
    usage: argv.includes('--empty-usage') ? { logs: [], dataRows: [] } : undefined,
  })
  console.log('[mock-qai-site] listening on ' + site.url + ' (token configured, scopes=' + scopes.join(',') + ', oneTimeKeyInCreate=' + site.state.oneTimeKeyInCreate + ')')
  const shutdown = async () => {
    try { await site.close() } catch { /* ignore */ }
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err))
    process.exit(1)
  })
}
