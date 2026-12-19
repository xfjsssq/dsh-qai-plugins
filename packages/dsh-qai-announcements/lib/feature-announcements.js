// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 公告版功能：只读公开公告（GET /api/announcements）。
//
// 安全边界：
//  - 永远匿名请求（auth:false），不携带任何访问令牌；因此不会合并个人公告、
//    不会写 seen_at、不会触发未声明路由告警，也不需要客户绑定令牌。
//  - 只保留白名单字段 { id, publishDate, type, content }；content 按纯文本下发，
//    客户端用 React 文本节点渲染，绝不当 HTML 注入。
//  - 内存缓存 10 分钟 + ETag/If-None-Match；刷新失败时保留旧缓存并标记 stale。

import { QaiError, normalizeErr } from './errors.js'

const CACHE_TTL_MS = 10 * 60 * 1000
const MAX_CONTENT_CHARS = 8000
const TOOL_CONTENT_CHARS = 600
const TOOL_NAME = 'qai_announcements'

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
}

/**
 * 把公告里常见的简单 HTML 转成可读纯文本：
 *  - 去掉 script/style 整段；<br>、</p>、</div>、</li>、</hN> 等转成换行；其余标签丢弃；
 *  - 再解码常见 HTML 实体（&amp; &lt; &gt; &quot; &#39; &nbsp; 及数字实体）。
 * 结果仍然只作为 React 文本节点渲染（绝不当 HTML 注入），因此即使有漏网标签也不会执行。
 */
export function htmlToPlainText(input) {
  let text = String(input === undefined || input === null ? '' : input)
  text = text.replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
  text = text.replace(/<\s*br\s*\/?\s*>/gi, '\n')
  text = text.replace(/<\s*li\b[^>]*>/gi, '• ')
  text = text.replace(/<\s*\/\s*(p|div|li|h[1-6]|tr|blockquote|section)\s*>/gi, '\n')
  text = text.replace(/<[^>]*>/g, '')
  text = text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, name) => {
    const key = name.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key)) return NAMED_ENTITIES[key]
    if (key.startsWith('#x')) {
      const code = parseInt(key.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (key.startsWith('#')) {
      const code = parseInt(key.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return match
  })
  text = text.replace(/\r\n?/g, '\n')
  text = text.split('\n').map((line) => line.replace(/[ \t]+$/g, '').replace(/^[ \t]+/g, '')).join('\n')
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  return text
}

function mapItems(payload) {
  const container = payload && payload.data && typeof payload.data === 'object' ? payload.data : {}
  const raw = Array.isArray(container.announcements) ? container.announcements : []
  const items = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const content = typeof entry.content === 'string'
      ? htmlToPlainText(entry.content.slice(0, MAX_CONTENT_CHARS)).slice(0, MAX_CONTENT_CHARS)
      : ''
    const rawType = typeof entry.type === 'string' ? entry.type.replace(/[^A-Za-z_-]/g, '').slice(0, 20) : ''
    items.push({
      id: entry.id === undefined || entry.id === null ? '' : String(entry.id).slice(0, 40),
      publishDate: typeof entry.publishDate === 'string' ? entry.publishDate.slice(0, 40) : '',
      type: rawType || 'default',
      content,
    })
  }
  return items
}

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    message: { type: 'string' },
    errorCode: { type: 'string' },
    hint: { type: 'string' },
    total: { type: 'integer' },
    stale: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          publishDate: { type: 'string' },
          type: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['id', 'publishDate', 'type', 'content'],
        additionalProperties: false,
      },
    },
  },
  required: ['ok', 'message', 'errorCode', 'hint', 'total', 'stale', 'items'],
  additionalProperties: false,
}

export function createAnnouncementsFeature({ client, logger }) {
  let cache = null // { etag, items, fetchedAt }
  let inflight = null

  async function load({ force = false } = {}) {
    const now = Date.now()
    if (!force && cache && now - cache.fetchedAt < CACHE_TTL_MS) {
      return { items: cache.items, fetchedAt: cache.fetchedAt, stale: false, count: cache.items.length }
    }
    if (inflight) return inflight
    const p = (async () => {
      try {
        const r = await client.call('/api/announcements', {
          auth: false,
          etag: cache ? cache.etag : undefined,
          stage: 'announcements',
        })
        if (r.notModified && cache) {
          cache.fetchedAt = Date.now()
          return { items: cache.items, fetchedAt: cache.fetchedAt, stale: false, count: cache.items.length }
        }
        const items = mapItems(r.data)
        cache = { etag: r.etag || undefined, items, fetchedAt: Date.now() }
        return { items, fetchedAt: cache.fetchedAt, stale: false, count: items.length }
      } catch (err) {
        const mapped = normalizeErr(err, '读取公告失败，请稍后重试。')
        if (cache) {
          logger.warn('announcements refresh failed, using stale cache: ' + mapped.code)
          return {
            items: cache.items,
            fetchedAt: cache.fetchedAt,
            stale: true,
            count: cache.items.length,
            warning: '刷新失败，当前显示的是上次缓存的内容：' + mapped.message,
          }
        }
        throw mapped
      }
    })().finally(() => {
      if (inflight === p) inflight = null
    })
    inflight = p
    return p
  }

  async function runTool(args) {
    const requested = args && Number.isInteger(args.limit) ? args.limit : 5
    const limit = Math.min(10, Math.max(1, requested))
    const value = {
      ok: false,
      message: '',
      errorCode: '',
      hint: '',
      total: 0,
      stale: false,
      items: [],
    }
    try {
      const result = await load()
      value.ok = true
      value.total = result.count
      value.stale = !!result.stale
      value.message = result.stale && result.warning ? result.warning : '共 ' + result.count + ' 条公告。'
      value.items = result.items.slice(0, limit).map((item) => ({
        id: item.id,
        publishDate: item.publishDate,
        type: item.type,
        content: item.content.slice(0, TOOL_CONTENT_CHARS),
      }))
      return value
    } catch (err) {
      const mapped = normalizeErr(err, '读取公告失败，请稍后重试。')
      value.errorCode = mapped.code
      value.message = mapped.message
      value.hint = mapped.hint || ''
      return value
    }
  }

  function renderTool(_args, value) {
    const lines = []
    if (!value.ok) {
      lines.push('[Q AI 公告] 读取失败：' + (value.message || '未知错误') + (value.errorCode ? '（' + value.errorCode + '）' : ''))
      return [{ type: 'text', text: lines.join('\n') }]
    }
    lines.push('[Q AI 公告] 共 ' + value.total + ' 条' + (value.items.length < value.total ? '，显示前 ' + value.items.length + ' 条' : '') + (value.stale ? '（缓存内容）' : ''))
    if (value.message && value.message !== '共 ' + value.total + ' 条公告。') lines.push(value.message)
    if (!value.items.length) lines.push('暂无公告。')
    for (const item of value.items) {
      lines.push('- [' + (item.publishDate || '日期未知') + '][' + (item.type || 'default') + '] ' + item.content)
    }
    return [{ type: 'text', text: lines.join('\n') }]
  }

  const tool = {
    name: TOOL_NAME,
    description: '读取 Q AI 站点公开公告（只读；不需要令牌；不会读取或修改个人已读状态）。当用户问「Q AI 有什么公告 / 最近有什么通知 / 看看站点公告」时调用。不返回任何令牌或个人账户信息。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: '最多返回几条公告，默认 5，范围 1-10。' },
      },
      additionalProperties: false,
    },
    output: { schema: OUTPUT_SCHEMA, render: renderTool },
    execute: runTool,
  }

  const routes = [
    {
      method: 'GET',
      pattern: /^\/announcements$/,
      handler: async ({ query }) => load({ force: query.get('refresh') === '1' }),
    },
  ]

  return { id: 'announcements', handlers: routes, tool }
}
