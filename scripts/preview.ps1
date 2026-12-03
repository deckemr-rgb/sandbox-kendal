param(
    [ValidateRange(1024, 65535)][int]$UiPort = 3040,
    [ValidateRange(1024, 65535)][int]$ApiPort = 3041,
    [ValidatePattern("^[0-9a-f]{40}$")][string]$ReleaseRef
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot/enter-env.ps1" -Root $Root
if ($UiPort -eq $ApiPort -or 3020 -in @($UiPort, $ApiPort)) { throw 'Gunakan dua port Sandbox yang berbeda.' }
$Ui = "http://127.0.0.1:$UiPort"
$Api = "http://127.0.0.1:$ApiPort"
$env:SANDBOX_API_URL = $Api
$PreviewRecord = Join-Path $Root ".runtime/preview-$UiPort-$ApiPort.json"

function Wait-Http($Address, $Process) {
    for ($Attempt = 0; $Attempt -lt 60; $Attempt++) {
        if ($Process.HasExited) { throw "Proses $($Process.Id) berhenti sebelum $Address siap." }
        try {
            if ((Invoke-WebRequest -UseBasicParsing -Uri $Address -TimeoutSec 2).StatusCode -eq 200) { return }
        } catch {
            Start-Sleep -Milliseconds 500
        }
    }
    throw "Timeout akses $Address."
}

Push-Location -LiteralPath $Root
$ApiProcess = $null
$UiProcess = $null
try {
    foreach ($Port in @($UiPort, $ApiPort)) {
        if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) {
            throw "Port $Port sudah digunakan."
        }
    }
    if (git status --porcelain) { throw 'Commit perubahan Sandbox sebelum preview yang mematok SHA.' }
    $env:SANDBOX_CODE_REF = (git rev-parse HEAD).Trim()
    if ($LASTEXITCODE) { throw 'SHA Sandbox tidak tersedia.' }
    if ($ReleaseRef) {
        git diff --quiet $ReleaseRef HEAD -- contracts engine service web requirements.in requirements.lock.txt
        if ($LASTEXITCODE) { throw 'Sumber aplikasi berbeda dari revisi yang diminta.' }
        $env:SANDBOX_CODE_REF = $ReleaseRef
    }
    $Python = Join-Path $Root '.venv/Scripts/python.exe'
    $Node = (Get-Command node.exe).Source
    $ApiProcess = Start-Process -FilePath $Python -ArgumentList @('-m','uvicorn','service.app:app','--host','127.0.0.1','--port',"$ApiPort",'--timeout-keep-alive','185') -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$Root/.runtime/api-$ApiPort.stdout.log" -RedirectStandardError "$Root/.runtime/api-$ApiPort.stderr.log"
    Wait-Http "$Api/health" $ApiProcess
    $UiProcess = Start-Process -FilePath $Node -ArgumentList @('web/node_modules/next/dist/bin/next','start','web','-H','127.0.0.1','-p',"$UiPort") -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$Root/.runtime/ui-$UiPort.stdout.log" -RedirectStandardError "$Root/.runtime/ui-$UiPort.stderr.log"
    Wait-Http "$Ui/api/health" $UiProcess
    $BoundApi = (Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort $ApiPort).OwningProcess
    $Record = [ordered]@{ ui = $Ui; api = $Api; ui_pid = $UiProcess.Id; api_pid = $BoundApi;
                          api_launcher_pid = $ApiProcess.Id; code_ref = $env:SANDBOX_CODE_REF }
    $Record | ConvertTo-Json | Set-Content -LiteralPath $PreviewRecord -Encoding UTF8
    $Record | ConvertTo-Json
} catch {
    Stop-SandboxListener $UiProcess $UiPort
    Stop-SandboxListener $ApiProcess $ApiPort
    throw
} finally {
    Pop-Location
}
