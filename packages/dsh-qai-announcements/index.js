// 宿主侧入口（零依赖 ESM）。装配逻辑在 lib/plugin.js，由 tools/build-packages.mjs 从 shared/ 生成。
import { createPlugin } from './lib/plugin.js'
import { PACKAGE } from './lib/package-info.js'

const plugin = createPlugin(PACKAGE)

export const name = plugin.name
export const inject = plugin.inject
export const apply = plugin.apply
