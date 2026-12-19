// 单元测试：错误映射、令牌格式、配置校验、额度换算、签到数据归一化、底层请求行为。

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  QaiError, validateTokenFormat, redactText, maskToken, mapUpstreamError, isAlreadyCheckedInMessage,
} from '../packages/dsh-qai-checkin/lib/errors.js'
import { normalizeBaseUrl, normalizeConfig } from '../packages/dsh-qai-checkin/lib/config.js'
import { DEFAULT_BASE_URL, SECURITY_URL, SITE_URL } from '../packages/dsh-qai-checkin/lib/constants.js'
import { qaiRequest, createQaiClient } from '../packages/dsh-qai-checkin/lib/qai-client.js'
import { computeYuan, formatYuan, shanghaiToday, normalizeCheckin } from '../packages/dsh-qai-checkin/lib/feature-checkin.js'
import { maskKeyDisplay } from '../packages/dsh-qai-checkin/lib/feature-keys.js'
import { htmlToPlainText } from '../packages/dsh-qai-checkin/lib/feature-announcements.js'
import { mkToken } from './helpers.mjs'

const TOKEN = mkToken('unitToken')

test('常量：只指向 Q AI 主入口', () => {
  assert.equal(DEFAULT_BASE_URL, 'https://api.helloltq.dpdns.org:3002')
  assert.equal(SITE_URL, DEFAULT_BASE_URL)
  assert.equal(SECURITY_URL, 'https://api.helloltq.dpdns.org:3002/security')
})

test('validateTokenFormat：接受合法 nap_ 令牌并去掉 Bearer 前缀', () => {
  assert.equal(validateTokenFormat('  ' + TOKEN + '  '), TOKEN)
  assert.equal(validateTokenFormat('Bearer ' + TOKEN), TOKEN)
  assert.equal(validateTokenFormat('bearer ' + TOKEN), TOKEN)
})

test('validateTokenFormat：拒绝 sk- 模型密钥、空值、空格与错误格式', () => {
  assert.throws(() => validateTokenFormat('sk-' + 'a'.repeat(40)), (err) => {
    assert.ok(err instanceof QaiError)
    assert.equal(err.code, 'BAD_TOKEN_FORMAT')
    assert.match(err.message, /sk-/)
    assert.match(err.message, /不是访问令牌/)
    assert.equal(err.hint, SECURITY_URL)
    return true
  })
  for (const bad of ['', '   ', null, undefined, 123, 'nap_short', 'password123', 'nap_' + 'a'.repeat(10) + ' ' + 'b'.repeat(12), 'sk-abc def ghi jkl mno pqr stu']) {
    assert.throws(() => validateTokenFormat(bad), (err) => {
      assert.ok(err instanceof QaiError)
      assert.equal(err.code, 'BAD_TOKEN_FORMAT')
      assert.ok(!err.message.includes(TOKEN))
      return true
    }, 'should reject: ' + String(bad))
  }
  // 超过 120 字符
  assert.throws(() => validateTokenFormat('nap_' + 'a'.repeat(121)), /令牌格式不对/)
})

test('redactText / maskToken：隐藏令牌与密钥片段', () => {
  const text = 'Authorization: Bearer ' + TOKEN + ' token=' + TOKEN + ' key=sk-' + 'b'.repeat(30) + ' end'
  const clean = redactText(text, TOKEN)
  assert.ok(!clean.includes(TOKEN))
  assert.ok(!clean.includes('b'.repeat(30)))
  assert.ok(clean.includes('[已隐藏]'))
  assert.ok(redactText('x'.repeat(1000)).length <= 300)
  assert.ok(redactText('a\u0000b\nc').indexOf('\u0000') < 0)
  const masked = maskToken(TOKEN)
  assert.ok(!masked.includes(TOKEN))
  assert.match(masked, /^nap_.*….*$/u)
  assert.equal(maskToken('short'), '********')
})

test('mapUpstreamError：401 过期/无效/旧令牌都是人话且不泄漏令牌', () => {
  const expired = mapUpstreamError({ status: 401, code: 'ACCESS_TOKEN_EXPIRED', message: 'Unauthorized, the access token has expired ' + TOKEN, token: TOKEN })
  assert.equal(expired.code, 'TOKEN_EXPIRED')
  assert.match(expired.message, /已过期/)
  assert.match(expired.message, /安全 → 访问令牌/)
  assert.equal(expired.hint, SECURITY_URL)
  assert.ok(!expired.message.includes(TOKEN))
  assert.ok(!expired.upstreamMessage.includes(TOKEN))

  const legacy = mapUpstreamError({ status: 401, code: 'ACCESS_TOKEN_LEGACY_RETIRED', message: 'Legacy access tokens have been retired' })
  assert.equal(legacy.code, 'TOKEN_INVALID')
  assert.match(legacy.message, /旧版/)

  const invalid = mapUpstreamError({ status: 401, message: 'Unauthorized, invalid access token' })
  assert.equal(invalid.code, 'TOKEN_INVALID')
  assert.match(invalid.message, /无效或已被撤销/)

  const noHeader = mapUpstreamError({ status: 401, message: 'Unauthorized, not logged in and no access token provided', code: 'AUTH_SESSION_REVOKED' })
  assert.equal(noHeader.code, 'TOKEN_INVALID')
})

test('mapUpstreamError：403 权限不够会指出缺少的 scope', () => {
  const denied = mapUpstreamError({ status: 403, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: checkin:read' })
  assert.equal(denied.code, 'SCOPE_DENIED')
  assert.equal(denied.requiredScope, 'checkin:read')
  assert.match(denied.message, /权限不够/)
  assert.match(denied.message, /checkin:read/)
  assert.equal(denied.hint, SECURITY_URL)

  const undeclared = mapUpstreamError({ status: 403, code: 'ACCESS_TOKEN_ROUTE_UNDECLARED', message: 'Unauthorized, insufficient privileges' })
  assert.equal(undeclared.code, 'SCOPE_DENIED')
  assert.match(undeclared.message, /还没有开放/)
})

test('mapUpstreamError：签到/密钥业务错误映射', () => {
  assert.equal(mapUpstreamError({ status: 200, message: 'Already checked in today' }).code, 'ALREADY_CHECKED_IN')
  assert.equal(mapUpstreamError({ status: 200, message: 'Check-in feature is not enabled' }).code, 'CHECKIN_DISABLED')
  assert.equal(mapUpstreamError({ status: 200, message: 'Turnstile token is empty' }).code, 'TURNSTILE_REQUIRED')
  assert.equal(mapUpstreamError({ status: 200, message: '签到失败，请稍后重试', stage: 'checkin' }).code, 'CHECKIN_FAILED')
  assert.equal(mapUpstreamError({ status: 200, message: 'Check-in failed, please try again later', stage: 'checkin' }).code, 'CHECKIN_FAILED')
  assert.equal(mapUpstreamError({ status: 200, message: 'record not found' }).code, 'NOT_FOUND')
  assert.equal(mapUpstreamError({ status: 200, message: 'Maximum number of tokens reached (20)' }).code, 'KEY_LIMIT_REACHED')
  assert.equal(mapUpstreamError({ status: 200, message: 'Token name is too long' }).code, 'BAD_REQUEST')
  assert.equal(mapUpstreamError({ status: 429, message: 'too many' }).code, 'RATE_LIMITED')
  assert.match(mapUpstreamError({ status: 503, message: '' }).message, /暂时繁忙/)
  assert.equal(mapUpstreamError({ status: 404, message: '' }).code, 'NOT_FOUND')
  assert.equal(mapUpstreamError({ status: 200, message: 'some failure' }).code, 'UPSTREAM_ERROR')
  assert.ok(isAlreadyCheckedInMessage('Already checked in today'))
  assert.ok(!isAlreadyCheckedInMessage('checked in yesterday'))
})

test('normalizeBaseUrl / normalizeConfig：只允许官方地址或本机回环测试地址', () => {
  assert.equal(normalizeBaseUrl(undefined), DEFAULT_BASE_URL)
  assert.equal(normalizeBaseUrl('https://api.helloltq.dpdns.org:3002/'), DEFAULT_BASE_URL)
  assert.equal(normalizeBaseUrl('http://127.0.0.1:3910'), 'http://127.0.0.1:3910')
  assert.equal(normalizeBaseUrl('http://localhost:3910'), 'http://localhost:3910')
  assert.equal(normalizeBaseUrl('http://127.0.0.1:3910/'), 'http://127.0.0.1:3910')
  assert.throws(() => normalizeBaseUrl('http://api.helloltq.dpdns.org:3002'), /必须使用 https/)
  assert.throws(() => normalizeBaseUrl('https://evil.example.com'), /只允许 Q AI 官方地址/)
  assert.throws(() => normalizeBaseUrl('http://evil.example.com'), /必须使用 https/)
  assert.throws(() => normalizeBaseUrl('ftp://127.0.0.1:1'), /必须使用 https/)
  assert.throws(() => normalizeBaseUrl('https://api.helloltq.dpdns.org:3002/evil'), /不能带路径/)
  assert.throws(() => normalizeBaseUrl('https://api.helloltq.dpdns.org:3002/?x=1'), /不能包含查询参数/)
  assert.throws(() => normalizeBaseUrl('https://user:pass@api.helloltq.dpdns.org:3002'), /不能包含账号或密码/)
  assert.throws(() => normalizeBaseUrl('not a url'), /不是合法的网址/)

  const cfg = normalizeConfig({}, { name: 'x' })
  assert.deepEqual(cfg, { enabled: true, baseUrl: DEFAULT_BASE_URL, timeoutMs: 15000 })
  assert.equal(normalizeConfig({ enabled: false }, { name: 'x' }).enabled, false)
  assert.equal(normalizeConfig({ timeoutMs: 10 }, { name: 'x' }).timeoutMs, 15000)
  assert.equal(normalizeConfig({ timeoutMs: 1000 }, { name: 'x' }).timeoutMs, 1000)
  assert.equal(normalizeConfig({ timeoutMs: 999999 }, { name: 'x' }).timeoutMs, 60000)
})

test('上海时区日期与额度换算', () => {
  const before = shanghaiToday(new Date('2026-12-19T15:59:59Z'))
  assert.equal(before.date, '2026-12-19')
  assert.equal(before.month, '2026-12')
  const after = shanghaiToday(new Date('2026-12-19T16:00:01Z'))
  assert.equal(after.date, '2026-12-20')
  assert.equal(after.month, '2026-12')

  const status = { quotaPerUnit: 500000, usdExchangeRate: 7.3, price: 7.3 }
  assert.equal(computeYuan(150000, status), 2.19)
  assert.equal(formatYuan(computeYuan(150000, status)), '2.19')
  assert.equal(formatYuan(computeYuan(500000, status)), '7.30')
  assert.equal(computeYuan(150000, null), null)
  assert.equal(formatYuan(null), '')
  assert.equal(computeYuan(150000, { quotaPerUnit: 0, price: 7.3 }), null)
  assert.equal(computeYuan(150000, { quotaPerUnit: 500000, price: 7.3 }), 2.19)
})

test('normalizeCheckin：今日已签、奖励、累计与记录白名单', () => {
  const today = shanghaiToday().date
  const month = today.slice(0, 7)
  const raw = {
    enabled: true,
    limited_quota: true,
    min_quota: 1,
    max_quota: 2,
    stats: {
      total_quota: 300000,
      total_checkins: 2,
      checkin_count: 2,
      checked_in_today: true,
      records: [
        { checkin_date: today, quota_awarded: 150000, user_id: 42, id: 9 },
        { checkin_date: month + '-01', quota_awarded: 150000 },
      ],
    },
  }
  const site = { checkinEnabled: true, turnstileCheck: false, quotaPerUnit: 500000, usdExchangeRate: 7.3 }
  const out = normalizeCheckin(raw, site)
  assert.equal(out.checkedInToday, true)
  assert.equal(out.todayRewardQuota, 150000)
  assert.equal(out.todayRewardYuan, '2.19')
  assert.equal(out.totalCheckins, 2)
  assert.equal(out.totalQuotaAwardedYuan, '4.38')
  assert.equal(out.checkinCountThisMonth, 2)
  assert.equal(out.records.length, 2)
  assert.deepEqual(Object.keys(out.records[0]).sort(), ['date', 'quotaAwarded', 'yuan'])
  assert.ok(!JSON.stringify(out).includes('user_id'))
  assert.equal(out.turnstileRequired, false)
})

test('htmlToPlainText：公告 HTML 安全转为纯文本（去标签/脚本、br 变换行、解码实体）', () => {
  assert.equal(htmlToPlainText('<b>标题</b><br>第一行<br/>第二行'), '标题\n第一行\n第二行')
  assert.equal(htmlToPlainText('<p>甲</p><p>乙 &amp; 丙 &lt;x&gt; &quot;q&quot; &#39;s&#39;&nbsp;!</p>'), '甲\n乙 & 丙 <x> "q" \'s\' !')
  assert.equal(htmlToPlainText('安全提醒；<img src=x onerror="window.__x=1"> 与 <script>window.__x=2</script> 应显示为文本'), '安全提醒； 与  应显示为文本')
  assert.ok(!htmlToPlainText('<img src=x onerror=1><b>hi</b>').includes('<'))
  assert.equal(htmlToPlainText(''), '')
  assert.equal(htmlToPlainText(null), '')
  assert.equal(htmlToPlainText('<div>a</div><div>b</div>'), 'a\nb')
  assert.equal(htmlToPlainText('a\r\n\r\n\r\n\r\nb'), 'a\n\nb')
  // 实体解码后即使出现尖括号也只是文本（客户端用 React 文本节点渲染）
  assert.equal(htmlToPlainText('&lt;script&gt;alert(1)&lt;/script&gt;'), '<script>alert(1)</script>')
})

test('maskKeyDisplay：有星号保留、无星号强制脱敏', () => {
  assert.equal(maskKeyDisplay('abcd**********wxyz'), 'abcd**********wxyz')
  const masked = maskKeyDisplay('abcdefghijklmnopqrstuvwxyz0123456789')
  assert.ok(masked.includes('*'))
  assert.ok(!masked.includes('abcdefghijklmnopqrstuvwxyz'))
  assert.equal(maskKeyDisplay(''), '')
  assert.equal(maskKeyDisplay('short'), '********')
})

function fakeResponse({ status = 200, body = '', headers = {} } = {}) {
  const headerMap = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name) => headerMap.get(String(name).toLowerCase()) ?? null },
    text: async () => body,
  }
}

test('qaiRequest：匿名请求不带 Authorization，鉴权请求带 Bearer', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, init })
    return fakeResponse({ status: 200, body: JSON.stringify({ success: true, data: { ok: 1 } }), headers: { etag: '"e1"' } })
  }
  await qaiRequest({ baseUrl: 'https://api.helloltq.dpdns.org:3002', path: '/api/announcements', auth: false, token: TOKEN, fetchImpl })
  assert.equal(seen[0].url, 'https://api.helloltq.dpdns.org:3002/api/announcements')
  assert.equal(seen[0].init.headers.Authorization, undefined)
  assert.equal(seen[0].init.redirect, 'error')

  const r = await qaiRequest({ baseUrl: 'https://api.helloltq.dpdns.org:3002', path: '/api/user/self', auth: true, token: TOKEN, fetchImpl })
  assert.equal(seen[1].init.headers.Authorization, 'Bearer ' + TOKEN)
  assert.equal(r.etag, '"e1"')
  assert.equal(r.data.data.ok, 1)
})

test('qaiRequest：304 / 业务失败 / 网络错误 / 超时 / 无令牌', async () => {
  const notModified = await qaiRequest({
    baseUrl: 'http://127.0.0.1:1', path: '/api/announcements', auth: false, etag: '"x"',
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers['If-None-Match'], '"x"')
      return fakeResponse({ status: 304 })
    },
  })
  assert.equal(notModified.notModified, true)

  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/user/checkin', auth: true, token: TOKEN, fetchImpl: async () => fakeResponse({ status: 403, body: JSON.stringify({ success: false, code: 'ACCESS_TOKEN_SCOPE_DENIED', message: 'The access token lacks the required permission: checkin:read' }) }) }),
    (err) => { assert.equal(err.code, 'SCOPE_DENIED'); assert.match(err.message, /checkin:read/); return true },
  )

  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/user/checkin', auth: false, fetchImpl: async () => { throw new TypeError('fetch failed') } }),
    (err) => { assert.equal(err.code, 'NETWORK'); assert.match(err.message, /连接不上 Q AI 站点/); return true },
  )
  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/user/checkin', auth: false, fetchImpl: async () => { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e } }),
    (err) => { assert.equal(err.code, 'TIMEOUT'); assert.match(err.message, /超时/); return true },
  )
  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/user/self', auth: true, fetchImpl: async () => fakeResponse({ status: 200 }) }),
    (err) => { assert.equal(err.code, 'NO_TOKEN'); return true },
  )
  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/announcements', auth: false, fetchImpl: async () => fakeResponse({ status: 200, body: '<html>not json</html>' }) }),
    (err) => { assert.equal(err.code, 'BAD_RESPONSE'); return true },
  )
  await assert.rejects(
    qaiRequest({ baseUrl: 'http://127.0.0.1:1', path: '/api/user/checkin', auth: true, token: TOKEN, fetchImpl: async () => fakeResponse({ status: 200, body: JSON.stringify({ success: false, message: 'Already checked in today' }) }), stage: 'checkin' }),
    (err) => { assert.equal(err.code, 'ALREADY_CHECKED_IN'); return true },
  )
})

test('createQaiClient：按 tokenStore 解析令牌，auth:false 时绝不带令牌', async () => {
  const seen = []
  const fetchImpl = async (url, init) => {
    seen.push({ url, init })
    return fakeResponse({ status: 200, body: JSON.stringify({ success: true, data: {} }) })
  }
  let resolved = TOKEN
  const tokenStore = { async resolve() { return resolved } }
  const client = createQaiClient({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 2000, tokenStore, fetchImpl })
  await client.call('/api/user/self')
  assert.equal(seen[0].init.headers.Authorization, 'Bearer ' + TOKEN)
  await client.call('/api/announcements', { auth: false })
  assert.equal(seen[1].init.headers.Authorization, undefined)
  await client.call('/api/token/', { token: mkToken('override') })
  assert.equal(seen[2].init.headers.Authorization, 'Bearer ' + mkToken('override'))
  resolved = null
  await assert.rejects(client.call('/api/user/self'), (err) => { assert.equal(err.code, 'NO_TOKEN'); return true })
})
