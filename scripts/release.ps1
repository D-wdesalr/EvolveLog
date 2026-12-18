# Evolve Log 发布脚本：构建两种产物 + 离线包体积闸门 + 打包 zip
# 用法：npm run release（或 powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1）

$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

$limitBytes = 300 * 1024
$offlineFile = Join-Path $repo 'dist-offline\index.html'

Write-Host '[release] 1/3 构建 dist（history 模式）'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'build 失败，发布中止' }

Write-Host '[release] 2/3 构建 dist-offline（单文件离线包）'
npm run build:single
if ($LASTEXITCODE -ne 0) { throw 'build:single 失败，发布中止' }

if (-not (Test-Path $offlineFile)) { throw "找不到离线包产物：$offlineFile" }

$size = (Get-Item $offlineFile).Length
if ($size -ge $limitBytes) {
  throw ('离线包 {0:N0} 字节，超过 300KB 上限（{1:N0} 字节），发布中止' -f $size, $limitBytes)
}

Write-Host ('[release] 3/3 打包（离线包 {0:N0} 字节 / 上限 {1:N0} 字节）' -f $size, $limitBytes)

$outDir = Join-Path $repo 'release'
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }

$zipPath = Join-Path $outDir ('evolve-log-offline-' + (Get-Date -Format 'yyyyMMdd') + '.zip')
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path $offlineFile -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host ('[release] 完成：{0}' -f $zipPath)
