// 包与仓库静态检查：manifest 兼容性、无构建脚本/无依赖、client 语法、无定时器/无危险 API、
// 无真实令牌/密钥泄漏、dist 安装包内容与 sha256。

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PACKAGES, VERSION } from '../tools/package-meta.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..')

function walk(dir, predicate, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, predicate, out)
    else if (predicate(full)) out.push(full)
  }
  return out
}

test('每个包 manifest 符合 DSH 0.3 要求：零依赖、无脚本、engines.dsh、bundle/client 声明', () => {
  for (const pkg of PACKAGES) {
    const dir = path.join(repoRoot, 'packages', pkg.name)
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    assert.equal(manifest.name, pkg.name)
    assert.equal(manifest.version, VERSION)
    assert.equal(manifest.type, 'module')
    assert.equal(manifest.main, './index.js')
    assert.equal(manifest.license, 'MIT')
    assert.equal(manifest.dependencies, undefined)
    assert.equal(manifest.devDependencies, undefined)
    assert.equal(manifest.peerDependencies, undefined)
    assert.equal(manifest.optionalDependencies, undefined)
    assert.equal(manifest.scripts, undefined, '不能有 prepare/install/postinstall 等构建脚本')
    assert.equal(manifest.engines.node, '>=24')
    assert.equal(manifest.engines.dsh, '>=0.3.0-rc.1 <0.4.0')
    assert.equal(manifest.dsh.manifestVersion, 1)
    assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
    assert.equal(manifest.dsh.client.platform, 'web')
    assert.deepEqual(manifest.dsh.client.inject, ['@deepseek-ai/dsh-client-ui-settings'])
    assert.equal(manifest.exports['.'], './index.js')
    assert.equal(manifest.exports['./client'], './client.js')
    assert.equal(manifest.exports['./cordis.patch.yml'], './cordis.patch.yml')
    assert.equal(manifest.exports['./package.json'], './package.json')
    for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'README.md', 'LICENSE', 'lib']) {
      assert.ok(manifest.files.includes(required), pkg.name + ' files 缺 ' + required)
      assert.ok(fs.existsSync(path.join(dir, required)), pkg.name + ' 缺少文件 ' + required)
    }
    assert.ok(manifest.description.includes('Q AI'))
    // cordis.patch.yml 插行 id/name 与包名一致，默认只连官方地址
    const patch = fs.readFileSync(path.join(dir, 'cordis.patch.yml'), 'utf8')
    assert.ok(patch.includes('- insert:'))
    assert.ok(patch.includes('id: ' + pkg.name))
    assert.ok(patch.includes('name: ' + pkg.name))
    assert.ok(patch.includes('baseUrl: https://api.helloltq.dpdns.org:3002'))
    const patchBody = patch.split(/\r?\n/).filter((line) => !line.trim().startsWith('#')).join('\n')
    assert.ok(!/http:\/\//.test(patchBody), '默认配置（非注释）不能包含 http:// 地址')
    // 包内 README 存在且说明关键安全点
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8')
    if (pkg.tokenRequired) {
      assert.ok(readme.includes('https://api.helloltq.dpdns.org:3002/security'))
      assert.ok(readme.includes('撤销'))
    } else {
      assert.ok(readme.includes('不需要访问令牌') || readme.includes('不需要令牌'))
      assert.ok(readme.includes('公开公告'))
    }
  }
})

test('生成的 lib/ 与 shared/ 完全一致（先跑 npm run build）', () => {
  const sharedDir = path.join(repoRoot, 'shared')
  const sharedFiles = fs.readdirSync(sharedDir).filter((n) => n.endsWith('.js') && n !== 'client.bundle.js').sort()
  for (const pkg of PACKAGES) {
    const libDir = path.join(repoRoot, 'packages', pkg.name, 'lib')
    const libFiles = fs.readdirSync(libDir).filter((n) => n.endsWith('.js')).sort()
    assert.deepEqual(libFiles, [...sharedFiles, 'package-info.js'].sort(), pkg.name + ' lib 文件集合与 shared 不一致')
    for (const file of sharedFiles) {
      const sharedText = fs.readFileSync(path.join(sharedDir, file), 'utf8')
      const libText = fs.readFileSync(path.join(libDir, file), 'utf8')
      assert.ok(libText.endsWith(sharedText), pkg.name + '/lib/' + file + ' 与 shared/' + file + ' 不一致')
    }
    const info = fs.readFileSync(path.join(libDir, 'package-info.js'), 'utf8')
    assert.ok(info.includes('"name": "' + pkg.name + '"'))
    assert.ok(info.includes('"apiPrefix": "' + pkg.apiPrefix + '"'))
  }
})

test('client.js 是合法 classic bundle：模块 id 正确、slots 注册、node --check 通过', () => {
  for (const pkg of PACKAGES) {
    const file = path.join(repoRoot, 'packages', pkg.name, 'client.js')
    const text = fs.readFileSync(file, 'utf8')
    assert.ok(text.includes('window.__ModuleLoader__.load({'))
    assert.ok(text.includes('id: CFG.name'))
    assert.ok(text.includes('"name": "' + pkg.name + '"'))
    assert.ok(text.includes("exports.inject = ['slots']"))
    assert.ok(text.includes("ctx.slots.inject('settings.section'"))
    assert.ok(text.includes('"sectionId": "' + pkg.sectionId + '"'))
    assert.ok(!text.includes('__CFG_JSON__'))
    assert.ok(text.includes('https://api.helloltq.dpdns.org:3002/security'))
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    assert.equal(check.status, 0, pkg.name + ' client.js 语法错误：' + check.stderr)
  }
})

test('宿主侧全部 JS 语法正确（node --check）', () => {
  const files = [
    ...PACKAGES.flatMap((pkg) => walk(path.join(repoRoot, 'packages', pkg.name), (f) => f.endsWith('.js'))),
    ...walk(path.join(repoRoot, 'shared'), (f) => f.endsWith('.js')),
    ...walk(path.join(repoRoot, 'tools'), (f) => f.endsWith('.mjs')),
  ]
  for (const file of files) {
    const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    assert.equal(check.status, 0, path.relative(repoRoot, file) + ' 语法错误：' + check.stderr)
  }
})

test('包内没有定时器、危险 DOM/求值 API、浏览器持久化或完整密钥接口调用', () => {
  for (const pkg of PACKAGES) {
    const dir = path.join(repoRoot, 'packages', pkg.name)
    const files = walk(dir, (f) => f.endsWith('.js'))
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8')
      const rel = path.relative(repoRoot, file)
      assert.ok(!/setInterval\s*\(/.test(text), rel + ' 不得使用 setInterval')
      assert.ok(!/setTimeout\s*\(/.test(text), rel + ' 不得使用 setTimeout')
      assert.ok(!/setImmediate\s*\(/.test(text), rel + ' 不得使用 setImmediate')
      assert.ok(!/requestAnimationFrame/.test(text), rel + ' 不得使用 requestAnimationFrame')
      assert.ok(!/dangerouslySetInnerHTML/.test(text), rel + ' 不得使用 dangerouslySetInnerHTML')
      assert.ok(!/\.innerHTML\s*=/.test(text), rel + ' 不得写 innerHTML')
      assert.ok(!/eval\s*\(/.test(text), rel + ' 不得使用 eval')
      assert.ok(!/new\s+Function\s*\(/.test(text), rel + ' 不得使用 new Function')
      assert.ok(!/localStorage\s*[.[]/.test(text), rel + ' 不得使用 localStorage')
      assert.ok(!/sessionStorage\s*[.[]/.test(text), rel + ' 不得使用 sessionStorage')
      assert.ok(!/document\.cookie/.test(text), rel + ' 不得读写 document.cookie')
      // 客户端输入框不把令牌值写进 URL/存储
      assert.ok(!/console\.(log|info|warn|error)\(/.test(text), rel + ' 前端/宿主代码不得直接 console 输出（统一走脱敏 logger）')
    }
    // 密钥版绝不调用 reveal 接口：检查 feature-keys 里没有以字符串形式请求 /key 或 batch/keys
    const keysText = fs.readFileSync(path.join(dir, 'lib', 'feature-keys.js'), 'utf8')
    assert.ok(!/['"`][^'"`]*\/api\/token\/[^'"`]*\/key['"`]/.test(keysText), 'feature-keys 不得请求完整密钥接口')
    assert.ok(!/['"`][^'"`]*batch\/keys['"`]/.test(keysText), 'feature-keys 不得请求批量完整密钥接口')
  }
})

test('仓库内没有真实令牌/私钥/凭据文件（防泄漏扫描）', () => {
  const scanDirs = ['shared', 'packages', 'tools', 'test']
  const files = [
    ...scanDirs.flatMap((d) => walk(path.join(repoRoot, d), () => true)),
    path.join(repoRoot, 'README.md'),
    path.join(repoRoot, 'package.json'),
    path.join(repoRoot, '.gitignore'),
  ].filter((f) => fs.existsSync(f))
  const patterns = [
    { name: 'nap token', re: /nap_[A-Za-z0-9_-]{20,}/ },
    { name: 'sk key', re: /sk-[A-Za-z0-9]{20,}/ },
    { name: 'github classic token', re: /ghp_[A-Za-z0-9]{20,}/ },
    { name: 'github fine-grained token', re: /github_pat_[A-Za-z0-9_]{20,}/ },
    { name: 'aws key', re: /AKIA[0-9A-Z]{16}/ },
    { name: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  ]
  const hits = []
  for (const file of files) {
    if (file.includes('node_modules') || file.includes(`${path.sep}dist${path.sep}`)) continue
    const text = fs.readFileSync(file, 'utf8')
    for (const pattern of patterns) {
      if (pattern.re.test(text)) hits.push(path.relative(repoRoot, file) + ' :: ' + pattern.name)
    }
  }
  assert.deepEqual(hits, [], '发现疑似真实密钥/令牌：' + hits.join('; '))
  assert.ok(!fs.existsSync(path.join(repoRoot, '.credentials.yaml')))
  assert.ok(!fs.existsSync(path.join(repoRoot, '.env')))
  for (const pkg of PACKAGES) {
    const dir = path.join(repoRoot, 'packages', pkg.name)
    assert.ok(!fs.existsSync(path.join(dir, '.credentials.yaml')))
    assert.ok(!fs.existsSync(path.join(dir, '.env')))
  }
})

test('根 README 覆盖客户关键步骤（安全页/权限/安装/使用/撤销）', () => {
  const file = path.join(repoRoot, 'README.md')
  assert.ok(fs.existsSync(file), '根 README.md 不存在')
  const text = fs.readFileSync(file, 'utf8')
  for (const needle of [
    'https://api.helloltq.dpdns.org:3002/security',
    'checkin:read', 'checkin:write', 'api_key:read', 'api_key:write', 'profile:read', 'subscription:read', 'subscription:write', 'usage:read',
    '不要', '撤销', '清除令牌', '.tgz', 'dsh.cmd', '0.3.0-rc.4',
  ]) {
    assert.ok(text.includes(needle), 'README 缺少关键内容：' + needle)
  }
})

test('dist 安装包（若已打包）：6 个 tgz、内容完整、无构建脚本/凭据、sha256 匹配', () => {
  const distDir = path.join(repoRoot, 'dist')
  if (!fs.existsSync(distDir)) return
  const sums = fs.readFileSync(path.join(distDir, 'SHA256SUMS.txt'), 'utf8')
  for (const pkg of PACKAGES) {
    const tgz = path.join(distDir, pkg.tgz)
    assert.ok(fs.existsSync(tgz), '缺少安装包 ' + pkg.tgz)
    const hash = crypto.createHash('sha256').update(fs.readFileSync(tgz)).digest('hex')
    assert.ok(sums.includes(hash + '  ' + pkg.tgz), pkg.tgz + ' 的 sha256 未出现在 SHA256SUMS.txt')
    const listing = spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8' })
    assert.equal(listing.status, 0, '无法列出 ' + pkg.tgz + '：' + listing.stderr)
    const entries = listing.stdout.split(/\r?\n/).filter(Boolean)
    for (const required of ['package/package.json', 'package/index.js', 'package/client.js', 'package/cordis.patch.yml', 'package/README.md', 'package/LICENSE', 'package/lib/plugin.js', 'package/lib/package-info.js']) {
      assert.ok(entries.includes(required), pkg.tgz + ' 缺少 ' + required)
    }
    assert.ok(entries.every((e) => e.startsWith('package/')), 'tgz 顶层目录必须是 package/')
    assert.ok(!entries.some((e) => /\.env|credentials|\.bak|node_modules/.test(e)), 'tgz 不应包含凭据/临时文件')
    // 解包读 package.json 校验
    const extractDir = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'qai-tgz-'))
    try {
      const extract = spawnSync('tar', ['-xzf', tgz, '-C', extractDir], { encoding: 'utf8' })
      assert.equal(extract.status, 0, extract.stderr)
      const manifest = JSON.parse(fs.readFileSync(path.join(extractDir, 'package', 'package.json'), 'utf8'))
      assert.equal(manifest.name, pkg.name)
      assert.equal(manifest.version, VERSION)
      assert.equal(manifest.scripts, undefined)
      assert.equal(manifest.dependencies, undefined)
      assert.equal(manifest.engines.dsh, '>=0.3.0-rc.1 <0.4.0')
    } finally {
      fs.rmSync(extractDir, { recursive: true, force: true })
    }
  }
})
