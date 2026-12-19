// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 插件配置归一化与 baseUrl 安全校验。
//
// 客户默认只连 Q AI 主入口；只有显式配置成回环地址时才允许 http，
// 用于自动化测试/本地 mock 联调（不会把任意第三方 URL 当代理目标）。

import { DEFAULT_BASE_URL, OFFICIAL_ORIGIN } from './constants.js'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export function normalizeBaseUrl(input, pkgName = 'dsh-qai') {
  const raw = input === undefined || input === null || input === '' ? DEFAULT_BASE_URL : String(input).trim()
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error(pkgName + ': baseUrl 不是合法的网址')
  }
  if (url.username || url.password) throw new Error(pkgName + ': baseUrl 不能包含账号或密码')
  if (url.search || url.hash) throw new Error(pkgName + ': baseUrl 不能包含查询参数或片段')
  if (url.pathname && url.pathname !== '/') throw new Error(pkgName + ': baseUrl 只能是站点根地址，不能带路径')
  const isLoopback = LOOPBACK_HOSTS.has(url.hostname)
  if (url.protocol === 'https:') {
    if (!isLoopback && url.origin !== OFFICIAL_ORIGIN) {
      throw new Error(pkgName + ': baseUrl 只允许 Q AI 官方地址 ' + OFFICIAL_ORIGIN)
    }
    return url.origin
  }
  if (url.protocol === 'http:') {
    if (!isLoopback) {
      throw new Error(pkgName + ': baseUrl 必须使用 https（只有本机测试才允许 http://127.0.0.1 或 http://localhost）')
    }
    return url.origin
  }
  throw new Error(pkgName + ': baseUrl 必须使用 https（本机测试可用 http://127.0.0.1）')
}

export function normalizeConfig(raw, pkg) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const timeout = Number(input.timeoutMs)
  return {
    enabled: input.enabled !== false,
    baseUrl: normalizeBaseUrl(input.baseUrl, pkg && pkg.name ? pkg.name : 'dsh-qai'),
    timeoutMs: Number.isFinite(timeout) && timeout >= 1000 ? Math.min(Math.round(timeout), 60000) : 15000,
  }
}
