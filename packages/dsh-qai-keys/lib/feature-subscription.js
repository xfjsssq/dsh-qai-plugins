// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 订阅版功能：当前订阅、周额度/5 小时窗口用量、重置卡与两个开关。
//
// 安全与权限边界：
//  - 读取需要 subscription:read；两个开关的写回需要 subscription:write（缺写权限时页面只读并提示）。
//  - 插件不做购买/换卡/支付；不写任何管理端接口。
//  - 工具 qai_subscription 只读（action=status），开关只能在 DSH 设置页由用户显式点击切换，模型无法修改。
//  - 两个开关写回时必须带上当前 billing_preference 与另一个开关当前值，避免被服务端重置；
//    保存后重新读 GET /api/subscription/self 核对，失败/不一致则回滚到保存前的值并返回人话错误。
//  - 窗口/字段缺失、暂无订阅、无重置卡等情况都按“没有/暂无”优雅显示；不自行换算人民币。

import { QaiError, normalizeErr } from './errors.js'
import { SECURITY_URL, SITE_URL } from './constants.js'

const TOOL_NAME = 'qai_subscription'
export const SUBSCRIPTION_URL = SITE_URL + '/subscription'

function asBool(value, fallback = false) {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1') return true
  if (value === 0 || value === '0') return false
  return fallback
}

function asNumberOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asSecondsOrNull(value) {
  const n = asNumberOrNull(value)
  if (n === null) return null
  if (n <= 0) return 0
  // 站点时间戳统一用秒；如果给了毫秒就转成秒。
  return n > 1e11 ? Math.round(n / 1000) : Math.round(n)
}

function asString(value, max = 120) {
  if (value === undefined || value === null) return ''
  return String(value).slice(0, max)
}

export function buildWindow(data, prefix) {
  const isWeek = prefix === 'week'
  const usedKey = isWeek ? 'week_used' : 'window_5h_used'
  const quotaKey = isWeek ? 'week_quota' : 'window_5h_quota'
  const pctKey = isWeek ? 'week_used_pct' : 'window_5h_used_pct'
  const resetKey = isWeek ? 'reset_at' : 'window_5h_reset_at'
  const used = asNumberOrNull(data[usedKey])
  const quota = asNumberOrNull(data[quotaKey])
  const usedPctRaw = asNumberOrNull(data[pctKey])
  const hasData = used !== null || quota !== null || usedPctRaw !== null
  let usedPct = null
  if (usedPctRaw !== null) {
    usedPct = Math.min(100, Math.max(0, Math.round(usedPctRaw * 10) / 10))
  } else if (quota !== null && quota > 0 && used !== null) {
    usedPct = Math.min(100, Math.max(0, Math.round((used / quota) * 1000) / 10))
  }
  const remainingPct = usedPct === null ? null : Math.min(100, Math.max(0, Math.round((100 - usedPct) * 10) / 10))
  const resetAt = asSecondsOrNull(data[resetKey])
  return {
    enabled: hasData,
    usedQuota: used,
    totalQuota: quota,
    usedPct,
    remainingPct,
    resetAt: resetAt === null ? null : resetAt,
    usedText: usedPct === null ? '站点未提供已用比例' : usedPct.toFixed(1) + '%',
    remainingText: remainingPct === null ? '站点未提供剩余比例' : remainingPct.toFixed(1) + '%',
  }
}

export function normalizeSubscriptionSelf(raw) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const hasWindow = data.window_enabled === true || data.window_enabled === 1 || data.window_enabled === 'true'
  const week = buildWindow(data, 'week')
  const window5h = buildWindow(data, 'window5h')
  let subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : []
  subscriptions = subscriptions.filter((x) => x && typeof x === 'object')
  const hasActive = subscriptions.length > 0 || hasWindow || week.enabled || window5h.enabled
  const planTitle = asString(data.plan_title, 120)
  return {
    planTitle,
    hasActiveSubscription: hasActive,
    subscriptionCount: subscriptions.length,
    windowEnabled: hasWindow || week.enabled || window5h.enabled,
    week,
    window5h,
    billingPreference: asString(data.billing_preference, 40) || '',
    autoRefillCard: asBool(data.auto_refill_card, false),
    windowOverflowToWallet: asBool(data.window_overflow_to_wallet, false),
  }
}

export function normalizeRefill(raw) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const summary = data.summary && typeof data.summary === 'object' ? data.summary : {}
  return {
    window5h: Math.max(0, Math.round(Number(summary.window5h) || 0)),
    week: Math.max(0, Math.round(Number(summary.week) || 0)),
    autoRefillEnabled: asBool(data.auto_refill_enabled, false),
  }
}

export function subscriptionUiValue(selfData, refillData) {
  const base = {
    planTitle: selfData.planTitle || '',
    hasActiveSubscription: !!selfData.hasActiveSubscription,
    subscriptionCount: selfData.subscriptionCount,
    windowEnabled: !!selfData.windowEnabled,
    week: selfData.week,
    window5h: selfData.window5h,
    billingPreference: selfData.billingPreference,
    preferences: {
      autoRefillCard: !!selfData.autoRefillCard,
      windowOverflowToWallet: !!selfData.windowOverflowToWallet,
    },
    refill: {
      window5h: refillData.window5h,
      week: refillData.week,
      autoRefillEnabled: refillData.autoRefillEnabled,
    },
    purchaseUrl: SUBSCRIPTION_URL,
    messages: [],
  }
  if (!base.hasActiveSubscription) base.messages.push('暂无生效订阅。')
  return base
}

const EMPTY_TOOL = {
  ok: false,
  message: '',
  errorCode: '',
  hint: '',
  planTitle: '',
  hasActiveSubscription: false,
  weekUsedPct: '',
  weekRemainingPct: '',
  weekResetAt: 0,
  window5hUsedPct: '',
  window5hRemainingPct: '',
  window5hResetAt: 0,
  windowEnabled: false,
  refillWindow5h: 0,
  refillWeek: 0,
  autoRefillCard: false,
  windowOverflowToWallet: false,
  billingPreference: '',
}

const TOOL_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
    errorCode: { type: 'string' },
    hint: { type: 'string' },
    planTitle: { type: 'string' },
    hasActiveSubscription: { type: 'boolean' },
    weekUsedPct: { type: 'string' },
    weekRemainingPct: { type: 'string' },
    weekResetAt: { type: 'integer' },
    window5hUsedPct: { type: 'string' },
    window5hRemainingPct: { type: 'string' },
    window5hResetAt: { type: 'integer' },
    windowEnabled: { type: 'boolean' },
    refillWindow5h: { type: 'integer' },
    refillWeek: { type: 'integer' },
    autoRefillCard: { type: 'boolean' },
    windowOverflowToWallet: { type: 'boolean' },
    billingPreference: { type: 'string' },
  },
  required: Object.keys(EMPTY_TOOL),
  additionalProperties: false,
}

export function createSubscriptionFeature({ client, tokenStore, siteStatus, logger }) {
  async function requireToken() {
    const token = await tokenStore.resolve()
    if (!token) {
      throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在本页填写在 Q AI 网站「安全 → 访问令牌」创建的 nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
    }
    return token
  }

  async function readSelf(token) {
    const r = await client.call('/api/subscription/self', { token, stage: 'subscription-self' })
    const raw = r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
    return normalizeSubscriptionSelf(raw)
  }

  async function readRefill(token) {
    try {
      const r = await client.call('/api/subscription/refill/mine', { token, stage: 'subscription-refill' })
      const raw = r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
      return { ...normalizeRefill(raw), available: true, message: '' }
    } catch (err) {
      const mapped = normalizeErr(err, '读取重置卡失败。')
      if (mapped.code === 'TOKEN_EXPIRED' || mapped.code === 'TOKEN_INVALID') throw mapped
      return {
        window5h: 0,
        week: 0,
        autoRefillEnabled: false,
        available: false,
        message: '暂时无法读取重置卡：' + mapped.message,
      }
    }
  }

  async function getOverview() {
    const token = await requireToken()
    const selfData = await readSelf(token)
    const refill = await readRefill(token)
    const value = subscriptionUiValue(selfData, refill)
    value.refill.available = refill.available
    value.refill.message = refill.message
    value.messages = value.messages.slice()
    if (refill.message) value.messages.push(refill.message)
    value.writePermission = { checked: false, canWrite: false, message: '' }
    return value
  }

  async function checkWrite(token, selfData) {
    // 真正验证写权限：用当前三个字段原样写回一次（不产生任何行为变化），
    // 保存令牌时调用；不把开关状态交给模型。
    try {
      await client.call('/api/subscription/self/preference', {
        method: 'PUT',
        body: {
          billing_preference: selfData.billingPreference,
          auto_refill_card: selfData.autoRefillCard,
          window_overflow_to_wallet: selfData.windowOverflowToWallet,
        },
        token,
        stage: 'subscription-preference',
      })
      return { checked: true, canWrite: true, message: '' }
    } catch (err) {
      const mapped = normalizeErr(err, '开关当前不可写。')
      if (mapped.code === 'TOKEN_EXPIRED' || mapped.code === 'TOKEN_INVALID') throw mapped
      return { checked: true, canWrite: false, message: '开关当前不可修改（访问令牌缺少 subscription:write 或站点未开放该权限）：' + mapped.message }
    }
  }

  async function setPreference(field, desired) {
    const token = await requireToken()
    if (field !== 'autoRefillCard' && field !== 'windowOverflowToWallet') {
      throw new QaiError('BAD_REQUEST', '不支持的开关。', { httpStatus: 400 })
    }
    const before = await readSelf(token)
    const target = desired === true
    const after = await writeWithCurrent(token, before, {
      auto_refill_card: field === 'autoRefillCard' ? target : before.autoRefillCard,
      window_overflow_to_wallet: field === 'windowOverflowToWallet' ? target : before.windowOverflowToWallet,
    })
    return after
  }

  async function writeWithCurrent(token, before, next) {
    const body = {
      billing_preference: before.billingPreference,
      auto_refill_card: !!next.auto_refill_card,
      window_overflow_to_wallet: !!next.window_overflow_to_wallet,
    }
    try {
      await client.call('/api/subscription/self/preference', { method: 'PUT', body, token, stage: 'subscription-preference' })
    } catch (err) {
      const mapped = normalizeErr(err, '保存开关失败。')
      throw new QaiError(mapped.code, '开关没有保存成功：' + mapped.message, { httpStatus: mapped.httpStatus, hint: mapped.hint })
    }
    let after = await readSelf(token)
    if (after.billingPreference !== before.billingPreference || after.autoRefillCard !== !!next.auto_refill_card || after.windowOverflowToWallet !== !!next.window_overflow_to_wallet) {
      // 服务端没有按预期保存（或字段口径不一致）：回滚到保存前的三个值，再回报。
      try {
        await client.call('/api/subscription/self/preference', {
          method: 'PUT',
          body: {
            billing_preference: before.billingPreference,
            auto_refill_card: before.autoRefillCard,
            window_overflow_to_wallet: before.windowOverflowToWallet,
          },
          token,
          stage: 'subscription-preference',
        })
        after = await readSelf(token).catch(() => after)
      } catch {
        logger.warn('subscription preference rollback failed: server state not verified')
      }
      throw new QaiError('PREFERENCE_VERIFY_FAILED', '保存后核对发现开关没有按预期生效，已回滚到修改前的状态。请稍后重试。', { httpStatus: 502 })
    }
    return {
      saved: true,
      billingPreference: after.billingPreference,
      preferences: {
        autoRefillCard: after.autoRefillCard,
        windowOverflowToWallet: after.windowOverflowToWallet,
      },
      message: '开关已保存并核对生效。',
    }
  }

  async function runTool(args) {
    const value = { ...EMPTY_TOOL }
    try {
      const action = args && args.action
      if (action !== 'status') {
        throw new QaiError('BAD_REQUEST', '只支持 action=status。订阅的两个开关请在 DSH 设置页「Q AI 订阅」中手动切换，模型不开放修改。', { httpStatus: 400 })
      }
      const token = await requireToken()
      const selfData = await readSelf(token)
      const refill = await readRefill(token)
      const ui = subscriptionUiValue(selfData, refill)
      value.ok = true
      value.planTitle = ui.planTitle
      value.hasActiveSubscription = ui.hasActiveSubscription
      value.windowEnabled = ui.windowEnabled
      value.weekUsedPct = ui.week.usedText
      value.weekRemainingPct = ui.week.remainingText
      value.weekResetAt = ui.week.resetAt || 0
      value.window5hUsedPct = ui.window5h.usedText
      value.window5hRemainingPct = ui.window5h.remainingText
      value.window5hResetAt = ui.window5h.resetAt || 0
      value.refillWindow5h = ui.refill.window5h
      value.refillWeek = ui.refill.week
      value.autoRefillCard = ui.preferences.autoRefillCard
      value.windowOverflowToWallet = ui.preferences.windowOverflowToWallet
      value.billingPreference = ui.billingPreference
      value.message = ui.hasActiveSubscription
        ? '当前订阅：' + (ui.planTitle || '已生效（站点未提供套餐名）')
        : '暂无生效订阅；可在 Q AI 站点 /subscription 查看套餐。'
      if (!refill.available && refill.message) value.message += '（' + refill.message + '）'
      return value
    } catch (err) {
      const mapped = normalizeErr(err, '读取订阅失败，请稍后重试。')
      value.errorCode = mapped.code
      value.message = mapped.message
      value.hint = mapped.hint || ''
      return value
    }
  }

  const tool = {
    name: TOOL_NAME,
    description: '查询当前 Q AI 订阅状态（套餐名、是否有生效订阅）、周额度与 5 小时窗口的已用/剩余百分比与重置时间、5 小时/周额度重置卡张数、两个开关的当前状态。只读，不返回任何访问令牌、密钥或完整额度金额。两个开关（auto_refill_card、window_overflow_to_wallet）只能由用户在 DSH 设置页手动切换，不能通过本工具修改；用户想改开关时请引导打开 DSH 设置页「Q AI 订阅」。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status'], description: 'status：读取订阅/窗口/重置卡与开关状态（只读）。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: { schema: TOOL_SCHEMA, render: (_args, value) => {
      const lines = []
      if (!value.ok) {
        lines.push('[Q AI 订阅] 读取失败：' + (value.message || '未知错误') + (value.errorCode ? '（' + value.errorCode + '）' : ''))
        return [{ type: 'text', text: lines.join('\n') }]
      }
      lines.push('[Q AI 订阅] ' + (value.planTitle || (value.hasActiveSubscription ? '有生效订阅' : '暂无生效订阅')))
      lines.push('周额度：' + (value.windowEnabled ? '已用 ' + value.weekUsedPct + '，剩余 ' + value.weekRemainingPct + (value.weekResetAt ? '，重置时间 ' + new Date(value.weekResetAt * 1000).toISOString() : '') : '站点未提供周窗口数据'))
      lines.push('5 小时窗口：' + (value.windowEnabled ? '已用 ' + value.window5hUsedPct + '，剩余 ' + value.window5hRemainingPct + (value.window5hResetAt ? '，重置时间 ' + new Date(value.window5hResetAt * 1000).toISOString() : '') : '站点未提供 5 小时窗口数据'))
      lines.push('重置卡：5 小时重置卡 ' + value.refillWindow5h + ' 张，周额度重置卡 ' + value.refillWeek + ' 张。')
      lines.push('开关：限额后自动使用重置卡（优先于扣余额）' + (value.autoRefillCard ? '开' : '关') + '；5 小时窗口用完后继续使用余额 ' + (value.windowOverflowToWallet ? '开' : '关') + '。billing_preference=' + (value.billingPreference || '(空)'))
      if (!value.hasActiveSubscription) lines.push('购买/换卡请到 Q AI 网站 /subscription（插件不提供购买/支付）。')
      return [{ type: 'text', text: lines.join('\n') }]
    } },
    execute: runTool,
  }

  async function probe(token) {
    const checks = []
    let selfData = null
    try {
      selfData = await readSelf(token)
      checks.push({ feature: 'subscription', label: '订阅', ok: true, required: true, code: '', message: '' })
    } catch (err) {
      const mapped = normalizeErr(err, '订阅接口验证失败。')
      checks.push({ feature: 'subscription', label: '订阅', ok: false, required: true, code: mapped.code, message: mapped.message })
    }
    if (selfData) {
      try {
        await readRefill(token)
        checks.push({ feature: 'subscription-refill', label: '重置卡', ok: true, required: false, code: '', message: '' })
      } catch (err) {
        const mapped = normalizeErr(err, '重置卡接口验证失败。')
        checks.push({ feature: 'subscription-refill', label: '重置卡', ok: false, required: false, code: mapped.code, message: mapped.message })
      }
      try {
        const write = await checkWrite(token, selfData)
        checks.push({
          feature: 'subscription-write',
          label: '订阅开关',
          ok: write.canWrite,
          required: false,
          code: write.canWrite ? '' : 'SUBSCRIPTION_WRITE_UNAVAILABLE',
          message: write.canWrite ? '' : write.message,
        })
      } catch (err) {
        const mapped = normalizeErr(err, '开关写权限验证失败。')
        checks.push({ feature: 'subscription-write', label: '订阅开关', ok: false, required: false, code: mapped.code, message: mapped.message })
      }
    }
    return checks
  }

  const routes = [
    {
      method: 'GET',
      pattern: /^\/subscription$/,
      handler: async () => {
        const value = await getOverview()
        // 不写权限探测放在页面每次打开时做一次无副作用的当前值 PUT 校验，
        // 但不在读取接口里写上游：开关按钮是否可用由保存令牌时的 probe 结果决定，
        // 页面本身通过 /subscription/can-write 显式查询（无副作用写回当前值）。
        return value
      },
    },
    {
      method: 'GET',
      pattern: /^\/subscription\/can-write$/,
      handler: async () => {
        const token = await requireToken()
        const selfData = await readSelf(token)
        const write = await checkWrite(token, selfData)
        return { ...write, billingPreference: selfData.billingPreference, preferences: { autoRefillCard: selfData.autoRefillCard, windowOverflowToWallet: selfData.windowOverflowToWallet } }
      },
    },
    {
      method: 'POST',
      pattern: /^\/subscription\/preference$/,
      handler: async ({ body }) => {
        const field = body && typeof body.field === 'string' ? body.field : ''
        const value = body ? body.value : undefined
        if (typeof value !== 'boolean') {
          throw new QaiError('BAD_REQUEST', '开关值必须是 true 或 false。', { httpStatus: 400 })
        }
        const saved = await setPreference(field, value)
        // 返回最新的完整订阅视图，便于页面同步开关、重置卡与窗口。
        const overview = await getOverview().catch(() => null)
        return { ...saved, overview }
      },
    },
  ]

  return { id: 'subscription', handlers: routes, tool, probe }
}
