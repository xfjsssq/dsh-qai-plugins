// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// Q AI 上游 HTTP 客户端（零依赖，使用 Node 内置 fetch / AbortSignal）。
//
// 安全约束：
//  - 只拼接调用方传入的固定相对路径（各 feature 模块里写死的 /api/...）。
//  - 不允许跟随重定向（redirect:'error'），避免被带到其他主机。
//  - 抛出的错误全部经过 mapUpstreamError 脱敏，不包含令牌。
//  - 匿名请求（auth:false）绝不带 Authorization 头。

import { QaiError, mapUpstreamError } from './errors.js'
import { SECURITY_URL } from './constants.js'

/**
 * 发起一次上游请求。
 * @param {object} options
 * @param {string} options.baseUrl 站点根地址（已通过 normalizeBaseUrl 校验）
 * @param {string} options.path 以 / 开头的固定相对路径
 * @param {string} [options.method]
 * @param {boolean} [options.auth]
 * @param {string} [options.token]
 * @param {unknown} [options.body]
 * @param {string} [options.etag]
 * @param {number} [options.timeoutMs]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {AbortSignal} [options.signal]
 * @param {string} [options.stage]
 */
export async function qaiRequest(options) {
  const {
    baseUrl,
    path,
    method = 'GET',
    auth = false,
    token,
    body,
    etag,
    timeoutMs = 15000,
    fetchImpl = globalThis.fetch,
    signal,
    stage = '',
  } = options || {}

  if (typeof fetchImpl !== 'function') {
    throw new QaiError('FETCH_UNAVAILABLE', '当前 DSH 运行环境不支持网络请求（缺少 fetch）。请确认 DSH 版本为 0.3.0-rc.4 或更新。', { httpStatus: 500 })
  }
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new QaiError('INTERNAL', '插件内部请求路径不合法。', { httpStatus: 500 })
  }
  if (auth && !token) {
    throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在插件页面填写在 Q AI 网站「安全 → 访问令牌」创建的 ' + 'nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
  }

  const headers = { Accept: 'application/json' }
  if (auth) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (etag) headers['If-None-Match'] = etag

  let lastSignal
  let timeoutSignal
  try {
    timeoutSignal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
  } catch {
    timeoutSignal = undefined
  }
  if (timeoutSignal && signal) {
    try {
      lastSignal = typeof AbortSignal.any === 'function' ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal
    } catch {
      lastSignal = timeoutSignal
    }
  } else {
    lastSignal = timeoutSignal || signal
  }

  let response
  try {
    response = await fetchImpl(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: lastSignal,
      redirect: 'error',
    })
  } catch (err) {
    if (signal && signal.aborted) {
      throw new QaiError('ABORTED', '操作已取消。', { httpStatus: 499 })
    }
    const name = err && err.name
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new QaiError('TIMEOUT', '连接 Q AI 站点超时了，请检查网络后重试。', { httpStatus: 504 })
    }
    throw new QaiError('NETWORK', '连接不上 Q AI 站点，请检查网络或代理设置后重试。', { httpStatus: 502 })
  }

  const responseEtag = response.headers && typeof response.headers.get === 'function'
    ? (response.headers.get('etag') || etag)
    : etag

  if (response.status === 304) {
    return { notModified: true, etag: responseEtag, status: 304, data: null }
  }

  let text = ''
  try {
    text = await response.text()
  } catch {
    throw new QaiError('NETWORK', '读取 Q AI 站点响应时网络中断，请稍后重试。', { httpStatus: 502 })
  }

  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  const failed = !response.ok || (data !== null && typeof data === 'object' && data.success === false)
  if (failed) {
    const message = data && typeof data.message === 'string' ? data.message : (data === null ? 'HTTP ' + response.status : '')
    throw mapUpstreamError({
      status: response.status,
      code: data && typeof data.code === 'string' ? data.code : '',
      message,
      stage,
      token,
    })
  }
  if (data === null || typeof data !== 'object') {
    throw new QaiError('BAD_RESPONSE', 'Q AI 站点返回了无法识别的内容，请稍后重试或联系站点管理员。', { httpStatus: 502 })
  }
  return { data, etag: responseEtag, status: response.status, notModified: false }
}

/**
 * 带上“令牌解析”的客户端：调用方只写路径和选项。
 */
export function createQaiClient({ baseUrl, timeoutMs, tokenStore, fetchImpl }) {
  async function call(path, options = {}) {
    const opts = { ...options }
    if (opts.auth === false) {
      delete opts.token
      opts.auth = false
    } else {
      let token = opts.token
      if (token === undefined) {
        if (!tokenStore) {
          throw new QaiError('NO_TOKEN', '当前插件不需要或无法读取访问令牌。', { httpStatus: 400 })
        }
        token = await tokenStore.resolve()
      }
      if (!token) {
        throw new QaiError('NO_TOKEN', '还没有绑定 Q AI 访问令牌。请先在插件页面填写在 Q AI 网站「安全 → 访问令牌」创建的 nap_ 令牌。', { httpStatus: 400, hint: SECURITY_URL })
      }
      opts.token = token
      opts.auth = true
    }
    return qaiRequest({ baseUrl, timeoutMs, fetchImpl, path, ...opts })
  }
  return { call, baseUrl, timeoutMs }
}
