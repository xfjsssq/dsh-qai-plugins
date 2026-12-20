// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 用量版功能：最近使用情况（最近请求列表 + 今日/近 7 天汇总 + 大白话提示），只读、手动刷新。
//
// 数据来源（均需要访问令牌权限 usage:read）：
//  - GET /api/log/self?p=1&page_size=50
//  - GET /api/data/self?start_timestamp=&end_timestamp=
//
// 安全边界（严格白名单）：
//  - 日志条目只取：created_at、type（仅用于判断成功/失败）、model_name、quota、
//    prompt_tokens、completion_tokens、use_time，以及 other 里的 frt、cache_tokens。
//  - 汇总行只取：created_at、count、quota、token_used、cache_read_tokens、cache_creation_tokens。
//  - 其余字段一律丢弃：channel*/upstream*/response_model/upstream_model_name/is_model_mapped/
//    admin_info/root_info/audit_info/use_channel/billing_model/username/ip/request_id/token_id/
//    token_name/group/content 等（即使接口意外返回也不会展示、转发或写日志）。
//  - 无任何写操作；没有定时器/轮询；只由页面手动刷新或只读工具调用。

import { QaiError, normalizeErr } from './errors.js'
import { SECURITY_URL, SITE_URL } from './constants.js'
import { computeYuan, formatYuan, shanghaiToday } from './feature-checkin.js'

const TOOL_NAME = 'qai_usage'
const LOG_PAGE = 1
const LOG_PAGE_SIZE = 50
const DAY_SECONDS = 86400

/** 阈值集中在这里（文案与测试共用；不代表任何模型上下文上限）。 */
export const USAGE_LIMITS = Object.freeze({
  contextWarnTokens: 32000,
  contextHighTokens: 64000,
  firstTokenWarnMs: 5000,
  firstTokenSlowMs: 10000,
  cacheLowHitPct: 20,
})

const TIME_FMT = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export function formatTime(seconds) {
  const n = Number(seconds)
  if (!Number.isFinite(n) || n <= 0) return '时间未知'
  try {
    return TIME_FMT.format(new Date(n * 1000)).replace(/\//g, '-')
  } catch {
    return '时间未知'
  }
}

/** 返回 Asia/Shanghai 当天 00:00:00 的 Unix 秒（上海固定 UTC+8，无夏令时）。 */
export function shanghaiDayStart(now = new Date()) {
  const today = shanghaiToday(now)
  const parts = today.date.split('-').map((x) => Number(x))
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 1000) - 8 * 3600
}

function parseOther(raw) {
  let obj = null
  if (raw && typeof raw === 'object') obj = raw
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') obj = parsed
    } catch {
      obj = null
    }
  }
  if (!obj) return { frtMs: null, cacheTokens: 0 }
  const frt = Number(obj.frt)
  const frtMs = Number.isFinite(frt) && frt > 0 ? Math.round(frt) : null
  const cache = Number(obj.cache_tokens)
  const cacheTokens = Number.isFinite(cache) && cache > 0 ? Math.round(cache) : 0
  return { frtMs, cacheTokens }
}

/** 把一条站点日志投影成白名单结构；未知/其他类型返回 null。 */
export function projectLog(entry, siteStatus) {
  if (!entry || typeof entry !== 'object') return null
  const type = Number(entry.type)
  if (type !== 2 && type !== 5) return null
  const status = type === 5 ? 'failed' : 'success'
  const createdAt = Math.max(0, Math.round(Number(entry.created_at) || 0))
  const modelName = String(entry.model_name === undefined || entry.model_name === null ? '' : entry.model_name).slice(0, 120)
  const promptTokens = Math.max(0, Math.round(Number(entry.prompt_tokens) || 0))
  const completionTokens = Math.max(0, Math.round(Number(entry.completion_tokens) || 0))
  const quota = Math.max(0, Math.round(Number(entry.quota) || 0))
  const useTimeSec = Math.max(0, Math.round(Number(entry.use_time) || 0))
  const other = parseOther(entry.other)
  const cacheHitTokens = Math.min(promptTokens > 0 ? promptTokens : other.cacheTokens, other.cacheTokens)
  const cacheHitRatePct = promptTokens > 0 ? Math.min(100, Math.max(0, Math.round((cacheHitTokens / promptTokens) * 1000) / 10)) : -1
  const costYuan = formatYuan(computeYuan(quota, siteStatus))
  const firstTokenSec = other.frtMs === null ? '' : (other.frtMs / 1000).toFixed(2)
  const speedTps = useTimeSec > 0 && completionTokens > 0 ? (completionTokens / useTimeSec).toFixed(1) : ''
  const hints = []
  if (promptTokens >= USAGE_LIMITS.contextHighTokens) {
    hints.push('上下文很大（输入 ' + promptTokens + ' tokens，≥64k）：更慢更贵，建议精简或清空对话。')
  } else if (promptTokens >= USAGE_LIMITS.contextWarnTokens) {
    hints.push('上下文偏大（输入 ' + promptTokens + ' tokens，≥32k）：更慢更贵，建议精简对话。')
  }
  if (other.frtMs !== null) {
    if (other.frtMs >= USAGE_LIMITS.firstTokenSlowMs) {
      hints.push('首字延迟偏慢（' + firstTokenSec + ' 秒，≥10 秒）：可能受上下文长度、模型负载或网络影响。')
    } else if (other.frtMs >= USAGE_LIMITS.firstTokenWarnMs) {
      hints.push('首字延迟较慢（' + firstTokenSec + ' 秒，≥5 秒）。')
    }
  }
  if (promptTokens >= USAGE_LIMITS.contextWarnTokens && cacheHitRatePct >= 0 && cacheHitRatePct < USAGE_LIMITS.cacheLowHitPct) {
    hints.push('上下文较大但缓存命中率偏低（' + cacheHitRatePct.toFixed(1) + '%，<20%）：相同前缀可能未命中缓存，费用更高。')
  }
  if (status === 'failed') {
    hints.push('本次请求失败：未产生 token 消耗或费用；可到 Q AI 网站用量日志查看失败原因（插件不展示原始错误内容）。')
  }
  return {
    time: createdAt,
    timeText: formatTime(createdAt),
    modelName,
    status,
    statusLabel: status === 'failed' ? '失败' : '成功',
    promptTokens,
    completionTokens,
    cacheHitTokens: Math.max(0, cacheHitTokens),
    cacheHitRatePct,
    cacheHitRateText: cacheHitRatePct < 0 ? '—' : cacheHitRatePct.toFixed(1) + '%',
    costQuota: quota,
    costYuan,
    firstTokenMs: other.frtMs === null ? 0 : other.frtMs,
    firstTokenSec,
    useTimeSec,
    speedTps,
    hints,
  }
}

/** 把站点日志列表转成白名单列表（丢弃其他类型与全部非白名单字段），最新在前。 */
export function normalizeLogs(payload, siteStatus) {
  let rawItems = []
  const body = payload && payload.data && typeof payload.data === 'object' ? payload.data : null
  if (Array.isArray(body)) rawItems = body
  else if (body && Array.isArray(body.items)) rawItems = body.items
  else if (body && Array.isArray(body.data)) rawItems = body.data
  else if (body && Array.isArray(body.logs)) rawItems = body.logs
  const items = []
  for (const entry of rawItems) {
    const item = projectLog(entry, siteStatus)
    if (item) items.push(item)
  }
  items.sort((a, b) => b.time - a.time)
  return items
}

/** 只保留 /api/data/self 的日/模型聚合白名单字段。 */
export function normalizeDataRows(payload) {
  const body = payload && payload.data ? payload.data : null
  const data = Array.isArray(body) ? body : (body && Array.isArray(body.data) ? body.data : [])
  if (!Array.isArray(data)) return []
  const rows = []
  for (const entry of data) {
    if (!entry || typeof entry !== 'object') continue
    const createdAt = Number(entry.created_at)
    if (!Number.isFinite(createdAt)) continue
    rows.push({
      createdAt: Math.round(createdAt),
      count: Math.max(0, Math.round(Number(entry.count) || 0)),
      quota: Math.max(0, Math.round(Number(entry.quota) || 0)),
      tokenUsed: Math.max(0, Math.round(Number(entry.token_used) || 0)),
      cacheReadTokens: Math.max(0, Math.round(Number(entry.cache_read_tokens) || 0)),
      cacheCreationTokens: Math.max(0, Math.round(Number(entry.cache_creation_tokens) || 0)),
    })
  }
  return rows
}

export function sumDataRows(rows, startTs, endTs, siteStatus) {
  let requestCount = 0
  let totalTokens = 0
  let totalQuota = 0
  let cacheReadTokens = 0
  for (const row of rows) {
    if (row.createdAt < startTs || row.createdAt > endTs) continue
    requestCount += row.count
    totalTokens += row.tokenUsed
    totalQuota += row.quota
    cacheReadTokens += row.cacheReadTokens
  }
  return {
    requestCount,
    totalTokens,
    totalQuota,
    cacheReadTokens,
    totalCostYuan: formatYuan(computeYuan(totalQuota, siteStatus)),
  }
}

function summarizeFromLogs(logs, startTs, endTs, siteStatus) {
  let requestCount = 0
  let totalTokens = 0
  let totalQuota = 0
  for (const item of logs) {
    if (item.status !== 'success') continue
    if (item.time < startTs || item.time > endTs) continue
    requestCount += 1
    totalTokens += item.promptTokens + item.completionTokens
    totalQuota += item.costQuota
  }
  return {
    requestCount,
    totalTokens,
    totalQuota,
    cacheReadTokens: 0,
    totalCostYuan: formatYuan(computeYuan(totalQuota, siteStatus)),
  }
}

function avgLatency(logs, startTs, endTs) {
  let sum = 0
  let n = 0
  for (const item of logs) {
    if (item.status !== 'success') continue
    if (!item.firstTokenMs || item.firstTokenMs <= 0) continue
    if (item.time < startTs || item.time > endTs) continue
    sum += item.firstTokenMs
    n += 1
  }
  if (n === 0) return { avgFirstTokenSec: '', latencySamples: 0 }
  return { avgFirstTokenSec: (sum / n / 1000).toFixed(2), latencySamples: n }
}

function buildSummary(base, logs, startTs, endTs, source, message) {
  const lat = avgLatency(logs, startTs, endTs)
  return {
    requestCount: base.requestCount,
    totalTokens: base.totalTokens,
    totalCostYuan: base.totalCostYuan,
    totalQuota: base.totalQuota,
    avgFirstTokenSec: lat.avgFirstTokenSec,
    latencySamples: lat.latencySamples,
    source,
    message,
  }
}

export function computeIssues(logs) {
  let failedCount = 0
  let bigContextCount = 0
  let slowFirstTokenCount = 0
  for (const item of logs) {
    if (item.status === 'failed') failedCount += 1
    if (item.promptTokens >= USAGE_LIMITS.contextWarnTokens) bigContextCount += 1
    if (item.firstTokenMs >= USAGE_LIMITS.firstTokenWarnMs) slowFirstTokenCount += 1
  }
  return { total: logs.length, failedCount, bigContextCount, slowFirstTokenCount }
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    requestCount: { type: 'integer' },
    totalTokens: { type: 'integer' },
    totalCostYuan: { type: 'string' },
    totalQuota: { type: 'integer' },
    avgFirstTokenSec: { type: 'string' },
    latencySamples: { type: 'integer' },
    source: { type: 'string', enum: ['data', 'logs', 'none'] },
    message: { type: 'string' },
  },
  required: ['requestCount', 'totalTokens', 'totalCostYuan', 'totalQuota', 'avgFirstTokenSec', 'latencySamples', 'source', 'message'],
  additionalProperties: false,
}

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    time: { type: 'integer' },
    timeText: { type: 'string' },
    modelName: { type: 'string' },
    status: { type: 'string', enum: ['success', 'failed'] },
    statusLabel: { type: 'string' },
    promptTokens: { type: 'integer' },
    completionTokens: { type: 'integer' },
    cacheHitTokens: { type: 'integer' },
    cacheHitRatePct: { type: 'number' },
    cacheHitRateText: { type: 'string' },
    costQuota: { type: 'integer' },
    costYuan: { type: 'string' },
    firstTokenMs: { type: 'integer' },
    firstTokenSec: { type: 'string' },
    useTimeSec: { type: 'integer' },
    speedTps: { type: 'string' },
    hints: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'time', 'timeText', 'modelName', 'status', 'statusLabel', 'promptTokens', 'completionTokens',
    'cacheHitTokens', 'cacheHitRatePct', 'cacheHitRateText', 'costQuota', 'costYuan',
    'firstTokenMs', 'firstTokenSec', 'useTimeSec', 'speedTps', 'hints',
  ],
  additionalProperties: false,
}

const ISSUES_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'integer' },
    failedCount: { type: 'integer' },
    bigContextCount: { type: 'integer' },
    slowFirstTokenCount: { type: 'integer' },
  },
  required: ['total', 'failedCount', 'bigContextCount', 'slowFirstTokenCount'],
  additionalProperties: false,
}

const EMPTY_SUMMARY = {
  requestCount: 0,
  totalTokens: 0,
  totalCostYuan: '',
  totalQuota: 0,
  avgFirstTokenSec: '',
  latencySamples: 0,
  source: 'none',
  message: '',
}

const EMPTY_ISSUES = { total: 0, failedCount: 0, bigContextCount: 0, slowFirstTokenCount: 0 }

const TOOL_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
    errorCode: { type: 'string' },
    hint: { type: 'string' },
    today: SUMMARY_SCHEMA,
    week: SUMMARY_SCHEMA,
    issues: ISSUES_SCHEMA,
    items: { type: 'array', items: ITEM_SCHEMA },
  },
  required: ['ok', 'message', 'errorCode', 'hint', 'today', 'week', 'issues', 'items'],
  additionalProperties: false,
}

function emptyToolValue() {
  const copy = (o) => JSON.parse(JSON.stringify(o))
  return {
    ok: false,
    message: '',
    errorCode: '',
    hint: '',
    today: copy(EMPTY_SUMMARY),
    week: copy(EMPTY_SUMMARY),
    issues: copy(EMPTY_ISSUES),
    items: [],
  }
}

function renderTool(_args, value) {
  const lines = []
  if (!value.ok) {
    lines.push('[Q AI 用量] 读取失败：' + (value.message || '未知错误') + (value.errorCode ? '（' + value.errorCode + '）' : ''))
    return [{ type: 'text', text: lines.join('\n') }]
  }
  const line = (label, s) => {
    const cost = s.totalCostYuan ? '，约 ¥' + s.totalCostYuan : ''
    const lat = s.avgFirstTokenSec ? '，平均首字 ' + s.avgFirstTokenSec + ' 秒（' + s.latencySamples + ' 条含延迟数据）' : '，平均首字延迟暂无数据'
    return label + '：请求 ' + s.requestCount + ' 次，总 tokens ' + s.totalTokens + cost + lat + (s.source === 'logs' ? '（基于最近日志，可能不完整）' : '')
  }
  lines.push('[Q AI 用量] 最近使用情况（只读）')
  lines.push(line('今日', value.today))
  lines.push(line('近 7 天', value.week))
  if (value.issues.total > 0) {
    lines.push('问题提示（最近 ' + value.issues.total + ' 条）：失败 ' + value.issues.failedCount + ' 条，上下文≥32k ' + value.issues.bigContextCount + ' 条，首字延迟≥5s ' + value.issues.slowFirstTokenCount + ' 条。')
  }
  if (!value.items.length) lines.push('最近没有请求记录。')
  for (const item of value.items) {
    const cost = item.costYuan ? '¥' + item.costYuan : '花费未知'
    lines.push(
      '- ' + item.timeText + ' | ' + (item.modelName || '(未命名模型)') + ' | ' + item.statusLabel
      + ' | 输入 ' + item.promptTokens + ' / 输出 ' + item.completionTokens
      + ' tokens | 缓存命中 ' + item.cacheHitTokens + '（' + item.cacheHitRateText + '）'
      + ' | ' + cost + ' | 首字 ' + (item.firstTokenSec ? item.firstTokenSec + 's' : '—')
      + ' | 总耗时 ' + item.useTimeSec + 's' + (item.speedTps ? ' | 速度 ' + item.speedTps + ' tokens/s' : ''),
    )
    for (const hint of item.hints) lines.push('  提示：' + hint)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

export function createUsageFeature({ client, tokenStore, siteStatus, logger }) {
  async function requireToken() {
    const token = await tokenStore.resolve()
    if (!token) {
      throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在本页填写在 Q AI 网站「安全 → 访问令牌」创建的 nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
    }
    return token
  }

  async function getOverview() {
    const token = await requireToken()
    const site = await siteStatus.get().catch(() => null)
    const nowSec = Math.floor(Date.now() / 1000)
    const todayStart = shanghaiDayStart(new Date())
    const weekStart = todayStart - 6 * DAY_SECONDS

    const logsRes = await client.call('/api/log/self?p=' + LOG_PAGE + '&page_size=' + LOG_PAGE_SIZE, { token, stage: 'usage-logs' })
    const logs = normalizeLogs(logsRes.data, site).slice(0, LOG_PAGE_SIZE)

    let dataRows = []
    let dataAvailable = false
    let dataWarning = ''
    try {
      const dataRes = await client.call('/api/data/self?start_timestamp=' + weekStart + '&end_timestamp=' + nowSec, { token, stage: 'usage-summary' })
      dataRows = normalizeDataRows(dataRes.data)
      dataAvailable = true
    } catch (err) {
      const mapped = normalizeErr(err, '读取用量聚合数据失败。')
      dataWarning = '站点日/模型聚合数据暂时不可用，汇总改按最近日志统计（可能不完整）：' + mapped.message
      logger.warn('usage summary data unavailable, falling back to recent logs: ' + mapped.code)
    }

    let today
    let week
    if (dataAvailable) {
      const todayBase = sumDataRows(dataRows, todayStart, nowSec, site)
      const weekBase = sumDataRows(dataRows, weekStart, nowSec, site)
      today = buildSummary(todayBase, logs, todayStart, nowSec, 'data', todayBase.requestCount > 0 ? '今日共 ' + todayBase.requestCount + ' 次请求。' : '今日暂无请求记录。')
      week = buildSummary(weekBase, logs, weekStart, nowSec, 'data', weekBase.requestCount > 0 ? '近 7 天共 ' + weekBase.requestCount + ' 次请求。' : '近 7 天暂无请求记录。')
    } else {
      const todayBase = summarizeFromLogs(logs, todayStart, nowSec, site)
      const weekBase = summarizeFromLogs(logs, weekStart, nowSec, site)
      today = buildSummary(todayBase, logs, todayStart, nowSec, 'logs', '按最近日志统计（可能不完整）。')
      week = buildSummary(weekBase, logs, weekStart, nowSec, 'logs', '按最近日志统计（可能不完整）。')
    }

    return {
      generatedAt: nowSec,
      readOnly: true,
      dataAvailable,
      dataWarning,
      todayStart,
      weekStart,
      logsCount: logs.length,
      logs: logs,
      summary: { today, week },
      issues: computeIssues(logs),
      limits: USAGE_LIMITS,
    }
  }

  async function runTool(args) {
    const value = emptyToolValue()
    try {
      const action = args && args.action
      if (action !== 'recent') {
        throw new QaiError('BAD_REQUEST', '只支持 action=recent。用量工具只读，不提供任何写操作。', { httpStatus: 400 })
      }
      const requested = args && Number.isInteger(args.limit) ? args.limit : 5
      const limit = Math.min(20, Math.max(1, requested))
      const overview = await getOverview()
      value.ok = true
      value.today = overview.summary.today
      value.week = overview.summary.week
      value.issues = overview.issues
      value.items = overview.logs.slice(0, limit)
      value.message = '最近 ' + overview.logs.length + ' 条请求中的前 ' + value.items.length + ' 条；今日请求 ' + value.today.requestCount + ' 次，近 7 天 ' + value.week.requestCount + ' 次。' + (overview.dataWarning ? ' ' + overview.dataWarning : '')
      return value
    } catch (err) {
      const mapped = normalizeErr(err, '读取用量失败，请稍后重试。')
      value.errorCode = mapped.code
      value.message = mapped.message
      value.hint = mapped.hint || ''
      return value
    }
  }

  const tool = {
    name: TOOL_NAME,
    description: '只读查看 Q AI 最近使用情况：今日/近 7 天请求数、总 tokens、总花费（按站点额度换算）、平均首字延迟，以及最近若干条请求（时间、请求的模型名、成功/失败、输入/输出 tokens、缓存命中与命中率、花费、首字延迟、总耗时、速度）和大白话问题提示。数据来自 /api/log/self 与 /api/data/self；只展示白名单字段，不返回渠道/上游信息、令牌、密钥、IP、请求 ID 等敏感信息，不提供任何写操作，不能刷新之外的操作。当用户问「最近用量 / 最近请求 / 为什么慢 / 花了多少钱 / 缓存命中」时调用 `qai_usage`（action=recent）。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['recent'], description: 'recent：只读查看用量汇总与最近请求（白名单字段）。' },
        limit: { type: 'integer', description: '返回最近几条请求，默认 5，范围 1-20。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: { schema: TOOL_SCHEMA, render: renderTool },
    execute: runTool,
  }

  async function probe(token) {
    const checks = []
    try {
      const logsRes = await client.call('/api/log/self?p=1&page_size=1', { token, stage: 'usage-logs' })
      normalizeLogs(logsRes.data, null)
      checks.push({ feature: 'usage', label: '用量日志', ok: true, required: true, code: '', message: '' })
    } catch (err) {
      const mapped = normalizeErr(err, '用量日志接口验证失败。')
      checks.push({ feature: 'usage', label: '用量日志', ok: false, required: true, code: mapped.code, message: mapped.message })
    }
    try {
      const nowSec = Math.floor(Date.now() / 1000)
      const start = shanghaiDayStart(new Date())
      await client.call('/api/data/self?start_timestamp=' + start + '&end_timestamp=' + nowSec, { token, stage: 'usage-summary' })
      checks.push({ feature: 'usage-summary', label: '用量汇总', ok: true, required: false, code: '', message: '' })
    } catch (err) {
      const mapped = normalizeErr(err, '用量汇总接口验证失败。')
      checks.push({ feature: 'usage-summary', label: '用量汇总', ok: false, required: false, code: mapped.code, message: '用量汇总接口暂时不可用（页面会按最近日志统计）：' + mapped.message })
    }
    return checks
  }

  const routes = [
    { method: 'GET', pattern: /^\/usage$/, handler: async () => getOverview() },
  ]

  return { id: 'usage', handlers: routes, tool, probe }
}
