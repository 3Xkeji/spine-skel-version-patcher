<#
.SYNOPSIS
    安装 / 卸载 Spine 骨骼版本修复插件。

.DESCRIPTION
    优先使用 VS Code 官方 CLI（code --install-extension）安装 VSIX；
    找不到 CLI 时，退回到「把文件复制进扩展目录」的方式。

.EXAMPLE
    pwsh -File .\install.ps1
    powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
#>

[CmdletBinding()]
param(
    [string] $Vsix,
    [switch] $Uninstall
)

$ErrorActionPreference = 'Stop'

$ExtensionId = 'local-tools.spine-skel-version-patcher'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExtensionsRoot = Join-Path $env:USERPROFILE '.vscode\extensions'

function Find-Vsix {
    if ($Vsix) {
        if (-not (Test-Path $Vsix)) { throw "找不到 VSIX：$Vsix" }
        return (Resolve-Path $Vsix).Path
    }
    $candidate = Get-ChildItem -Path $Here -Filter 'spine-skel-version-patcher-*.vsix' -File |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $candidate) { throw "当前目录没有 .vsix，请先运行：node tools\make-vsix.js" }
    return $candidate.FullName
}

function Get-CodeCli {
    $command = Get-Command 'code' -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    return $null
}

function Write-Step($text) { Write-Host "→ $text" -ForegroundColor Cyan }

if ($Uninstall) {
    $cli = Get-CodeCli
    if ($cli) {
        Write-Step "使用 VS Code CLI 卸载 $ExtensionId"
        & $cli --uninstall-extension $ExtensionId
    }
    $installed = Get-ChildItem -Path $ExtensionsRoot -Directory -Filter "$ExtensionId-*" -ErrorAction SilentlyContinue
    foreach ($dir in $installed) {
        Write-Step "删除目录 $($dir.Name)"
        Remove-Item $dir.FullName -Recurse -Force
    }
    Write-Host '卸载完成，重启 VS Code 生效。' -ForegroundColor Green
    return
}

$vsixPath = Find-Vsix
$cli = Get-CodeCli

if ($cli) {
    Write-Step "使用 VS Code CLI 安装 $(Split-Path -Leaf $vsixPath)"
    & $cli --install-extension $vsixPath --force
    if ($LASTEXITCODE -ne 0) { throw "code --install-extension 失败（退出码 $LASTEXITCODE）" }
    Write-Host '安装成功，完全退出 VS Code 再打开即可生效。' -ForegroundColor Green
    return
}

# 回退：解压 VSIX 到扩展目录
Write-Warning '没找到 code 命令，改为手工复制到扩展目录。'
$packageJson = Get-Content -Raw -Encoding UTF8 (Join-Path $Here 'package.json') | ConvertFrom-Json
$target = Join-Path $ExtensionsRoot ("$ExtensionId-" + $packageJson.version)

if (Test-Path $target) {
    Write-Step "清理旧目录 $target"
    Remove-Item $target -Recurse -Force
}

Write-Step "解压到 $target"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp = Join-Path $env:TEMP ('spine-skel-' + [guid]::NewGuid().ToString('N'))
[System.IO.Compression.ZipFile]::ExtractToDirectory($vsixPath, $temp)
Copy-Item (Join-Path $temp 'extension\*') $target -Recurse -Force
Remove-Item $temp -Recurse -Force

Write-Host '安装完成。若扩展列表里看不到，请改用官方 VSIX 安装方式（扩展面板 → 从 VSIX 安装）。' -ForegroundColor Yellow
