// 测试辅助：FakeCordis 上下文、路由调用器、令牌与包加载工具。
// 仅测试使用；这里的令牌全部是运行时拼出来的合成测试令牌，不是真实令牌。

import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PACKAGES } from '../tools/package-meta.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
export const repoRoot = path.resolve(here, '..')

export function mkToken(label) {
  const clean = String(label).replace(/[^A-Za-z0-9]/g, '')
  const body = (clean + 'TestToken0123456789abcdefghijklmnopqrstuvwxyz').slice(0, 32)
  return 'nap_' + body
}

export const OWNER_PEER = { principal: { kind: 'owner' } }
export const GUEST_PEER = { principal: { kind: 'guest' } }

export function createFakeCtx() {
  const logs = []
  const refs = new Map()
  const disposers = []
  const routes = []
  const toolMap = new Map()
  let disposeCount = 0

  const credentials = {
    resolve(ref) {
      if (!refs.has(ref)) return undefined
      return { value: refs.get(ref), source: 'file' }
    },
    async describe(ref) {
      if (!refs.has(ref)) return { configured: false, writable: true }
      const value = refs.get(ref)
      const masked = value.length > 12 ? value.slice(0, 8) + '…' + value.slice(-4) : '****'
      return { configured: true, source: 'file', writable: true, masked }
    },
    async set(ref, value) {
      if (typeof value !== 'string' || !value) throw new Error('empty credential')
      refs.set(ref, value)
    },
    async unset(ref) {
      refs.delete(ref)
    },
  }

  const logger = {
    info: (m) => logs.push('[info] ' + String(m)),
    warn: (m) => logs.push('[warn] ' + String(m)),
    error: (m) => logs.push('[error] ' + String(m)),
  }

  // 让 ctx.tools 同时具备 Map 的读取接口（get/keys/size）与插件需要的 register/getAll。
  const tools = Object.assign(toolMap, {
    register(definition) {
      if (toolMap.has(definition.name)) throw new Error('tool "' + definition.name + '" is already registered')
      toolMap.set(definition.name, definition)
      let active = true
      const dispose = () => {
        if (!active) return
        active = false
        if (toolMap.get(definition.name) === definition) toolMap.delete(definition.name)
      }
      disposers.push(dispose)
      return dispose
    },
    getAll() {
      return Array.from(toolMap.values())
    },
  })

  const ctx = {
    logs,
    refs,
    routes,
    tools,
    credentials,
    logger,
    get(name) {
      if (name === 'credentials') return credentials
      return undefined
    },
    webServer: {
      register(route) {
        routes.push(route)
        let active = true
        const dispose = () => {
          if (!active) return
          active = false
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
        disposers.push(dispose)
        return dispose
      },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    disposeAll() {
      disposeCount += 1
      for (const dispose of disposers.slice().reverse()) {
        try { dispose() } catch { /* ignore */ }
      }
      disposers.length = 0
    },
    get disposeCount() { return disposeCount },
  }
  return ctx
}

function makeReq(method, url, headers, bodyText) {
  const req = Readable.from(bodyText === undefined ? [] : [Buffer.from(bodyText)])
  req.method = method
  req.url = url
  req.headers = headers || {}
  return req
}

function makeRes() {
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = null
  res.chunks = []
  res.writableEnded = false
  res.writeHead = (status, headers) => {
    res.statusCode = status
    res.headers = headers || null
    return res
  }
  res.end = (chunk) => {
    if (chunk !== undefined) res.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    res.writableEnded = true
    res.emit('finish')
    return res
  }
  res.text = () => Buffer.concat(res.chunks).toString('utf8')
  res.json = () => JSON.parse(res.text())
  return res
}

/**
 * 通过插件注册的 prefix 路由发起一次“浏览器同源请求”。
 * 返回 { status, headers, body, text, rawText }。
 */
export async function callRoute(ctx, method, urlPath, options = {}) {
  const route = ctx.routes.find((r) => {
    if (r.kind === 'prefix') return urlPath === r.path || urlPath.startsWith(r.path + '/') || urlPath.startsWith(r.path + '?')
    return urlPath.split('?')[0] === r.path
  })
  if (!route) throw new Error('no route matches ' + urlPath)
  const headers = { ...(options.headers || {}) }
  const upper = method.toUpperCase()
  let bodyText
  if (options.rawBody !== undefined) {
    bodyText = options.rawBody
  } else if (options.json !== undefined) {
    bodyText = JSON.stringify(options.json)
    if (!('content-type' in headers) && !('Content-Type' in headers)) headers['content-type'] = 'application/json'
  } else if (upper === 'POST' || upper === 'PUT' || upper === 'PATCH') {
    bodyText = '{}'
    if (!('content-type' in headers) && !('Content-Type' in headers)) headers['content-type'] = 'application/json'
  }
  if (upper === 'DELETE' && !('content-type' in headers) && !('Content-Type' in headers) && options.omitContentType !== true && options.json === undefined) {
    headers['content-type'] = 'application/json'
  }
  if (options.omitContentType) {
    delete headers['content-type']
    delete headers['Content-Type']
  }
  const req = makeReq(upper, urlPath, headers, bodyText)
  const res = makeRes()
  const peer = options.peer === null ? undefined : (options.peer || OWNER_PEER)
  await route.handler(req, res, peer)
  let parsed = null
  try { parsed = res.text() ? JSON.parse(res.text()) : null } catch { parsed = null }
  return { status: res.statusCode, headers: res.headers, body: parsed, text: res.text(), route }
}

export async function callPlugin(ctx, pkgName, method, subPath, options = {}) {
  const pkg = PACKAGES.find((p) => p.name === pkgName)
  if (!pkg) throw new Error('unknown package ' + pkgName)
  const prefix = options.prefix === false ? '' : pkg.apiPrefix
  const urlPath = prefix + (subPath.startsWith('/') ? subPath : '/' + subPath)
  return callRoute(ctx, method, urlPath, options)
}

const moduleCache = new Map()
export async function loadPackageModule(pkgName) {
  if (!moduleCache.has(pkgName)) {
    const file = path.join(repoRoot, 'packages', pkgName, 'index.js')
    moduleCache.set(pkgName, await import(pathToFileURL(file).href))
  }
  return moduleCache.get(pkgName)
}

/** 创建一个装载了指定包的 FakeCtx，并注册到 mock 站点。 */
export async function mountPackage(pkgName, mock, config = {}) {
  const mod = await loadPackageModule(pkgName)
  const ctx = createFakeCtx()
  mod.apply(ctx, { baseUrl: mock.url, timeoutMs: 3000, ...config })
  return { ctx, mod }
}

export function countRequests(mock, method, pathStartsWith) {
  return mock.state.requests.filter((r) => (!method || r.method === method) && (!pathStartsWith || r.path.split('?')[0].startsWith(pathStartsWith) || r.path.startsWith(pathStartsWith))).length
}

export function todayShanghai() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })
  const parts = fmt.formatToParts(new Date())
  const pick = (t) => parts.find((p) => p.type === t).value
  return { date: pick('year') + '-' + pick('month') + '-' + pick('day'), month: pick('year') + '-' + pick('month') }
}
