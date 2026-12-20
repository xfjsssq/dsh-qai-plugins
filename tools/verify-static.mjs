#!/usr/bin/env node
// 静态验收脚本：构建一致性、语法、客户端 bundle 约束、敏感信息扫描、dist 安装包与 sha256。

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PACKAGES, VERSION } from './package-meta.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const failures = []
const notes = []
function check(ok, message) {
  if (ok) notes.push('[ok] ' + message)
  else failures.push('[FAIL] ' + message)
}

// 1) 构建一致
const build = spawnSync(process.execPath, [path.join(here, 'build-packages.mjs'), '--check'], { encoding: 'utf8' })
check(build.status === 0, '生成物与 shared/ 一致' + (build.status === 0 ? '' : '：' + (build.stderr || build.stdout).trim()))

// 2) 语法
const syntaxTargets = []
for (const pkg of PACKAGES) {
  const dir = path.join(root, 'packages', pkg.name)
  for (const rel of ['client.js', 'index.js', 'lib/plugin.js', 'lib/package-info.js', 'lib/feature-checkin.js', 'lib/feature-keys.js', 'lib/feature-announcements.js', 'lib/errors.js']) {
    syntaxTargets.push(path.join(dir, rel))
  }
}
for (const file of syntaxTargets) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  check(res.status === 0, '语法 ' + path.relative(root, file))
}

// 3) 客户端 bundle 大小与关键内容
for (const pkg of PACKAGES) {
  const client = fs.readFileSync(path.join(root, 'packages', pkg.name, 'client.js'), 'utf8')
  check(client.includes('window.__ModuleLoader__.load({'), pkg.name + ' client.js 为 classic bundle')
  check(client.includes('"name": "' + pkg.name + '"'), pkg.name + ' client.js 注入包名')
  check(!/dangerouslySetInnerHTML|\.innerHTML\s*=|localStorage\s*[.[]|sessionStorage\s*[.[]|document\.cookie/.test(client), pkg.name + ' client.js 无危险 DOM/持久化 API')
  check(!/setInterval\s*\(|setTimeout\s*\(/.test(client), pkg.name + ' client.js 无定时器')
}

// 4) 敏感信息扫描（仓库源码/文档/安装包内文本）
const secretPatterns = [
  { name: 'nap token', re: /nap_[A-Za-z0-9_-]{20,}/ },
  { name: 'sk key', re: /sk-[A-Za-z0-9]{20,}/ },
  { name: 'github token', re: /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
]
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'dist') continue
      walk(full, out)
    } else if (/\.(js|mjs|cjs|json|md|yml|yaml|txt)$/.test(entry.name)) out.push(full)
  }
  return out
}
const scanFiles = walk(root)
let hits = 0
for (const file of scanFiles) {
  const text = fs.readFileSync(file, 'utf8')
  for (const pattern of secretPatterns) {
    if (pattern.re.test(text)) {
      failures.push('[FAIL] 疑似敏感信息：' + path.relative(root, file) + ' :: ' + pattern.name)
      hits += 1
    }
  }
}
check(hits === 0, '源码/文档无真实令牌、密钥或私钥（扫描 ' + scanFiles.length + ' 个文件）')

// 5) dist 安装包
const distDir = path.join(root, 'dist')
if (!fs.existsSync(distDir) || !fs.existsSync(path.join(distDir, 'SHA256SUMS.txt'))) {
  failures.push('[FAIL] dist/ 安装包尚未生成，请运行 node tools/pack.mjs')
} else {
  const sums = fs.readFileSync(path.join(distDir, 'SHA256SUMS.txt'), 'utf8')
  for (const pkg of PACKAGES) {
    const tgz = path.join(distDir, pkg.tgz)
    if (!fs.existsSync(tgz)) { failures.push('[FAIL] 缺少 dist/' + pkg.tgz); continue }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(tgz)).digest('hex')
    check(sums.includes(hash + '  ' + pkg.tgz), 'dist/' + pkg.tgz + ' sha256 与 SHA256SUMS.txt 一致')
    const list = spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8' })
    if (list.status !== 0) { failures.push('[FAIL] 无法列出 ' + pkg.tgz + '：' + list.stderr); continue }
    const entries = (list.stdout || '').split(/\r?\n/).filter(Boolean)
    check(list.status === 0 && entries.includes('package/package.json') && entries.includes('package/client.js') && entries.includes('package/lib/plugin.js'), 'dist/' + pkg.tgz + ' 内容完整（' + entries.length + ' 项）')
    check(entries.every((e) => e.startsWith('package/')), 'dist/' + pkg.tgz + ' 顶层为 package/')
    check(!entries.some((e) => /\.env|credential|\.bak|node_modules|test\//.test(e)), 'dist/' + pkg.tgz + ' 不含凭据/测试/临时文件')
  }
}

for (const line of notes) console.log(line)
if (failures.length) {
  for (const line of failures) console.error(line)
  console.error('[verify-static] 失败 ' + failures.length + ' 项')
  process.exit(1)
}
console.log('[verify-static] 全部通过（' + notes.length + ' 项检查，版本 ' + VERSION + '）')
