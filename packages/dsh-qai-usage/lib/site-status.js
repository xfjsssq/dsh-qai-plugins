// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 公开的站点状态（GET /api/status，匿名请求，绝不带令牌）。
// 只取插件需要的白名单字段；缓存 1 小时；请求失败时由调用方降级处理。

const STATUS_TTL_MS = 60 * 60 * 1000

export function createSiteStatus(client, logger) {
  let cache = null
  let inflight = null

  async function get({ force = false } = {}) {
    if (!force && cache && Date.now() - cache.at < STATUS_TTL_MS) return cache.value
    if (inflight) return inflight
    const p = (async () => {
      const r = await client.call('/api/status', { auth: false, stage: 'site-status' })
      const d = r.data && r.data.data && typeof r.data.data === 'object' ? r.data.data : {}
      const value = {
        systemName: typeof d.system_name === 'string' ? d.system_name.slice(0, 80) : '',
        checkinEnabled: d.checkin_enabled !== false,
        announcementsEnabled: d.announcements_enabled !== false,
        turnstileCheck: d.turnstile_check === true,
        quotaPerUnit: Number(d.quota_per_unit) || 0,
        price: Number(d.price) || 0,
        usdExchangeRate: Number(d.usd_exchange_rate) || 0,
        quotaDisplayType: typeof d.quota_display_type === 'string' ? d.quota_display_type.slice(0, 16) : '',
      }
      cache = { at: Date.now(), value }
      return value
    })().catch((err) => {
      if (logger) logger.warn('site status unavailable: ' + (err && err.code ? err.code : 'error'))
      throw err
    }).finally(() => {
      if (inflight === p) inflight = null
    })
    inflight = p
    return p
  }

  return { get }
}
