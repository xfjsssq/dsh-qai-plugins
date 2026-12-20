#!/usr/bin/env node
// 构建 4 个安装包的 lib/ 与 client.js：
//  - 把 shared/*.js（除 client.bundle.js）复制到每个包的 lib/
//  - 生成 lib/package-info.js、client.js（注入各包 CFG）、LICENSE
//  - 用法：node tools/build-packages.mjs [--check]
//    --check 只检查磁盘产物是否与源一致，不写文件（不一致时退出码 1）。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PACKAGES, SITE_URL, SECURITY_URL } from './package-meta.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const sharedDir = path.join(root, 'shared')
const packagesDir = path.join(root, 'packages')
const checkOnly = process.argv.includes('--check')

const SHARED_FILES = fs.readdirSync(sharedDir)
  .filter((name) => name.endsWith('.js') && name !== 'client.bundle.js')
  .sort()

const clientTemplate = fs.readFileSync(path.join(sharedDir, 'client.bundle.js'), 'utf8')
const licenseText = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8')
const BANNER = '// 本文件由 tools/build-packages.mjs 从 shared/ 生成；请勿直接修改，改源后运行 npm run build。\n'

function clientConfig(pkg) {
  return {
    name: pkg.name,
    version: pkg.version,
    features: pkg.features,
    tokenRequired: pkg.tokenRequired,
    apiBase: pkg.apiPrefix,
    sectionId: pkg.sectionId,
    label: pkg.label,
    order: pkg.order,
    title: pkg.title,
    subtitle: pkg.subtitle,
    scopes: pkg.scopes,
    featureLabels: pkg.featureLabels,
    siteUrl: SITE_URL,
    securityUrl: SECURITY_URL,
  }
}

function packageInfoSource(pkg) {
  const info = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    features: pkg.features,
    tokenRequired: pkg.tokenRequired,
    tokenRef: pkg.tokenRef,
    apiPrefix: pkg.apiPrefix,
    sectionId: pkg.sectionId,
    label: pkg.label,
    order: pkg.order,
  }
  return BANNER + 'export const PACKAGE = ' + JSON.stringify(info, null, 2) + '\n'
}

function clientSource(pkg) {
  const json = JSON.stringify(clientConfig(pkg), null, 2)
  const filled = clientTemplate.replace('__CFG_JSON__', () => json)
  if (filled.includes('__CFG_JSON__')) throw new Error(pkg.name + ': client template placeholder not replaced')
  return filled
}

function packageJsonSource(pkg) {
  const manifest = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    type: 'module',
    main: './index.js',
    exports: {
      '.': './index.js',
      './client': './client.js',
      './cordis.patch.yml': './cordis.patch.yml',
      './package.json': './package.json',
    },
    files: ['index.js', 'lib', 'client.js', 'cordis.patch.yml', 'README.md', 'LICENSE'],
    engines: {
      node: '>=24',
      dsh: '>=0.3.0-rc.1 <0.4.0',
    },
    dsh: {
      manifestVersion: 1,
      bundle: { patch: './cordis.patch.yml' },
      client: {
        platform: 'web',
        inject: ['@deepseek-ai/dsh-client-ui-settings'],
      },
    },
    keywords: ['dsh', 'dsh-plugin', 'deepseek-harness', 'qai', ...pkg.features],
    license: 'MIT',
  }
  return JSON.stringify(manifest, null, 2) + '\n'
}

function patchSource(pkg) {
  return [
    '# ' + pkg.name + ' ' + pkg.version + ' — ' + pkg.title,
    '# 宿主侧插件行。默认只连 Q AI 主入口；baseUrl 仅在本地测试/联调时才改成 http://127.0.0.1:<端口>。',
    '# 覆盖本行配置时（profile 的 cordis.patch.yml）请重述全部键（patch 会替换整个 config）。',
    '- insert:',
    '    - id: ' + pkg.name,
    '      name: ' + pkg.name,
    '      config:',
    '        enabled: true',
    '        baseUrl: ' + SITE_URL,
    '        timeoutMs: 15000',
    '',
  ].join('\n')
}

function indexSource() {
  return [
    '// 宿主侧入口（零依赖 ESM）。装配逻辑在 lib/plugin.js，由 tools/build-packages.mjs 从 shared/ 生成。',
    "import { createPlugin } from './lib/plugin.js'",
    "import { PACKAGE } from './lib/package-info.js'",
    '',
    'const plugin = createPlugin(PACKAGE)',
    '',
    'export const name = plugin.name',
    'export const inject = plugin.inject',
    'export const apply = plugin.apply',
    '',
  ].join('\n')
}

let dirty = false
const problems = []

function planFile(target, content) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null
  if (current === content) return
  if (checkOnly) {
    dirty = true
    problems.push(path.relative(root, target))
    return
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content, 'utf8')
}

for (const pkg of PACKAGES) {
  const pkgDir = path.join(packagesDir, pkg.name)
  if (!fs.existsSync(pkgDir)) throw new Error('package directory missing: ' + pkgDir)
  const libDir = path.join(pkgDir, 'lib')
  if (!checkOnly) {
    fs.rmSync(libDir, { recursive: true, force: true })
    fs.mkdirSync(libDir, { recursive: true })
  }
  const expectedLibFiles = new Set()
  for (const file of SHARED_FILES) {
    expectedLibFiles.add(file)
    const content = BANNER + fs.readFileSync(path.join(sharedDir, file), 'utf8')
    planFile(path.join(libDir, file), content)
  }
  planFile(path.join(libDir, 'package-info.js'), packageInfoSource(pkg))
  planFile(path.join(pkgDir, 'client.js'), clientSource(pkg))
  planFile(path.join(pkgDir, 'LICENSE'), licenseText)
  planFile(path.join(pkgDir, 'package.json'), packageJsonSource(pkg))
  planFile(path.join(pkgDir, 'cordis.patch.yml'), patchSource(pkg))
  planFile(path.join(pkgDir, 'index.js'), indexSource())

  if (!checkOnly && fs.existsSync(libDir)) {
    for (const existing of fs.readdirSync(libDir)) {
      if (!expectedLibFiles.has(existing) && existing !== 'package-info.js') {
        fs.rmSync(path.join(libDir, existing), { force: true })
      }
    }
  }
}

if (checkOnly) {
  if (dirty) {
    console.error('[build --check] 以下产物与 shared/ 源不一致，请运行 npm run build：')
    for (const p of problems) console.error('  - ' + p)
    process.exit(1)
  }
  console.log('[build --check] 4 个包的 lib/、client.js、LICENSE 均与源一致（' + SHARED_FILES.length + ' 个共享模块）。')
} else {
  console.log('[build] 已生成 ' + PACKAGES.length + ' 个包（共享模块 ' + SHARED_FILES.length + ' 个）：' + PACKAGES.map((p) => p.name).join(', '))
}
