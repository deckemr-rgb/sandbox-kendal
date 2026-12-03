param(
    [string]$UiUrl = 'http://127.0.0.1:3040',
    [ValidateRange(1024, 65535)][int]$ReplayPort = 3141,
    [string]$EvidenceName = '',
    [switch]$County
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot/enter-env.ps1" -Root $Root
if (-not $EvidenceName) {
    $prefix = if ($County) { 'rev-county' } else { 'sb99' }
    $EvidenceName = $prefix + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
}
if ($EvidenceName -notmatch '^[A-Za-z0-9_-]+$' -or $ReplayPort -in @(3020, 3040, 3041)) {
    throw 'Pilih nama bukti sederhana dan port replay terpisah.'
}
if (Get-NetTCPConnection -State Listen -LocalPort $ReplayPort -ErrorAction SilentlyContinue) {
    throw "Port replay $ReplayPort sudah digunakan."
}
if (git -C $Root status --porcelain) { throw 'Gunakan checkout bersih untuk replay SHA yang sama.' }

$uiUri = [Uri]$UiUrl
if ($uiUri.Scheme -ne 'http' -or $uiUri.Host -ne '127.0.0.1' -or $uiUri.Port -in @(3020, $ReplayPort)) {
    throw 'Arahkan acceptance ke preview Sandbox pada loopback dan port UI yang berbeda.'
}

$evidence = Join-Path $Root ".evidence/$EvidenceName"
if (Test-Path -LiteralPath $evidence) { throw 'Pilih direktori bukti yang baru.' }
$database = Join-Path $evidence 'fresh-store'
New-Item -Path $database -ItemType Directory -Force | Out-Null
$savedEnvironment = @{}
foreach ($name in @('SANDBOX_ACCEPTANCE_URL', 'SANDBOX_EMPTY_API_URL', 'SANDBOX_EVIDENCE_DIR',
                    'SANDBOX_RUNTIME_DIR', 'SANDBOX_CODE_REF', 'SANDBOX_COUNTY_URL',
                    'SANDBOX_COUNTY_EMPTY_URL', 'SANDBOX_COUNTY_EVIDENCE')) {
    $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$codeRef = (git -C $Root rev-parse HEAD).Trim()
if ($LASTEXITCODE) { throw 'SHA Sandbox tidak tersedia.' }
if ($County) {
    $serving = (Invoke-RestMethod -Uri "$UiUrl/api/health" -TimeoutSec 10).code_ref
    if ($serving -notmatch '^[0-9a-f]{40}$') { throw 'Preview harus melaporkan commit Sandbox.' }
    git -C $Root diff --quiet $serving HEAD -- contracts engine service web
    if ($LASTEXITCODE) { throw 'Kode checkout berbeda dari versi yang sedang dilayani preview.' }
    $codeRef = $serving
}
$env:SANDBOX_ACCEPTANCE_URL = $UiUrl
$env:SANDBOX_EMPTY_API_URL = "http://127.0.0.1:$ReplayPort"
$env:SANDBOX_EVIDENCE_DIR = $evidence
$env:SANDBOX_RUNTIME_DIR = $database
$env:SANDBOX_CODE_REF = $codeRef

$python = Join-Path $Root '.venv/Scripts/python.exe'
$testPath = 'tests/acceptance'
if ($County) {
    $env:SANDBOX_COUNTY_URL = $UiUrl
    $env:SANDBOX_COUNTY_EMPTY_URL = $env:SANDBOX_EMPTY_API_URL
    $env:SANDBOX_COUNTY_EVIDENCE = $evidence
    $testPath = 'tests/acceptance/test_county_live.py'
}
$process = $null
Push-Location -LiteralPath $Root
try {
    $process = Start-Process -FilePath $python -ArgumentList @('-m','uvicorn','service.app:app','--host','127.0.0.1','--port',"$ReplayPort") -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$evidence/replay-api.stdout.log" -RedirectStandardError "$evidence/replay-api.stderr.log"
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        if ($process.HasExited) { throw "Proses replay berhenti. Baca $evidence/replay-api.stderr.log." }
        try {
            $ready = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$env:SANDBOX_EMPTY_API_URL/health").StatusCode -eq 200
        } catch {
            Start-Sleep -Milliseconds 500
        }
        if ($ready) { break }
    }
    if (-not $ready) { throw 'API replay gagal merespons.' }
    & $python -m pytest $testPath -q | Tee-Object -FilePath "$evidence/pytest-acceptance.log"
    if ($LASTEXITCODE) { throw "Acceptance belum lulus. Bukti di $evidence." }
    Write-Output "Bukti acceptance di $evidence"
} finally {
    Pop-Location
    Stop-SandboxListener $process $ReplayPort
    foreach ($name in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process')
    }
}
