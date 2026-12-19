// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// Q AI 小助手 DSH 插件 —— 固定常量。
//
// 插件只连接 Q AI 主入口；baseUrl 默认固定为官方地址，只有显式配置成
// 127.0.0.1 / localhost 时才允许用于本机 mock 联调（见 config.js）。

export const SITE_URL = 'https://api.helloltq.dpdns.org:3002'
export const DEFAULT_BASE_URL = SITE_URL
export const OFFICIAL_ORIGIN = SITE_URL
export const SECURITY_URL = SITE_URL + '/security'

// Q AI 访问令牌（PAT）前缀；由站点 /security 页面创建。
export const TOKEN_PREFIX = 'nap_'
export const TOKEN_RE = /^nap_[A-Za-z0-9_-]{20,120}$/

// 运行期只允许访问这些路径（全部相对 baseUrl），不会做任意 URL 代理。
export const UPSTREAM_PATHS = Object.freeze({
  status: '/api/status',
  announcements: '/api/announcements',
  self: '/api/user/self',
  checkin: '/api/user/checkin',
  tokens: '/api/token/',
  tokenById: (id) => `/api/token/${id}`,
})
