// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 访问令牌存储：只使用 DSH 凭据服务（ctx.credentials），不写文件、不进浏览器、不进日志。
//
//  - 每个插件使用自己的凭据引用名（见各包 lib/package-info.js 的 tokenRef），
//    客户按插件分别生成最小权限的访问令牌。
//  - 令牌格式只接受 nap_ 前缀；读取到不合规的值时报人话错误，不会拿去请求上游。
//  - 保存前由调用方先做上游验证；这里只负责写入/清除/描述。

import { QaiError, maskToken, redactText } from './errors.js'
import { SECURITY_URL, TOKEN_RE } from './constants.js'

export function createTokenStore({ getCredentials, ref, logger }) {
  // 每次操作时再向 Cordis 取 credentials 服务：插件 apply 时该服务可能还没挂载完成，
  // 惰性获取才能拿到真实服务（并支持之后热替换/重启）。
  function requireService() {
    let credentials
    try {
      credentials = typeof getCredentials === 'function' ? getCredentials() : undefined
    } catch {
      credentials = undefined
    }
    if (
      !credentials
      || typeof credentials.resolve !== 'function'
      || typeof credentials.set !== 'function'
      || typeof credentials.unset !== 'function'
    ) {
      throw new QaiError(
        'CREDENTIALS_UNAVAILABLE',
        'DSH 凭据服务不可用，无法读取或保存访问令牌。请确认 DSH 桌面端为 0.3.0-rc.4 或更新版本，并重启 DSH 后再试。',
        { httpStatus: 500 },
      )
    }
    return credentials
  }

  return {
    ref,

    /** 返回 { configured, source, writable, masked, error? }，绝不返回值本身。 */
    async describe() {
      try {
        const cred = requireService()
        if (typeof cred.describe === 'function') {
          const info = await cred.describe(ref)
          if (info && typeof info === 'object') {
            return {
              configured: !!info.configured,
              source: info.source ? String(info.source) : '',
              writable: info.writable !== false,
              masked: typeof info.masked === 'string' && info.masked ? info.masked : null,
            }
          }
        }
        let resolved
        try {
          resolved = await cred.resolve(ref)
        } catch {
          resolved = undefined
        }
        return {
          configured: !!(resolved && resolved.value),
          source: resolved && resolved.source ? String(resolved.source) : '',
          writable: true,
          masked: null,
        }
      } catch (err) {
        return {
          configured: false,
          source: '',
          writable: false,
          masked: null,
          error: err instanceof QaiError ? err.message : '无法读取 DSH 凭据存储，请重启 DSH 后再试。',
        }
      }
    },

    /** 读取当前令牌（字符串）或 null；每次操作重新解析，支持热更新/撤销后立即生效。 */
    async resolve() {
      const cred = requireService()
      let resolved
      try {
        resolved = await cred.resolve(ref)
      } catch (err) {
        const message = err instanceof QaiError ? err.message : '读取 DSH 凭据存储失败，请重启 DSH 后再试。'
        throw new QaiError('CREDENTIALS_UNAVAILABLE', message, { httpStatus: 500 })
      }
      const value = resolved && typeof resolved.value === 'string' ? resolved.value.trim() : ''
      if (!value) return null
      if (!TOKEN_RE.test(value)) {
        throw new QaiError(
          'TOKEN_INVALID',
          'DSH 凭据存储里的访问令牌格式不对（应以 nap_ 开头）。请在本页点击「清除令牌」，再重新填写在 Q AI 网站「安全 → 访问令牌」创建的令牌。',
          { httpStatus: 401, hint: SECURITY_URL },
        )
      }
      return value
    },

    async save(token) {
      const cred = requireService()
      try {
        await cred.set(ref, token)
      } catch (err) {
        const detail = redactText(err && err.message ? err.message : '', token)
        logger.warn('token save failed: ' + (detail || 'unknown error'))
        throw new QaiError('CREDENTIALS_WRITE_FAILED', '保存访问令牌到 DSH 凭据存储失败。请确认 DSH 正常运行后重试。', { httpStatus: 500 })
      }
    },

    async clear() {
      const cred = requireService()
      try {
        await cred.unset(ref)
      } catch (err) {
        logger.warn('token clear failed: ' + redactText(err && err.message ? err.message : ''))
        throw new QaiError('CREDENTIALS_WRITE_FAILED', '清除访问令牌失败，请稍后重试。', { httpStatus: 500 })
      }
    },

    mask(value) {
      return maskToken(value)
    },
  }
}
