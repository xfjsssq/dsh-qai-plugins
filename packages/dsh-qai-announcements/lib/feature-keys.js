// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 密钥版功能：列出 / 新建 / 删除自己的 API 密钥（sk- 开头的模型密钥）。
//
// 安全边界：
//  - 访问令牌只需要 api_key:read + api_key:write；绝不调用
//    POST /api/token/:id/key 或 POST /api/token/batch/keys（不申请 api_key:reveal）。
//  - 列表/工具输出永远只有脱敏密钥（sk-xxxx**********xxxx）；即使上游异常返回了完整 key，
//    这里也会强制再次脱敏。
//  - 新建时完整密钥最多展示一次：只有站点在“新建”响应里一次性返回明文时才展示；
//    否则明确提示用户到 Q AI 官网「API 密钥」页面复制，不绕过权限去读取完整密钥。
//  - 工具 qai_keys 只读（action=list），不会新建/删除，也不返回完整密钥。

import { QaiError, normalizeErr } from './errors.js'
import { SECURITY_URL } from './constants.js'

const TOOL_NAME = 'qai_keys'
const STATUS_LABELS = { 1: '启用', 2: '已禁用', 3: '已过期', 4: '已用尽' }

export function maskKeyDisplay(key) {
  const value = String(key === undefined || key === null ? '' : key).trim()
  if (!value) return ''
  if (value.includes('*')) return value.slice(0, 120)
  if (value.length <= 8) return '********'
  return value.slice(0, 4) + '**********' + value.slice(-4)
}

function displayKey(rawKey) {
  const masked = maskKeyDisplay(rawKey)
  if (!masked) return ''
  return masked.startsWith('sk-') ? masked : 'sk-' + masked
}

function mapToken(entry) {
  const status = Number(entry.status) || 0
  const id = Number(entry.id)
  return {
    id: Number.isFinite(id) ? id : 0,
    name: typeof entry.name === 'string' ? entry.name.slice(0, 80) : '',
    maskedKey: displayKey(entry.key),
    status,
    statusLabel: STATUS_LABELS[status] || '未知状态',
    unlimitedQuota: !!entry.unlimited_quota,
    remainQuota: Math.max(0, Math.round(Number(entry.remain_quota) || 0)),
    usedQuota: Math.max(0, Math.round(Number(entry.used_quota) || 0)),
    createdTime: Math.max(0, Math.round(Number(entry.created_time) || 0)),
    accessedTime: Math.max(0, Math.round(Number(entry.accessed_time) || 0)),
    expiredTime: entry.expired_time === undefined || entry.expired_time === null ? -1 : Math.round(Number(entry.expired_time) || 0),
    group: typeof entry.group === 'string' ? entry.group.slice(0, 60) : '',
  }
}

function extractOneTimeKey(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const candidates = [data.key, data.plain_key, data.full_key, data.token, data.secret, payload.key, payload.plain_key, payload.full_key, payload.secret]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue
    const value = candidate.trim()
    if (!value || value.includes('*') || /\s/.test(value)) continue
    if (!/^(sk-)?[A-Za-z0-9_-]{16,160}$/.test(value)) continue
    if (value.startsWith('nap_')) continue
    return value.startsWith('sk-') ? value : 'sk-' + value
  }
  return ''
}

function extractCreatedId(payload) {
  if (!payload || typeof payload !== 'object') return null
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {}
  const candidate = data.id !== undefined ? data.id : payload.id
  const id = Number(candidate)
  return Number.isInteger(id) && id > 0 ? id : null
}

function validateName(input) {
  if (typeof input !== 'string') {
    throw new QaiError('BAD_REQUEST', '请填写密钥名称（例如 dsh-chat）。', { httpStatus: 400 })
  }
  const name = input.trim()
  if (!name) throw new QaiError('BAD_REQUEST', '请填写密钥名称（例如 dsh-chat）。', { httpStatus: 400 })
  if (name.length > 50) throw new QaiError('BAD_REQUEST', '密钥名称太长了，最多 50 个字符。', { httpStatus: 400 })
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new QaiError('BAD_REQUEST', '密钥名称里不能包含换行或控制字符。', { httpStatus: 400 })
  return name
}

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
    errorCode: { type: 'string' },
    hint: { type: 'string' },
    count: { type: 'integer' },
    keys: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          maskedKey: { type: 'string' },
          statusLabel: { type: 'string' },
          unlimitedQuota: { type: 'boolean' },
          remainQuota: { type: 'integer' },
          createdTime: { type: 'integer' },
          expiredTime: { type: 'integer' },
          group: { type: 'string' },
        },
        required: ['id', 'name', 'maskedKey', 'statusLabel', 'unlimitedQuota', 'remainQuota', 'createdTime', 'expiredTime', 'group'],
        additionalProperties: false,
      },
    },
  },
  required: ['ok', 'message', 'errorCode', 'hint', 'count', 'keys'],
  additionalProperties: false,
}

function toToolItem(item) {
  return {
    id: item.id,
    name: item.name,
    maskedKey: item.maskedKey,
    statusLabel: item.statusLabel,
    unlimitedQuota: item.unlimitedQuota,
    remainQuota: item.remainQuota,
    createdTime: item.createdTime,
    expiredTime: item.expiredTime,
    group: item.group,
  }
}

function renderTool(_args, value) {
  const lines = []
  if (!value.ok) {
    lines.push('[Q AI 密钥] 读取失败：' + (value.message || '未知错误') + (value.errorCode ? '（' + value.errorCode + '）' : ''))
    return [{ type: 'text', text: lines.join('\n') }]
  }
  lines.push('[Q AI 密钥] ' + (value.message || '共 ' + value.count + ' 个 API 密钥。'))
  if (!value.keys.length) lines.push('当前账户还没有 API 密钥。')
  for (const item of value.keys) {
    const quota = item.unlimitedQuota ? '无限额度' : '剩余额度 ' + item.remainQuota
    const created = item.createdTime > 0 ? new Date(item.createdTime * 1000).toISOString().slice(0, 10) : '未知'
    lines.push('- ' + (item.name || '(未命名)') + ' | ' + (item.maskedKey || '(无脱敏密钥)') + ' | ' + item.statusLabel + ' | ' + quota + ' | 创建于 ' + created)
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

export function createKeysFeature({ client, tokenStore, siteStatus, logger }) {
  async function requireToken() {
    const token = await tokenStore.resolve()
    if (!token) {
      throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在本页填写在 Q AI 网站「安全 → 访问令牌」创建的 nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
    }
    return token
  }

  async function listTokens(token, { pageSize = 100 } = {}) {
    const size = Math.min(100, Math.max(1, Number(pageSize) || 100))
    const r = await client.call('/api/token/?p=0&size=' + size, { token, stage: 'keys-list' })
    const payload = r.data && r.data.data
    let rawItems = []
    if (Array.isArray(payload)) rawItems = payload
    else if (payload && Array.isArray(payload.items)) rawItems = payload.items
    else if (payload && Array.isArray(payload.data)) rawItems = payload.data
    const total = payload && Number.isFinite(Number(payload.total)) ? Number(payload.total) : rawItems.length
    return { total: Math.max(0, total), items: rawItems.filter((x) => x && typeof x === 'object').map(mapToken) }
  }

  async function listForUi() {
    const token = await requireToken()
    const result = await listTokens(token)
    return { total: result.total, items: result.items }
  }

  async function createKey(input = {}) {
    const name = validateName(input.name)
    const unlimited = input.unlimitedQuota !== false
    let remainQuota = 0
    if (!unlimited) {
      const yuan = Number(input.quotaYuan)
      if (!Number.isFinite(yuan) || yuan < 0) {
        throw new QaiError('BAD_REQUEST', '额度必须是不小于 0 的数字（单位：元）。', { httpStatus: 400 })
      }
      if (yuan > 1000000) {
        throw new QaiError('BAD_REQUEST', '额度太大了，请填写合理的金额（单位：元）。', { httpStatus: 400 })
      }
      const site = await siteStatus.get().catch(() => null)
      const perUnit = Number(site && site.quotaPerUnit)
      const rate = Number(site && (site.usdExchangeRate || site.price))
      if (!(perUnit > 0) || !(rate > 0)) {
        throw new QaiError('RATE_UNAVAILABLE', '暂时读不到站点汇率，无法按金额设置额度。请稍后重试，或勾选「无限额度」。', { httpStatus: 502 })
      }
      remainQuota = Math.max(0, Math.round((yuan / rate) * perUnit))
    }
    const token = await requireToken()

    let beforeIds = new Set()
    try {
      const before = await listTokens(token, { pageSize: 100 })
      beforeIds = new Set(before.items.map((item) => item.id))
    } catch (err) {
      // 只有认证/权限类错误才终止；列表暂时失败不阻止新建。
      if (err instanceof QaiError && (err.code === 'TOKEN_EXPIRED' || err.code === 'TOKEN_INVALID' || err.code === 'SCOPE_DENIED' || err.code === 'NO_TOKEN')) throw err
      logger.warn('keys list before create failed: ' + (err && err.code ? err.code : 'error'))
    }

    const body = {
      name,
      remain_quota: remainQuota,
      expired_time: -1,
      unlimited_quota: unlimited,
      model_limits_enabled: false,
      model_limits: '',
      allow_ips: '',
      allow_user_quota_query: true,
      group: '',
      cross_group_retry: false,
    }
    const r = await client.call('/api/token/', { method: 'POST', body, token, stage: 'keys-create' })
    const oneTimeKey = extractOneTimeKey(r.data)
    const createdId = extractCreatedId(r.data)

    let after = null
    try {
      after = await listTokens(token, { pageSize: 100 })
    } catch (err) {
      logger.warn('keys list after create failed: ' + (err && err.code ? err.code : 'error'))
    }
    let created = null
    if (after) {
      if (createdId) created = after.items.find((item) => item.id === createdId) || null
      if (!created) created = after.items.find((item) => !beforeIds.has(item.id)) || null
      if (!created) created = after.items.filter((item) => item.name === name).sort((a, b) => b.id - a.id)[0] || null
    }
    const id = created ? created.id : (createdId || null)
    const maskedKey = created ? created.maskedKey : ''

    if (oneTimeKey) {
      return {
        created: true,
        id,
        name,
        maskedKey,
        oneTimeKey,
        oneTimeKeyAvailable: true,
        message: '密钥已创建。完整密钥只显示这一次，请立即复制并妥善保存。',
        item: created || null,
      }
    }
    return {
      created: true,
      id,
      name,
      maskedKey,
      oneTimeKey: '',
      oneTimeKeyAvailable: false,
      message: '密钥已创建，但站点当前版本没有在新建时返回完整密钥。请打开 Q AI 网站「API 密钥」页面复制完整密钥；本插件没有申请 api_key:reveal 权限，不会读取完整密钥。',
      item: created || null,
    }
  }

  async function removeKey(idInput) {
    const id = Number(idInput)
    if (!Number.isInteger(id) || id <= 0) {
      throw new QaiError('BAD_REQUEST', '密钥编号不正确。', { httpStatus: 400 })
    }
    const token = await requireToken()
    await client.call('/api/token/' + id, { method: 'DELETE', token, stage: 'keys-delete' })
    return { deleted: true, id }
  }

  async function runTool(args) {
    const value = { ok: false, message: '', errorCode: '', hint: '', count: 0, keys: [] }
    try {
      const action = args && args.action
      if (action !== 'list') {
        throw new QaiError('BAD_REQUEST', '只支持 action=list。新建或删除 API 密钥请在 DSH 设置页「Q AI 密钥」中操作。', { httpStatus: 400 })
      }
      const result = await listForUi()
      value.ok = true
      value.count = result.total
      value.keys = result.items.map(toToolItem)
      value.message = '共 ' + result.total + ' 个 API 密钥。'
      return value
    } catch (err) {
      const mapped = normalizeErr(err, '读取 API 密钥失败，请稍后重试。')
      value.errorCode = mapped.code
      value.message = mapped.message
      value.hint = mapped.hint || ''
      return value
    }
  }

  const tool = {
    name: TOOL_NAME,
    description: '列出当前 Q AI 账户的 API 密钥概况（名称、脱敏后的密钥、状态、额度、创建时间）。只读：不显示完整密钥，不新建、不删除密钥，也不返回访问令牌。用户想新建或删除密钥时，请引导用户打开 DSH 设置页的「Q AI 密钥」页面操作（完整密钥只会在设置页新建时展示一次）。当用户问「我有哪些 API 密钥 / 查一下我的密钥」时调用。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list'], description: 'list：列出 API 密钥概况（脱敏）。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: { schema: OUTPUT_SCHEMA, render: renderTool },
    execute: runTool,
  }

  async function probe(token) {
    try {
      await listTokens(token, { pageSize: 1 })
      return [{ feature: 'keys', label: 'API 密钥', ok: true, required: true, code: '', message: '' }]
    } catch (err) {
      const mapped = normalizeErr(err, '密钥接口验证失败。')
      return [{ feature: 'keys', label: 'API 密钥', ok: false, required: true, code: mapped.code, message: mapped.message }]
    }
  }

  const routes = [
    { method: 'GET', pattern: /^\/keys$/, handler: async () => listForUi() },
    { method: 'POST', pattern: /^\/keys$/, handler: async ({ body }) => createKey(body || {}) },
    { method: 'DELETE', pattern: /^\/keys\/([^/]+)$/, handler: async ({ params }) => removeKey(params[0]) },
  ]

  return { id: 'keys', handlers: routes, tool, probe }
}
