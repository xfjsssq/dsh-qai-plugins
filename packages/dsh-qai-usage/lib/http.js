// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 宿主侧 HTTP 路由公共工具。
//
//  - 每个插件只注册一个 prefix 路由（<apiPrefix>），auth: 'required'（依赖 DSH 0.3 的默认鉴权）。
//  - 仅允许 DSH owner（本机用户）访问；其他 Peer 一律 403。
//  - 写请求（POST/PUT/PATCH/DELETE）要求 Content-Type: application/json，限制请求体 16 KB。
//  - 统一 JSON 响应，Cache-Control: no-store，不返回 CORS 头，不回显请求头/令牌。

import { QaiError, redactText } from './errors.js'

export const BODY_LIMIT_BYTES = 16 * 1024

export function sendJson(res, status, payload) {
  if (res.writableEnded) return
  let text
  try {
    text = JSON.stringify(payload)
  } catch {
    text = JSON.stringify({ ok: false, code: 'INTERNAL', message: '插件内部出错了，请重启 DSH 后再试。' })
    status = 500
  }
  try {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    res.end(text)
  } catch {
    try {
      res.end()
    } catch {
      /* 连接已关闭 */
    }
  }
}

export function assertJsonContentType(req) {
  const header = req.headers && req.headers['content-type']
  const value = Array.isArray(header) ? header[0] : header
  if (typeof value !== 'string' || !value.toLowerCase().includes('application/json')) {
    throw new QaiError('JSON_REQUIRED', '请求格式不正确：写操作需要 Content-Type: application/json。', { httpStatus: 415 })
  }
}

export function readJsonBody(req, limit = BODY_LIMIT_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    let done = false
    const chunks = []
    const finish = (fn, value) => {
      if (done) return
      done = true
      fn(value)
    }
    req.on('data', (chunk) => {
      if (done) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > limit) {
        finish(reject, new QaiError('BODY_TOO_LARGE', '请求内容太大了（上限 16 KB）。', { httpStatus: 413 }))
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (done) return
      if (!chunks.length) {
        finish(resolve, {})
        return
      }
      let parsed
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        finish(reject, new QaiError('INVALID_JSON', '请求内容不是合法的 JSON。', { httpStatus: 400 }))
        return
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        finish(reject, new QaiError('INVALID_JSON', '请求内容必须是一个 JSON 对象。', { httpStatus: 400 }))
        return
      }
      finish(resolve, parsed)
    })
    req.on('error', () => finish(reject, new QaiError('BAD_REQUEST', '读取请求内容失败。', { httpStatus: 400 })))
    req.on('aborted', () => finish(reject, new QaiError('BAD_REQUEST', '请求已中断。', { httpStatus: 400 })))
  })
}

/**
 * 构造 prefix 路由的 handler。
 * 成功时返回 200 { ok:true, data }；失败时返回 { ok:false, code, message, hint? }。
 */
export function createRouteDispatcher({ apiPrefix, routes, logger, name }) {
  const prefix = apiPrefix
  function logLine(method, sub, status, code, started) {
    if (!logger) return
    const tail = code ? ' ' + code : ''
    logger.info(method + ' ' + sub + ' -> ' + status + tail + ' (' + (Date.now() - started) + 'ms)')
  }
  return async function dispatch(req, res, peer) {
    const started = Date.now()
    const method = String(req.method || 'GET').toUpperCase()
    let sub = '/'
    let query
    try {
      const parsed = new URL(String(req.url || '/'), 'http://127.0.0.1')
      const pathname = parsed.pathname
      query = parsed.searchParams
      sub = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname
      if (!sub) sub = '/'
      if (sub.length > 1 && sub.endsWith('/')) sub = sub.slice(0, -1)
    } catch {
      sendJson(res, 400, { ok: false, code: 'BAD_REQUEST', message: '请求地址不合法。' })
      return
    }

    if (!peer || !peer.principal || peer.principal.kind !== 'owner') {
      sendJson(res, 403, { ok: false, code: 'OWNER_ONLY', message: '仅限本机 DSH 用户访问。' })
      return
    }

    try {
      let matched = null
      let pathExists = false
      for (const route of routes) {
        const match = route.pattern.exec(sub)
        if (!match) continue
        pathExists = true
        if (route.method !== method) continue
        matched = { route, params: match.slice(1) }
        break
      }
      if (!matched) {
        if (pathExists) {
          sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', message: '不支持这个请求方法。' })
          logLine(method, sub, 405, 'METHOD_NOT_ALLOWED', started)
          return
        }
        sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '没有这个接口。' })
        logLine(method, sub, 404, 'NOT_FOUND', started)
        return
      }

      let body = {}
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        assertJsonContentType(req)
        body = await readJsonBody(req)
      } else if (method === 'DELETE') {
        // DELETE 没有请求体；仍要求 JSON Content-Type，配合同源凭据降低 CSRF 风险。
        assertJsonContentType(req)
      }

      const data = await matched.route.handler({ req, res, query, params: matched.params, body, peer })
      if (res.writableEnded) return
      sendJson(res, 200, { ok: true, data: data === undefined ? null : data })
      logLine(method, sub, 200, '', started)
    } catch (err) {
      if (err instanceof QaiError) {
        const payload = { ok: false, code: err.code, message: err.message }
        if (err.hint) payload.hint = err.hint
        sendJson(res, err.httpStatus || 502, payload)
        logLine(method, sub, err.httpStatus || 502, err.code, started)
        return
      }
      const detail = redactText(err && err.message ? err.message : String(err))
      if (logger) logger.error('[' + name + '] ' + method + ' ' + sub + ' -> INTERNAL ' + detail)
      sendJson(res, 500, { ok: false, code: 'INTERNAL', message: '插件内部出错了，请重启 DSH 后再试；如果仍然失败，请把 DSH 日志发给站点管理员。' })
    }
  }
}
