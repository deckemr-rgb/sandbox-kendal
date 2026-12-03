param(
    [string]$UiUrl = 'http://127.0.0.1:3040',
    [ValidateRange(1024, 65535)][int]$ReplayPort = 3141,
    [string]$EvidenceName = ('sb99-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot/enter-env.ps1" -Root $Root
if ($EvidenceName -notmatch '^[A-Za-z0-9_-]+$' -or $ReplayPort -in @(3020, 3040, 3041)) {
    throw 'Pilih nama bukti sederhana dan port replay terpisah.'
}
if (Get-NetTCPConnection -State Listen -LocalPort $ReplayPort -ErrorAction SilentlyContinue) {
    throw "Port replay $ReplayPort sudah digunakan."
}

$evidence = Join-Path $Root ".evidence/$EvidenceName"
if (Test-Path -LiteralPath $evidence) { throw 'Pilih direktori bukti yang baru.' }
$database = Join-Path $evidence 'fresh-store'
New-Item -Path $database -ItemType Directory -Force | Out-Null
$env:SANDBOX_ACCEPTANCE_URL = $UiUrl
$env:SANDBOX_EMPTY_API_URL = "http://127.0.0.1:$ReplayPort"
$env:SANDBOX_EVIDENCE_DIR = $evidence
$env:SANDBOX_RUNTIME_DIR = $database
$env:SANDBOX_CODE_REF = (git -C $Root rev-parse HEAD).Trim()
if ($LASTEXITCODE) { throw 'SHA Sandbox tidak tersedia.' }

$python = Join-Path $Root '.venv/Scripts/python.exe'
$process = Start-Process -FilePath $python -ArgumentList @('-m','uvicorn','service.app:app','--host','127.0.0.1','--port',"$ReplayPort") -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$evidence/replay-api.stdout.log" -RedirectStandardError "$evidence/replay-api.stderr.log"
Push-Location -LiteralPath $Root
try {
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
    & $python -m pytest tests/acceptance -q | Tee-Object -FilePath "$evidence/pytest-acceptance.log"
    if ($LASTEXITCODE) { throw "Acceptance belum lulus. Bukti di $evidence." }
    Write-Output "Bukti acceptance di $evidence"
} finally {
    Pop-Location
    if (-not $process.HasExited) { Stop-Process -InputObject $process }
}
