// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 宿主侧插件工厂：根据包内 lib/package-info.js 的 PACKAGE 配置装配功能。
//
// 每个包只注册：
//  - 1 个 HTTP prefix 路由：<apiPrefix>（auth:'required'，仅 owner 可访问）
//  - 0..3 个模型工具（qai_checkin / qai_announcements / qai_keys）
//  - 所有注册都通过 ctx.effect 统一回收；enabled:false 时不注册任何东西。

import { normalizeConfig } from './config.js'
import { createLogger } from './log.js'
import { createTokenStore } from './token.js'
import { createQaiClient } from './qai-client.js'
import { createSiteStatus } from './site-status.js'
import { createCheckinFeature } from './feature-checkin.js'
import { createAnnouncementsFeature } from './feature-announcements.js'
import { createKeysFeature } from './feature-keys.js'
import { createSubscriptionFeature } from './feature-subscription.js'
import { createUsageFeature } from './feature-usage.js'
import { createRouteDispatcher } from './http.js'
import { QaiError, validateTokenFormat } from './errors.js'
import { DEFAULT_BASE_URL, SECURITY_URL } from './constants.js'

export function createPlugin(pkg) {
  function apply(ctx, rawConfig = {}) {
    if (rawConfig && rawConfig.enabled === false) return
    const cfg = normalizeConfig(rawConfig, pkg)
    const logger = createLogger(ctx, pkg.name)

    const getCredentials = () => (typeof ctx.get === 'function' ? ctx.get('credentials') : undefined)
    const tokenStore = pkg.tokenRequired ? createTokenStore({ getCredentials, ref: pkg.tokenRef, logger }) : null
    const client = createQaiClient({ baseUrl: cfg.baseUrl, timeoutMs: cfg.timeoutMs, tokenStore })
    const siteStatus = createSiteStatus(client, logger)

    const features = []
    if (pkg.features.includes('checkin')) features.push(createCheckinFeature({ client, tokenStore, siteStatus, logger }))
    if (pkg.features.includes('announcements')) features.push(createAnnouncementsFeature({ client, logger }))
    if (pkg.features.includes('keys')) features.push(createKeysFeature({ client, tokenStore, siteStatus, logger }))
    if (pkg.features.includes('subscription')) features.push(createSubscriptionFeature({ client, tokenStore, siteStatus, logger }))
    if (pkg.features.includes('usage')) features.push(createUsageFeature({ client, tokenStore, siteStatus, logger }))

    const routes = []
    for (const feature of features) {
      for (const route of feature.handlers || []) routes.push(route)
    }

    if (tokenStore) {
      routes.push({
        method: 'GET',
        pattern: /^\/token$/,
        handler: async () => tokenStore.describe(),
      })
      routes.push({
        method: 'POST',
        pattern: /^\/token$/,
        handler: async ({ body }) => saveToken({ tokenStore, features, body }),
      })
      routes.push({
        method: 'DELETE',
        pattern: /^\/token$/,
        handler: async () => {
          await tokenStore.clear()
          return { configured: false }
        },
      })
    }

    const registeredTools = []
    const skippedTools = []
    const disposers = []
    const registeredNames = []

    routes.push({
      method: 'GET',
      pattern: /^\/health$/,
      handler: async () => {
        const toolVisibility = {}
        for (const toolName of registeredNames) {
          try {
            const found = ctx.tools && typeof ctx.tools.get === 'function' ? ctx.tools.get(toolName) : undefined
            toolVisibility[toolName] = found ? 'visible' : 'not-found'
          } catch {
            toolVisibility[toolName] = 'unavailable'
          }
        }
        return {
          name: pkg.name,
          version: pkg.version,
          features: pkg.features.slice(),
          baseUrl: cfg.baseUrl,
          officialBaseUrl: DEFAULT_BASE_URL,
          tokenRequired: !!tokenStore,
          token: tokenStore ? await tokenStore.describe() : { configured: false, source: '', writable: false, masked: null },
          tools: registeredTools.slice(),
          skippedTools: skippedTools.slice(),
          toolVisibility,
          autoCheckin: false,
        }
      },
    })

    const dispatch = createRouteDispatcher({ apiPrefix: pkg.apiPrefix, routes, logger, name: pkg.name })
    const routeDisposer = ctx.webServer.register({
      kind: 'prefix',
      path: pkg.apiPrefix,
      auth: 'required',
      handler: dispatch,
    })
    if (typeof routeDisposer === 'function') disposers.push(routeDisposer)

    for (const feature of features) {
      if (!feature.tool) continue
      const definition = feature.tool
      try {
        const toolDisposer = ctx.tools.register(definition)
        if (typeof toolDisposer === 'function') disposers.push(toolDisposer)
        registeredTools.push(definition.name)
        registeredNames.push(definition.name)
      } catch (err) {
        skippedTools.push(definition.name)
        logger.warn('tool ' + definition.name + ' was not registered (possibly provided by another Q AI plugin): ' + (err && err.message ? err.message : 'error'))
      }
    }

    ctx.effect(() => () => {
      for (const dispose of disposers.slice().reverse()) {
        try {
          if (typeof dispose === 'function') dispose()
        } catch {
          /* 忽略回收异常 */
        }
      }
    }, pkg.name + ': routes & tools')
  }

  return { name: pkg.name, inject: ['webServer', 'tools'], apply }
}

async function saveToken({ tokenStore, features, body }) {
  const value = validateTokenFormat(body ? body.token : undefined)
  const checks = []
  for (const feature of features) {
    if (typeof feature.probe !== 'function') continue
    const results = await feature.probe(value)
    for (const check of results) checks.push(check)
  }
  const authFailure = checks.find((check) => check.code === 'TOKEN_EXPIRED' || check.code === 'TOKEN_INVALID')
  if (authFailure) {
    throw new QaiError(authFailure.code, authFailure.message, { httpStatus: 400, hint: SECURITY_URL })
  }
  const required = checks.filter((check) => check.required)
  if (required.length > 0 && !required.some((check) => check.ok)) {
    const first = required.find((check) => !check.ok)
    throw new QaiError('TOKEN_REJECTED', '令牌验证没有通过：' + (first ? first.message : '权限不足') + ' 请确认已在 Q AI 网站「安全 → 访问令牌」勾选所需权限后再保存。', { httpStatus: 400, hint: SECURITY_URL })
  }
  await tokenStore.save(value)
  const info = await tokenStore.describe()
  const warnings = checks.filter((check) => !check.ok).map((check) => check.label + '：' + check.message)
  return {
    configured: true,
    masked: info.masked || tokenStore.mask(value),
    source: info.source || '',
    writable: info.writable !== false,
    checks: checks.map((check) => ({
      feature: check.feature,
      label: check.label,
      ok: !!check.ok,
      required: !!check.required,
      code: check.code || '',
      message: check.message || '',
    })),
    warnings,
  }
}
