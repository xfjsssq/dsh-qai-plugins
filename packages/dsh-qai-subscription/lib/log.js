// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。
// 最小日志封装：所有日志先脱敏再输出，绝不记录令牌、密钥、请求头或请求体。

import { redactText } from './errors.js'

export function createLogger(ctx, pluginName) {
  const prefix = '[' + pluginName + '] '
  function write(level, message) {
    try {
      const text = prefix + redactText(message)
      const logger = ctx && ctx.logger
      if (logger && typeof logger[level] === 'function') {
        logger[level](text)
        return
      }
      if (logger && typeof logger.info === 'function') {
        logger.info(text)
      }
    } catch {
      /* 日志失败不影响主流程 */
    }
  }
  return {
    info: (message) => write('info', message),
    warn: (message) => write('warn', message),
    error: (message) => write('error', message),
  }
}
