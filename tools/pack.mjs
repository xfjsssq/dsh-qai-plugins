#!/usr/bin/env node
// 打包 4 个安装包到 dist/：<name>-<version>.tgz（顶层目录 package/，等价于 npm pack 产物），
// 并生成 dist/SHA256SUMS.txt。
//
// 不依赖 npm 发布流程；只把 package.json 的 files 列表 + package.json 本体打进包，
// 不包含测试、mock、评估脚本或任何凭据/临时文件。

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PACKAGES, VERSION } from './package-meta.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const distDir = path.join(root, 'dist')

function copyRecursive(src, dest) {
  const stat = fs.statSync(src)
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true })
    for (const entry of fs.readdirSync(src)) copyRecursive(path.join(src, entry), path.join(dest, entry))
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(src, dest)
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function runTar(args) {
  const result = spawnSync('tar', args, { encoding: 'utf8' })
  if (result.error) throw new Error('无法执行 tar：' + result.error.message)
  if (result.status !== 0) throw new Error('tar 失败：' + (result.stderr || result.stdout))
  return result.stdout
}

fs.mkdirSync(distDir, { recursive: true })
for (const existing of fs.readdirSync(distDir)) {
  if (existing.endsWith('.tgz')) fs.rmSync(path.join(distDir, existing), { force: true })
}

const lines = []
for (const pkg of PACKAGES) {
  const pkgDir = path.join(root, 'packages', pkg.name)
  const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'))
  if (manifest.name !== pkg.name || manifest.version !== VERSION) {
    throw new Error(pkg.name + ': package.json 与 package-meta 不一致，请先运行 node tools/build-packages.mjs')
  }
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'qai-pack-'))
  try {
    const packageRoot = path.join(stage, 'package')
    fs.mkdirSync(packageRoot, { recursive: true })
    copyRecursive(path.join(pkgDir, 'package.json'), path.join(packageRoot, 'package.json'))
    for (const entry of manifest.files) {
      const src = path.join(pkgDir, entry)
      if (!fs.existsSync(src)) throw new Error(pkg.name + ': files 中列出的 ' + entry + ' 不存在')
      copyRecursive(src, path.join(packageRoot, entry))
    }
    const tgzPath = path.join(distDir, pkg.tgz)
    runTar(['-czf', tgzPath, '-C', stage, 'package'])
    const hash = sha256(tgzPath)
    const size = fs.statSync(tgzPath).size
    lines.push(hash + '  ' + pkg.tgz)
    console.log('[pack] ' + pkg.tgz + '  ' + size + ' bytes  sha256=' + hash)
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
fs.writeFileSync(path.join(distDir, 'SHA256SUMS.txt'), lines.join('\n') + '\n', 'utf8')
console.log('[pack] 已写入 dist/SHA256SUMS.txt（' + lines.length + ' 个包，版本 ' + VERSION + '）')
