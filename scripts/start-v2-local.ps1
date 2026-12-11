param(
    [ValidateRange(1024, 65535)][int]$UiPort = 3150,
    [ValidateRange(1024, 65535)][int]$ApiPort = 3160,
    [string]$RuntimeDir,
    [switch]$SkipBuild
)
# Menjalankan Sandbox Kendal v2 di localhost untuk dicoba pemilik.
# Port 3020, 3040, 3041 dilarang. Hanya proses yang dimulai skrip ini yang dicatat dan dihentikan oleh stop-v2-local.ps1.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot/enter-env.ps1" -Root $Root
foreach ($Port in @($UiPort, $ApiPort)) {
    if ($Port -in 3020, 3040, 3041) { throw "Port $Port dilarang." }
    if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw "Port $Port sudah dipakai." }
}
if (-not $RuntimeDir) { $RuntimeDir = Join-Path $Root '.runtime-demo-v2' }
New-Item -ItemType Directory -Force $RuntimeDir | Out-Null
$Api = "http://127.0.0.1:$ApiPort"
$Ui = "http://127.0.0.1:$UiPort"
$env:SANDBOX_API_URL = $Api
$env:SANDBOX_RUNTIME_DIR = $RuntimeDir
$env:SANDBOX_DATA_DIR = Join-Path $Root 'data-kendal'
$env:SANDBOX_BPS_PACKAGES = Join-Path $Root 'hasil-bps\kendal\2021-2025'
$env:REVC_RUNTIME_DIR = Join-Path $Root '.runtime\dec-revc'
$env:PYTHONPATH = "$Root;$Root\engine\src"
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:SANDBOX_CODE_REF = (git -C $Root rev-parse HEAD).Trim()

function Wait-Http($Address, $Process) {
    for ($Attempt = 0; $Attempt -lt 120; $Attempt++) {
        if ($Process.HasExited) { throw "Proses $($Process.Id) berhenti sebelum $Address siap." }
        try { if ((Invoke-WebRequest -UseBasicParsing -Uri $Address -TimeoutSec 3).StatusCode -eq 200) { return } }
        catch { Start-Sleep -Milliseconds 500 }
    }
    throw "Timeout akses $Address."
}

if (-not $SkipBuild) {
    Push-Location (Join-Path $Root 'web')
    $Ep = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & node node_modules/next/dist/bin/next build --webpack 2>&1 | Select-Object -Last 3; if ($LASTEXITCODE) { throw 'Build web gagal.' } } finally { $ErrorActionPreference = $Ep; Pop-Location }
}
$Python = Join-Path $Root '.venv\Scripts\python.exe'
$Node = (Get-Command node.exe).Source
$ApiProcess = Start-Process -FilePath $Python -ArgumentList @('-m', 'uvicorn', 'service.app:app', '--host', '127.0.0.1', '--port', "$ApiPort") `
    -WorkingDirectory $Root -WindowStyle Hidden -PassThru
Wait-Http "$Api/health" $ApiProcess
$UiProcess = Start-Process -FilePath $Node -ArgumentList @('web/node_modules/next/dist/bin/next', 'start', 'web', '-H', '127.0.0.1', '-p', "$UiPort") `
    -WorkingDirectory $Root -WindowStyle Hidden -PassThru
Wait-Http "$Ui/api/health" $UiProcess
$Record = [ordered]@{ ui = $Ui; api = $Api; ui_pid = $UiProcess.Id; api_pid = $ApiProcess.Id; runtime = $RuntimeDir; code_ref = $env:SANDBOX_CODE_REF }
$Record | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Root '.runtime\v2-local.json')
"Sandbox Kendal v2 berjalan: $Ui (API $Api)"
