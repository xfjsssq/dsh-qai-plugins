#Requires -Version 7.0
<#
.SYNOPSIS
    在已获用户授权并完成 GitHub 登录（gh auth login）后，把本仓库推到 GitHub 并创建 Release（上传 4 个 .tgz 与 SHA256SUMS.txt）。

.DESCRIPTION
    本脚本不接收、不读取、不打印任何 GitHub token；只调用已登录的 gh CLI。
    如果 `gh auth status` 未登录，会直接退出并提示先由用户完成授权。

    步骤：
      1. 校验 gh 已登录、仓库干净、4 个安装包与 SHA256SUMS.txt 存在
      2. 若远程仓库不存在则创建（默认私有，可 -Public 改为公开），添加/校正 origin
      3. 推送当前分支到 main，推送 tag v<Version>
      4. 创建或更新 Release，上传 dist/*.tgz 与 dist/SHA256SUMS.txt

.EXAMPLE
    pwsh -File tools\publish-github.ps1
    pwsh -File tools\publish-github.ps1 -Public -Version 0.1.0
#>
[CmdletBinding()]
param(
    [string]$Repo = 'xfjsssq/dsh-qai-plugins',
    [string]$Version = '0.3.0',
    [switch]$Public,
    [switch]$SkipRelease
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$DistDir = Join-Path $RepoRoot 'dist'
$Tag = "v$Version"
$NoteFile = Join-Path $RepoRoot "docs\release-notes-$Tag.md"

function Fail([string]$Message, [int]$Code = 1) {
    Write-Host "[x] $Message" -ForegroundColor Red
    exit $Code
}
function Say([string]$Message) { Write-Host $Message }
function Good([string]$Message) { Write-Host "[ok] $Message" -ForegroundColor Green }

Say "仓库目录 : $RepoRoot"
Say "目标仓库 : https://github.com/$Repo"
Say "版本标签 : $Tag"

# 1) gh 登录状态（不会打印 token）
$gh = Get-Command gh -ErrorAction SilentlyContinue
if (-not $gh) { Fail '未找到 GitHub CLI（gh）。请先安装 gh 并运行 gh auth login 完成授权。' 2 }
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
    Fail '本机尚未登录 GitHub（gh auth status 返回未登录）。请由用户本人运行 `gh auth login` 完成授权后再重新执行本脚本；本脚本不会索要或打印任何令牌。' 2
}
Good 'gh 已登录'

# 2) 安装包与校验文件
$sumsPath = Join-Path $DistDir 'SHA256SUMS.txt'
if (-not (Test-Path -LiteralPath $sumsPath)) { Fail "缺少 $sumsPath，请先运行 node tools/pack.mjs" 3 }
$assets = @($sumsPath)
foreach ($pkg in @('dsh-qai-checkin', 'dsh-qai-announcements', 'dsh-qai-keys', 'dsh-qai-subscription', 'dsh-qai-usage', 'dsh-qai-all')) {
    $tgz = Join-Path $DistDir "$pkg-$Version.tgz"
    if (-not (Test-Path -LiteralPath $tgz)) { Fail "缺少安装包 $tgz，请先运行 node tools/pack.mjs" 3 }
    $assets += $tgz
}
Good ("安装包齐全：" + (($assets | ForEach-Object { Split-Path -Leaf $_ }) -join ', '))

# 3) git 状态
if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) {
    Fail '仓库尚未初始化 git，请先在仓库目录执行 git init 并提交。' 4
}
$dirty = (& git -C $RepoRoot status --porcelain) -join "`n"
if ($dirty.Trim()) { Fail "工作区有未提交改动，请先提交后再发布：`n$dirty" 4 }
$branch = (& git -C $RepoRoot rev-parse --abbrev-ref HEAD).Trim()
if (-not $branch -or $branch -eq 'HEAD') { $branch = 'main' }
if ($branch -ne 'main') {
    & git -C $RepoRoot branch -M main
    if ($LASTEXITCODE -ne 0) { Fail '无法把当前分支重命名为 main' 4 }
    $branch = 'main'
}
Good "git 工作区干净（分支 $branch）"

# 4) 远程仓库（先建远程仓库，再配置 origin，避免 --source/--remote 与已有 origin 冲突）
& gh repo view $Repo *> $null
if ($LASTEXITCODE -ne 0) {
    $visibility = if ($Public) { '--public' } else { '--private' }
    Say "远程仓库不存在，创建 $Repo（$visibility）..."
    & gh repo create $Repo $visibility --description 'Q AI 小助手 DSH 插件：签到 / 公告 / 密钥 / 订阅 / 用量 五个独立插件 + 合集'
    if ($LASTEXITCODE -ne 0) { Fail 'gh repo create 失败' 5 }
}
$origin = (& git -C $RepoRoot remote get-url origin 2>$null)
if ($LASTEXITCODE -ne 0 -or -not $origin) {
    & git -C $RepoRoot remote add origin "https://github.com/$Repo.git"
} elseif ($origin.Trim() -ne "https://github.com/$Repo.git") {
    & git -C $RepoRoot remote set-url origin "https://github.com/$Repo.git"
}
Good "远程仓库就绪：https://github.com/$Repo"

# 5) 推送 main 与 tag
& git -C $RepoRoot push -u origin main
if ($LASTEXITCODE -ne 0) { Fail 'git push main 失败' 6 }
$existingTag = (& git -C $RepoRoot tag --list $Tag)
if (-not $existingTag) {
    & git -C $RepoRoot tag -a $Tag -m "dsh-qai-plugins $Version"
    if ($LASTEXITCODE -ne 0) { Fail "创建 tag $Tag 失败" 6 }
}
& git -C $RepoRoot push origin $Tag
if ($LASTEXITCODE -ne 0) { Fail "git push $Tag 失败" 6 }
Good "已推送 main 与 $Tag"

if ($SkipRelease) { Good '已跳过 Release（-SkipRelease）'; exit 0 }

# 6) Release
$notesArgs = @()
if (Test-Path -LiteralPath $NoteFile) { $notesArgs = @('--notes-file', $NoteFile) } else { $notesArgs = @('--notes', "Q AI 小助手 DSH 插件 $Version：签到版 / 公告版 / 密钥版 / 订阅版 / 用量版 / 合集，6 个 .tgz 安装包与 SHA256SUMS.txt。") }
& gh release view $Tag --repo $Repo *> $null
if ($LASTEXITCODE -eq 0) {
    Say "Release $Tag 已存在，上传/覆盖附件..."
    & gh release upload $Tag @assets --repo $Repo --clobber
    if ($LASTEXITCODE -ne 0) { Fail 'gh release upload 失败' 7 }
} else {
    # 先建 Release（不附附件）再逐个上传，便于网络抖动时定位失败文件并安全重试。
    & gh release create $Tag --repo $Repo --title "Q AI 小助手 DSH 插件 $Version" --target main @notesArgs
    if ($LASTEXITCODE -ne 0) { Fail 'gh release create 失败' 7 }
    foreach ($asset in $assets) {
        Say "上传附件：$(Split-Path -Leaf $asset)"
        & gh release upload $Tag $asset --repo $Repo --clobber
        if ($LASTEXITCODE -ne 0) { Fail "上传附件失败：$asset" 7 }
    }
}
Good "Release 已发布：https://github.com/$Repo/releases/tag/$Tag"
