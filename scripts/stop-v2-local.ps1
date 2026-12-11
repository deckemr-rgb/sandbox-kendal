$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$RecordPath = Join-Path $Root '.runtime\v2-local.json'
if (-not (Test-Path $RecordPath)) { 'Tidak ada catatan proses.'; return }
$Record = Get-Content $RecordPath -Raw | ConvertFrom-Json
foreach ($ProcessId in @($Record.ui_pid, $Record.api_pid)) {
    if ($ProcessId -and (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) { Stop-Process -Id $ProcessId -Force }
}
Remove-Item $RecordPath
'Proses yang dimulai start-v2-local.ps1 dihentikan.'
