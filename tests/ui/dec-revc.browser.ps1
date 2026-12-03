param([switch]$Missing, [int]$Port = 3186, [string]$Grep = '')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if ((Get-Location).Path -ne $root -or [IO.Path]::GetPathRoot($root) -ne 'E:\') {
    throw "Start from the REV-C worktree at $root."
}
. "$root/scripts/enter-env.ps1" -Root $root
if ($Port -in 3020,3040,3041 -or (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)) {
    throw "Choose a private available port."
}
$env:PLAYWRIGHT_BROWSERS_PATH = 'E:/sandbox-kendal/.cache/playwright'
$env:REVC_TEST_URL = "http://127.0.0.1:$Port"
$env:SANDBOX_API_URL = 'http://127.0.0.1:3188'
$env:SANDBOX_RUNTIME_DIR = "$root/.runtime/dec-revc"
if (-not $env:REVC_RUNTIME_DIR) { $env:REVC_RUNTIME_DIR = $env:SANDBOX_RUNTIME_DIR }
if ($Missing) {
    $env:REVC_MISSING_TEST = '1'
    $env:SANDBOX_ATLAS_ROOT = "$root/.runtime/dec-revc/empty-atlas"
    $env:REVC_RUNTIME_DIR = "$root/.runtime/dec-revc/empty-runtime"
    if (-not $Grep) { $Grep = 'unavailable Atlas' }
} else {
    $env:REVC_MISSING_TEST = '0'
    $env:SANDBOX_ATLAS_ROOT = 'E:/atlas-kendal-runtime'
}
$kind = if ($Missing) { 'missing' } else { 'real' }
$route = Join-Path $root 'web/app/wilayah-data/dec-revc-test'
if (Test-Path -LiteralPath $route) { throw "Temporary browser harness already exists: $route" }
$directory = "$root/.evidence/dec-revc"
New-Item -ItemType Directory -Path $directory -Force | Out-Null
$process = $null
try {
    New-Item -ItemType Directory -Path $route | Out-Null
    Copy-Item -LiteralPath "$PSScriptRoot/dec-revc.page.fixture.txt" -Destination (Join-Path $route 'page.tsx')
    $launch = @{
        FilePath = (Get-Command node.exe).Source
        ArgumentList = @('web/node_modules/next/dist/bin/next','dev','web','--webpack','-H','127.0.0.1','-p',"$Port")
        WorkingDirectory = $root
        WindowStyle = 'Hidden'
        PassThru = $true
        RedirectStandardOutput = "$directory/$kind.stdout.log"
        RedirectStandardError = "$directory/$kind.stderr.log"
    }
    $process = Start-Process @launch
    $ready = $false
    for ($i = 0; $i -lt 70; $i++) {
        if ($process.HasExited) { throw "Preview stopped. See $directory/$kind.stderr.log." }
        try {
            $ready = (Invoke-WebRequest -Uri "$env:REVC_TEST_URL/wilayah-data/indeks" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200
        } catch { Start-Sleep -Milliseconds 500 }
        if ($ready) { break }
    }
    if (-not $ready) { throw "Preview did not start on $Port." }
    $testArgs = @('test','-c','tests/ui/dec-revc.playwright.cjs')
    if ($Grep) { $testArgs += @('-g',$Grep) }
    node web/node_modules/@playwright/test/cli.js @testArgs
    if ($LASTEXITCODE) { throw "REV-C browser tests failed. See $directory/browser-$kind." }
} finally {
    Stop-SandboxListener $process $Port
    if (Test-Path -LiteralPath (Join-Path $route 'page.tsx')) { Remove-Item -LiteralPath (Join-Path $route 'page.tsx') }
    if ((Test-Path -LiteralPath $route) -and -not (Get-ChildItem -LiteralPath $route -Force)) { Remove-Item -LiteralPath $route }
    foreach ($file in @('web/.next/dev/types/app/wilayah-data/dec-revc-test/page.ts','web/.next/dev/types/validator.ts')) {
        $generated = Join-Path $root $file
        if ((Test-Path -LiteralPath $generated -PathType Leaf) -and
            (Select-String -LiteralPath $generated -SimpleMatch 'dec-revc-test' -Quiet)) {
            Remove-Item -LiteralPath $generated
        }
    }

}
