// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 签到版功能：查询今日签到状态 / 今日奖励 / 当前额度；仅在用户主动触发时签到。
//
// 铁律：
//  - 没有任何自动/定时签到：本文件（以及整个包）不注册定时器、不轮询、不在启动时签到。
//  - 只由两类显式动作触发：设置页按钮 POST /checkin，或对话里用户明确要求后模型调用 qai_checkin(action=checkin)。
//  - 签到前先 GET 今日状态；今日已签到直接返回，不发 POST。
//  - POST 不重试；网络超时/未知结果只做 GET 对账（确认是否已签到）。
//  - 令牌只通过 tokenStore 解析，不进入返回值/日志/工具输出。
//  - 额度展示依赖 profile:read；令牌只有 checkin:read 时仍可签到，只是额度显示为不可用并给出提示。

import { QaiError, normalizeErr, isAlreadyCheckedInMessage } from './errors.js'
import { SECURITY_URL, SITE_URL } from './constants.js'

const TOOL_NAME = 'qai_checkin'
const DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** 返回 Asia/Shanghai 时区的今天 { date:'YYYY-MM-DD', month:'YYYY-MM' }。 */
export function shanghaiToday(now = new Date()) {
  const parts = DATE_FMT.formatToParts(now)
  const pick = (type) => {
    const hit = parts.find((p) => p.type === type)
    return hit ? hit.value : ''
  }
  const year = pick('year')
  const month = pick('month')
  const day = pick('day')
  return { date: year + '-' + month + '-' + day, month: year + '-' + month }
}

/** quota 单位换算成元（与站点 WalletQuotaToYuan 一致：quota / quota_per_unit * usd_exchange_rate）。 */
export function computeYuan(quota, siteStatus) {
  const q = Number(quota)
  if (!Number.isFinite(q)) return null
  const perUnit = Number(siteStatus && siteStatus.quotaPerUnit)
  const rate = Number(siteStatus && (siteStatus.usdExchangeRate || siteStatus.price))
  if (!(perUnit > 0) || !(rate > 0)) return null
  return Math.round((q / perUnit) * rate * 100) / 100
}

export function formatYuan(amount) {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return ''
  return Number(amount).toFixed(2)
}

export function normalizeCheckin(raw, siteStatus, now = new Date()) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const stats = source.stats && typeof source.stats === 'object' ? source.stats : {}
  const today = shanghaiToday(now)
  const records = Array.isArray(stats.records)
    ? stats.records
      .filter((r) => r && typeof r === 'object')
      .map((r) => ({
        date: typeof r.checkin_date === 'string' ? r.checkin_date.slice(0, 10) : '',
        quotaAwarded: Math.max(0, Math.round(Number(r.quota_awarded) || 0)),
      }))
      .filter((r) => r.date)
    : []
  const todayRecord = records.find((r) => r.date === today.date) || null
  const checkedInToday = stats.checked_in_today === true || !!todayRecord
  const totalQuotaAwarded = Math.max(0, Math.round(Number(stats.total_quota) || 0))
  return {
    todayDate: today.date,
    month: today.month,
    checkinEnabled: source.enabled !== false && (!siteStatus || siteStatus.checkinEnabled !== false),
    turnstileRequired: !!(siteStatus && siteStatus.turnstileCheck),
    checkedInToday,
    todayRewardQuota: todayRecord ? todayRecord.quotaAwarded : null,
    todayRewardYuan: todayRecord ? formatYuan(computeYuan(todayRecord.quotaAwarded, siteStatus)) : '',
    limitedQuota: source.limited_quota === true,
    totalCheckins: Math.max(0, Math.round(Number(stats.total_checkins) || 0)),
    totalQuotaAwarded,
    totalQuotaAwardedYuan: formatYuan(computeYuan(totalQuotaAwarded, siteStatus)),
    checkinCountThisMonth: records.length,
    records: records.slice(0, 10).map((r) => ({
      date: r.date,
      quotaAwarded: r.quotaAwarded,
      yuan: formatYuan(computeYuan(r.quotaAwarded, siteStatus)),
    })),
  }
}

const TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    action: { type: 'string', enum: ['status', 'checkin'] },
    message: { type: 'string' },
    errorCode: { type: 'string' },
    hint: { type: 'string' },
    checkedInToday: { type: 'boolean' },
    alreadyCheckedIn: { type: 'boolean' },
    rewardYuan: { type: 'string' },
    rewardQuota: { type: 'integer' },
    checkinDate: { type: 'string' },
    totalCheckins: { type: 'integer' },
    totalQuotaAwardedYuan: { type: 'string' },
    checkinEnabled: { type: 'boolean' },
    turnstileRequired: { type: 'boolean' },
    quotaAvailable: { type: 'boolean' },
    totalAvailableYuan: { type: 'string' },
    walletYuan: { type: 'string' },
    limitedYuan: { type: 'string' },
  },
  required: [
    'ok', 'action', 'message', 'errorCode', 'hint', 'checkedInToday', 'alreadyCheckedIn',
    'rewardYuan', 'rewardQuota', 'checkinDate', 'totalCheckins', 'totalQuotaAwardedYuan',
    'checkinEnabled', 'turnstileRequired', 'quotaAvailable', 'totalAvailableYuan', 'walletYuan', 'limitedYuan',
  ],
  additionalProperties: false,
}

function emptyToolValue(action) {
  return {
    ok: false,
    action,
    message: '',
    errorCode: '',
    hint: '',
    checkedInToday: false,
    alreadyCheckedIn: false,
    rewardYuan: '',
    rewardQuota: 0,
    checkinDate: '',
    totalCheckins: 0,
    totalQuotaAwardedYuan: '',
    checkinEnabled: true,
    turnstileRequired: false,
    quotaAvailable: false,
    totalAvailableYuan: '',
    walletYuan: '',
    limitedYuan: '',
  }
}

function fillFromStatus(value, status) {
  value.checkedInToday = !!status.checkedInToday
  value.rewardYuan = status.todayRewardYuan || ''
  value.rewardQuota = Number.isFinite(Number(status.todayRewardQuota)) ? Number(status.todayRewardQuota) : 0
  value.totalCheckins = Number(status.totalCheckins) || 0
  value.totalQuotaAwardedYuan = status.totalQuotaAwardedYuan || ''
  value.checkinEnabled = status.checkinEnabled !== false
  value.turnstileRequired = !!status.turnstileRequired
  if (status.quota && typeof status.quota === 'object') {
    value.quotaAvailable = status.quota.available === true
    value.totalAvailableYuan = status.quota.available ? (status.quota.totalYuan || '') : ''
    value.walletYuan = status.quota.available ? (status.quota.walletYuan || '') : ''
    value.limitedYuan = status.quota.available ? (status.quota.limitedYuan || '') : ''
  }
  return value
}

function renderTool(_args, value) {
  const lines = []
  const actionLabel = value.action === 'checkin' ? '执行签到' : '查询签到状态'
  if (!value.ok) {
    lines.push('[Q AI 签到] ' + actionLabel + '未完成：' + (value.message || '未知错误') + (value.errorCode ? '（' + value.errorCode + '）' : ''))
    if (value.hint) lines.push('提示链接：' + value.hint)
    return [{ type: 'text', text: lines.join('\n') }]
  }
  lines.push('[Q AI 签到] ' + (value.message || actionLabel))
  lines.push(
    '今日：' + (value.checkedInToday ? '已签到' : '未签到')
    + (value.rewardYuan ? '；今日奖励约 ¥' + value.rewardYuan + (value.rewardQuota ? '（' + value.rewardQuota + ' 额度）' : '') : '')
    + (value.checkinDate ? '；签到日期：' + value.checkinDate : ''),
  )
  lines.push('累计签到：' + value.totalCheckins + ' 次；累计获得约 ¥' + (value.totalQuotaAwardedYuan || '0.00'))
  if (value.quotaAvailable) {
    lines.push('当前额度：总可用 ¥' + value.totalAvailableYuan + '（钱包本金 ¥' + value.walletYuan + ' + 限时额度 ¥' + value.limitedYuan + '）')
  } else {
    lines.push('当前额度：暂时无法读取（访问令牌可能缺少 profile:read 权限）')
  }
  if (value.turnstileRequired) lines.push('站点当前要求人机验证，请到 Q AI 网页端完成签到。')
  return [{ type: 'text', text: lines.join('\n') }]
}

export function createCheckinFeature({ client, tokenStore, siteStatus, logger }) {
  let inFlight = null

  async function requireToken() {
    const token = await tokenStore.resolve()
    if (!token) {
      throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在本页填写在 Q AI 网站「安全 → 访问令牌」创建的 nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
    }
    return token
  }

  async function fetchCheckinRaw(token, { month } = {}) {
    const m = month || shanghaiToday().month
    const r = await client.call('/api/user/checkin?month=' + encodeURIComponent(m), { token, stage: 'checkin-status' })
    return r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
  }

  async function fetchQuota(token) {
    try {
      const r = await client.call('/api/user/self', { token, stage: 'self' })
      const u = r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
      const yuan = (value) => {
        if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 20)
        const n = Number(value)
        return Number.isFinite(n) ? n.toFixed(2) : ''
      }
      return {
        available: true,
        totalYuan: yuan(u.quota_yuan),
        walletYuan: yuan(u.wallet_yuan),
        limitedYuan: yuan(u.limited_yuan),
        usedQuota: Math.max(0, Math.round(Number(u.used_quota) || 0)),
        requestCount: Math.max(0, Math.round(Number(u.request_count) || 0)),
        displayName: String(u.display_name || u.username || '').slice(0, 80),
        group: String(u.group || '').slice(0, 60),
        message: '',
      }
    } catch (err) {
      const mapped = normalizeErr(err, '读取当前额度失败。')
      return {
        available: false,
        totalYuan: '',
        walletYuan: '',
        limitedYuan: '',
        usedQuota: 0,
        requestCount: 0,
        displayName: '',
        group: '',
        message: '暂时无法显示当前额度：' + mapped.message,
      }
    }
  }

  async function readSiteStatus() {
    try {
      return await siteStatus.get()
    } catch {
      return null
    }
  }

  /** 查询今日签到状态、今日奖励与当前额度（只读，不签）。 */
  async function getStatus() {
    const token = await requireToken()
    const site = await readSiteStatus()
    let normalized
    try {
      const raw = await fetchCheckinRaw(token)
      normalized = normalizeCheckin(raw, site)
    } catch (err) {
      const mapped = normalizeErr(err, '读取签到状态失败。')
      if (mapped.code !== 'CHECKIN_DISABLED') throw mapped
      normalized = normalizeCheckin({ enabled: false, stats: {} }, Object.assign({}, site, { checkinEnabled: false }))
      normalized.checkinEnabled = false
    }
    const quota = await fetchQuota(token)
    return { ...normalized, quota, siteStatusAvailable: !!site }
  }

  /** 执行签到：手动触发；先查后签；POST 不重试；幂等/对账。 */
  async function doCheckin() {
    if (inFlight) return inFlight
    const p = (async () => {
      const token = await requireToken()
      const site = await readSiteStatus()
      if (site && site.checkinEnabled === false) {
        throw new QaiError('CHECKIN_DISABLED', '站点暂时没有开启签到功能，现在无法签到。', { httpStatus: 400 })
      }
      if (site && site.turnstileCheck === true) {
        throw new QaiError('TURNSTILE_REQUIRED', '站点当前开启了人机验证，插件不能代为完成。请打开 Q AI 网站首页手动签到。', { httpStatus: 400, hint: SITE_URL })
      }

      const beforeRaw = await fetchCheckinRaw(token)
      if (beforeRaw && beforeRaw.enabled === false) {
        throw new QaiError('CHECKIN_DISABLED', '站点暂时没有开启签到功能，现在无法签到。', { httpStatus: 400 })
      }
      const before = normalizeCheckin(beforeRaw, site)
      if (before.checkedInToday) {
        const quota = await fetchQuota(token)
        return { ...before, already: true, reconciled: false, justCheckedIn: false, checkinDate: before.todayDate, rewardQuota: before.todayRewardQuota, rewardYuan: before.todayRewardYuan, message: '今日已签到，无需重复签到。', quota }
      }

      let postData = null
      try {
        const r = await client.call('/api/user/checkin', { method: 'POST', body: {}, token, stage: 'checkin' })
        postData = r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
      } catch (err) {
        const mapped = normalizeErr(err, '签到失败，请稍后重试。')
        if (mapped.code === 'ALREADY_CHECKED_IN' || isAlreadyCheckedInMessage(mapped.upstreamMessage || mapped.message)) {
          const afterRaw = await fetchCheckinRaw(token).catch(() => null)
          const after = normalizeCheckin(afterRaw || beforeRaw, site)
          const quota = await fetchQuota(token)
          return { ...after, checkedInToday: true, already: true, reconciled: false, justCheckedIn: false, checkinDate: after.todayDate, rewardQuota: after.todayRewardQuota, rewardYuan: after.todayRewardYuan, message: '今日已签到，无需重复签到。', quota }
        }
        // 不重试 POST：只做一次 GET 对账，确认到底有没有签上。
        const afterRaw = await fetchCheckinRaw(token).catch(() => null)
        if (afterRaw) {
          const after = normalizeCheckin(afterRaw, site)
          if (after.checkedInToday) {
            const quota = await fetchQuota(token)
            return { ...after, already: true, reconciled: true, justCheckedIn: true, checkinDate: after.todayDate, rewardQuota: after.todayRewardQuota, rewardYuan: after.todayRewardYuan, message: '签到成功（网络有波动，已通过签到记录确认）。', quota }
          }
        }
        if (mapped.code === 'TOKEN_EXPIRED' || mapped.code === 'TOKEN_INVALID' || mapped.code === 'SCOPE_DENIED') throw mapped
        if (mapped.code === 'CHECKIN_DISABLED' || mapped.code === 'TURNSTILE_REQUIRED') throw mapped
        throw new QaiError('CHECKIN_UNCERTAIN', '签到请求没有得到明确结果，暂时无法确认是否成功。请稍后刷新今日状态查看，不要连续重复点击。', { httpStatus: 504 })
      }

      const rewardQuota = Math.max(0, Math.round(Number(postData.quota_awarded) || 0))
      const rewardYuan = formatYuan(computeYuan(rewardQuota, site))
      const afterRaw = await fetchCheckinRaw(token).catch(() => null)
      const after = afterRaw ? normalizeCheckin(afterRaw, site) : null
      const quota = await fetchQuota(token)
      const base = after || before
      const limited = postData.limited_quota === true || base.limitedQuota === true
      const checkinDate = typeof postData.checkin_date === 'string' && postData.checkin_date ? postData.checkin_date.slice(0, 10) : base.todayDate
      return {
        ...base,
        checkedInToday: true,
        rewardQuota,
        rewardYuan,
        todayRewardQuota: rewardQuota,
        todayRewardYuan: rewardYuan,
        checkinDate,
        limitedQuota: limited,
        already: false,
        reconciled: false,
        justCheckedIn: true,
        confirmedByStatus: !!(after && after.checkedInToday),
        message: rewardYuan ? '签到成功，获得约 ¥' + rewardYuan + (limited ? ' 限时额度。' : ' 额度。') : '签到成功。',
        quota,
      }
    })().finally(() => {
      if (inFlight === p) inFlight = null
    })
    inFlight = p
    return p
  }

  async function runTool(args) {
    const action = args && args.action === 'checkin' ? 'checkin' : 'status'
    const value = emptyToolValue(action)
    try {
      if (action === 'checkin') {
        const st = await doCheckin()
        fillFromStatus(value, st)
        value.ok = true
        value.alreadyCheckedIn = !!st.already
        value.checkinDate = st.checkinDate || st.todayDate || ''
        value.message = st.message || '签到完成。'
        return value
      }
      const st = await getStatus()
      fillFromStatus(value, st)
      value.ok = true
      value.checkinDate = st.todayDate || ''
      value.message = st.checkedInToday ? '今日已签到。' : '今日尚未签到。'
      return value
    } catch (err) {
      const mapped = normalizeErr(err, '签到操作失败，请稍后重试。')
      value.ok = false
      value.errorCode = mapped.code
      value.message = mapped.message
      value.hint = mapped.hint || ''
      return value
    }
  }

  const tool = {
    name: TOOL_NAME,
    description: 'Q AI 每日签到与额度查询。只有当用户在对话中明确说「签到」「帮我签到」「查一下今天签到了吗」「看看 Q AI 额度」等时才调用。action=status：查询今天是否已签到、今日奖励、累计签到与当前额度；action=checkin：执行今天的签到（仅在用户明确要求签到时使用；严禁自动、定时或预测性调用；今天已签到时会直接返回已签到，不会重复提交）。不返回任何访问令牌或敏感信息。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'checkin'],
          description: 'status=查询今日签到状态与额度；checkin=执行今日签到（仅在用户明确要求签到时使用）。',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: { schema: TOOL_OUTPUT_SCHEMA, render: renderTool },
    execute: runTool,
  }

  async function probe(token) {
    const checks = []
    try {
      await fetchCheckinRaw(token)
      checks.push({ feature: 'checkin', label: '签到', ok: true, required: true, code: '', message: '' })
    } catch (err) {
      const mapped = normalizeErr(err, '签到接口验证失败。')
      if (mapped.code === 'CHECKIN_DISABLED') {
        checks.push({ feature: 'checkin', label: '签到', ok: true, required: true, code: '', message: '' })
      } else {
        checks.push({ feature: 'checkin', label: '签到', ok: false, required: true, code: mapped.code, message: mapped.message })
      }
    }
    try {
      await client.call('/api/user/self', { token, stage: 'self' })
      checks.push({ feature: 'quota', label: '当前额度', ok: true, required: false, code: '', message: '' })
    } catch (err) {
      const mapped = normalizeErr(err, '额度接口验证失败。')
      checks.push({ feature: 'quota', label: '当前额度', ok: false, required: false, code: mapped.code, message: '无法显示当前额度：' + mapped.message })
    }
    return checks
  }

  const routes = [
    { method: 'GET', pattern: /^\/checkin$/, handler: async () => getStatus() },
    { method: 'POST', pattern: /^\/checkin$/, handler: async () => doCheckin() },
  ]

  return { id: 'checkin', handlers: routes, tool, probe }
}
