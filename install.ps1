# 安装 dsh-github-publish 到 DSH Desktop 的 web profile：
#   1) 复制包到 profiles\web\node_modules\dsh-github-publish（与官方包共享 profiles\node_modules 的依赖解析）
#   2) 在 profiles\web\cordis.patch.yml 追加 insert 条目（profile 级补丁层，随 HMR 热加载/重启生效）
# 用法：powershell -ExecutionPolicy Bypass -File install.ps1
param(
  [string]$ProfileDir = "$env:APPDATA\dsh-desktop\harness\profiles\web"
)

$ErrorActionPreference = 'Stop'

$src = $PSScriptRoot
$dest = Join-Path $ProfileDir 'node_modules\dsh-github-publish'
$patchFile = Join-Path $ProfileDir 'cordis.patch.yml'

if (-not (Test-Path $dest)) { New-Item -ItemType Directory -Path $dest -Force | Out-Null }
Copy-Item -Path (Join-Path $src 'package.json') -Destination (Join-Path $dest 'package.json') -Force
Copy-Item -Path (Join-Path $src 'cordis.patch.yml') -Destination (Join-Path $dest 'cordis.patch.yml') -Force
if (Test-Path (Join-Path $src 'lib')) {
  Remove-Item (Join-Path $dest 'lib') -Recurse -Force -ErrorAction SilentlyContinue
  Copy-Item -Path (Join-Path $src 'lib') -Destination (Join-Path $dest 'lib') -Recurse -Force
}

if (-not (Test-Path $patchFile)) {
  New-Item -ItemType File -Path $patchFile -Force | Out-Null
  Set-Content -Path $patchFile -Value "# dsh profile user layer`n"
}

$already = Select-String -Path $patchFile -Pattern 'id: github-publish' -Quiet
if (-not $already) {
  $entry = @"

# dsh-github-publish: 通过浏览器会话发布内容到 GitHub（工具: github_browser_connect / github_browser_disconnect / github_publish）
- insert:
    - id: github-publish
      name: file:///$($dest -replace '\\','/')/lib/index.js?v=1
"@
  Add-Content -Path $patchFile -Value $entry
  Write-Host "已向 $patchFile 追加 insert 条目"
} else {
  Write-Host "$patchFile 已包含 github-publish 条目，跳过（如需热重载新代码，把该条目 name 里的 ?v=N 版本号 +1）"
}

Write-Host "已安装到: $dest"
Write-Host "验证: 运行 test\smoke.mjs / test\connect.mjs；或在 GUI 里调用 github_browser_connect"
