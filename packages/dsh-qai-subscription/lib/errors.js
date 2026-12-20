// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 统一错误类型、人话错误映射、脱敏工具。
//
// 约定：
//  - 所有面向用户的错误都是 QaiError，message 是中文人话，不包含令牌/密钥。
//  - 上游原始错误信息只用于内部判断（upstreamMessage），返回给前端前必须脱敏、截断。
//  - 永远不要把任何 nap_ 令牌、sk- 密钥或 Authorization 头写进日志/工具输出/响应。

import { SITE_URL, SECURITY_URL, TOKEN_RE, TOKEN_PREFIX } from './constants.js'

export class QaiError extends Error {
  constructor(code, message, options = {}) {
    super(message)
    this.name = 'QaiError'
    this.code = code
    this.httpStatus = Number.isInteger(options.httpStatus) ? options.httpStatus : 502
    this.hint = options.hint || ''
    this.requiredScope = options.requiredScope || ''
    this.upstreamMessage = options.upstreamMessage || ''
  }
}

const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bnap_[A-Za-z0-9_-]{6,}/g,
  /\bsk-[A-Za-z0-9_-]{6,}/g,
]

/** 去掉字符串里的令牌/密钥样式片段、控制字符，并截断长度。 */
export function redactText(input, token) {
  let text = input === undefined || input === null ? '' : String(input)
  if (typeof token === 'string' && token.length >= 6) text = text.split(token).join('[已隐藏]')
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[已隐藏]')
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
  text = text.replace(/\s+/g, ' ').trim()
  return text.slice(0, 300)
}

export function maskToken(token) {
  const value = String(token || '')
  if (value.length <= 8) return '********'
  return value.slice(0, 8) + '…' + value.slice(-4)
}

export function isAlreadyCheckedInMessage(text) {
  return /already checked in today/i.test(String(text || ''))
}

export function normalizeErr(err, fallbackMessage = '操作失败，请稍后重试。') {
  if (err instanceof QaiError) return err
  return new QaiError('INTERNAL', fallbackMessage, { httpStatus: 500 })
}

/**
 * 校验客户粘贴的访问令牌格式；返回去掉首尾空白后的令牌。
 * 只接受 nap_ 前缀；明确拒绝 sk- 模型密钥、密码和其他内容。
 */
export function validateTokenFormat(input) {
  if (typeof input !== 'string') {
    throw new QaiError('BAD_TOKEN_FORMAT', '请粘贴 Q AI 访问令牌（以 ' + TOKEN_PREFIX + ' 开头，在 Q AI 网站「安全 → 访问令牌」创建）。', { httpStatus: 400, hint: SECURITY_URL })
  }
  let value = input.trim()
  if (/^bearer\s+/i.test(value)) value = value.replace(/^bearer\s+/i, '').trim()
  if (!value) {
    throw new QaiError('BAD_TOKEN_FORMAT', '请粘贴 Q AI 访问令牌（以 ' + TOKEN_PREFIX + ' 开头，在 Q AI 网站「安全 → 访问令牌」创建）。', { httpStatus: 400, hint: SECURITY_URL })
  }
  if (/^sk-/i.test(value)) {
    throw new QaiError('BAD_TOKEN_FORMAT', '这是模型 API 密钥（sk- 开头），不是访问令牌。请到 Q AI 网站「安全 → 访问令牌」创建一个以 ' + TOKEN_PREFIX + ' 开头的访问令牌。', { httpStatus: 400, hint: SECURITY_URL })
  }
  if (/\s/.test(value)) {
    throw new QaiError('BAD_TOKEN_FORMAT', '令牌里不应该有空格或换行，请重新复制完整的访问令牌。', { httpStatus: 400, hint: SECURITY_URL })
  }
  if (value.length > 130 || !TOKEN_RE.test(value)) {
    throw new QaiError('BAD_TOKEN_FORMAT', '令牌格式不对：应为 ' + TOKEN_PREFIX + ' 开头的访问令牌（在 Q AI 网站「安全 → 访问令牌」创建）。不要填写站点密码、模型 API 密钥或管理员令牌。', { httpStatus: 400, hint: SECURITY_URL })
  }
  return value
}

function extractScope(text) {
  const source = String(text || '')
  const match = /lacks the required permission:\s*([A-Za-z0-9_:.-]+)/i.exec(source)
    || /required permission[：:]\s*([A-Za-z0-9_:.-]+)/i.exec(source)
    || /缺少(?:的)?权限[：:\s]*([A-Za-z0-9_:.-]+)/.exec(source)
  return match ? match[1] : ''
}

/**
 * 把上游 HTTP 状态/业务错误映射成人话 QaiError。
 * @param {{status?:number, code?:string, message?:string, stage?:string, token?:string}} input
 */
export function mapUpstreamError(input = {}) {
  const status = Number(input.status) || 0
  const stage = String(input.stage || '')
  const rawMessage = redactText(input.message || '', input.token)
  const sourceCode = String(input.code || '')
  const rawAll = String(input.code || '') + ' ' + String(input.message || '')
  const tokenCodeMatch = /(?:ACCESS_TOKEN|AUTH)_[A-Z_]+/.exec(rawAll)
  const upCode = /^[A-Z0-9_]+$/.test(sourceCode) ? sourceCode : (tokenCodeMatch ? tokenCodeMatch[0] : '')
  const scope = extractScope(rawAll)
  const upper = rawMessage.toLowerCase()
  const upstreamMessage = rawMessage

  // ---- 401：令牌无效 / 过期 / 已撤销 / 旧令牌 ----
  if (status === 401 || upCode === 'ACCESS_TOKEN_EXPIRED' || upCode === 'ACCESS_TOKEN_LEGACY_RETIRED' || upCode === 'AUTH_SESSION_REVOKED' || upCode === 'AUTH_UNAUTHORIZED' || upCode === 'AUTH_TOKEN_EXPIRED') {
    if (upCode === 'ACCESS_TOKEN_EXPIRED' || /expired/.test(upper)) {
      return new QaiError('TOKEN_EXPIRED', '访问令牌已过期。请到 Q AI 网站「安全 → 访问令牌」重新生成一个，再粘贴到这里。', { httpStatus: 401, hint: SECURITY_URL, upstreamMessage })
    }
    if (upCode === 'ACCESS_TOKEN_LEGACY_RETIRED' || /legacy/.test(upper)) {
      return new QaiError('TOKEN_INVALID', '这个访问令牌是旧版令牌，已经停用。请到 Q AI 网站「安全 → 访问令牌」重新创建一个以 ' + TOKEN_PREFIX + ' 开头的令牌。', { httpStatus: 401, hint: SECURITY_URL, upstreamMessage })
    }
    return new QaiError('TOKEN_INVALID', '访问令牌无效或已被撤销。请到 Q AI 网站「安全 → 访问令牌」检查，必要时重新生成一个。', { httpStatus: 401, hint: SECURITY_URL, upstreamMessage })
  }

  // ---- 403：权限不够 / 路由未声明 ----
  if (status === 403 || upCode === 'ACCESS_TOKEN_SCOPE_DENIED' || upCode === 'ACCESS_TOKEN_ROUTE_UNDECLARED') {
    if (upCode === 'ACCESS_TOKEN_ROUTE_UNDECLARED' || /not declared|undeclared/i.test(rawMessage)) {
      return new QaiError('SCOPE_DENIED', '站点当前版本还没有开放这项操作需要的访问令牌权限。请稍后再试，或联系站点管理员。', { httpStatus: 403, hint: SECURITY_URL, upstreamMessage })
    }
    if (scope) {
      return new QaiError('SCOPE_DENIED', '访问令牌权限不够：缺少 ' + scope + '。请到 Q AI 网站「安全 → 访问令牌」编辑或重新创建令牌，勾选所需权限。', { httpStatus: 403, hint: SECURITY_URL, requiredScope: scope, upstreamMessage })
    }
    return new QaiError('SCOPE_DENIED', '访问令牌权限不够。请到 Q AI 网站「安全 → 访问令牌」检查，并勾选这个功能需要的权限。', { httpStatus: 403, hint: SECURITY_URL, upstreamMessage })
  }

  // ---- 业务错误（站点通常返回 HTTP 200 + success:false） ----
  if (/already checked in today/.test(upper)) {
    return new QaiError('ALREADY_CHECKED_IN', '今天已经签到过了，无需重复签到。', { httpStatus: 200, upstreamMessage })
  }
  if (/check-?in feature is not enabled/.test(upper) || /checkin.*not.*enabled/.test(upper)) {
    return new QaiError('CHECKIN_DISABLED', '站点暂时没有开启签到功能。', { httpStatus: 400, upstreamMessage })
  }
  if (/turnstile/.test(upper)) {
    return new QaiError('TURNSTILE_REQUIRED', '站点当前开启了人机验证，插件不能代为完成。请打开 Q AI 网站首页手动签到。', { httpStatus: 400, hint: SITE_URL, upstreamMessage })
  }
  if (stage === 'checkin' && (/签到失败/.test(rawMessage) || /check-?in failed/.test(upper))) {
    return new QaiError('CHECKIN_FAILED', '签到没有成功（可能刚刚已经签到过，或站点正忙）。请先刷新今日状态，再决定是否重试。', { httpStatus: 502, upstreamMessage })
  }
  if (/not found|record not found|不存在/.test(upper)) {
    return new QaiError('NOT_FOUND', '没有找到对应的数据，可能已经被删除或不存在。', { httpStatus: 404, upstreamMessage })
  }
  if (/maximum number of tokens reached/.test(upper)) {
    return new QaiError('KEY_LIMIT_REACHED', 'API 密钥数量已经达到站点上限。请先删除不用的密钥，再新建。', { httpStatus: 400, upstreamMessage })
  }
  if (/token name is too long/.test(upper)) {
    return new QaiError('BAD_REQUEST', '密钥名称太长了，最多 50 个字符。', { httpStatus: 400, upstreamMessage })
  }
  if (/quota value exceeds valid range|quota value cannot be negative/.test(upper)) {
    return new QaiError('BAD_REQUEST', '额度数值超出允许范围，请调整后重试。', { httpStatus: 400, upstreamMessage })
  }

  if (status === 404) {
    return new QaiError('NOT_FOUND', '没有找到对应的数据，可能已经被删除或不存在。', { httpStatus: 404, upstreamMessage })
  }
  if (status === 429) {
    return new QaiError('RATE_LIMITED', '操作太频繁了，请等一两分钟再试。', { httpStatus: 429, upstreamMessage })
  }
  if (status === 413) {
    return new QaiError('UPSTREAM_ERROR', '请求内容太大了，站点拒绝了本次请求。', { httpStatus: 502, upstreamMessage })
  }
  if (status >= 500) {
    return new QaiError('UPSTREAM_ERROR', 'Q AI 站点暂时繁忙（HTTP ' + status + '），请稍后重试。', { httpStatus: 502, upstreamMessage })
  }
  if (status === 0) {
    return new QaiError('UPSTREAM_ERROR', 'Q AI 站点返回了无法识别的响应，请稍后重试。', { httpStatus: 502, upstreamMessage })
  }
  const detail = rawMessage && !/^HTTP \d+$/.test(rawMessage) ? '：' + rawMessage : ''
  return new QaiError('UPSTREAM_ERROR', 'Q AI 站点返回了错误（HTTP ' + status + '）' + detail, { httpStatus: 502, upstreamMessage })
}
