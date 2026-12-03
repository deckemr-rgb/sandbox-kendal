param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ResolvedRoot = (Resolve-Path -LiteralPath $Root).Path
if ([IO.Path]::GetPathRoot($ResolvedRoot) -ne 'E:\') {
    throw "Sandbox requires a checkout on E: ($ResolvedRoot)."
}
foreach ($RelativePath in @('.cache/uv', '.cache/npm', '.cache/playwright', '.cache/py', '.tmp', '.runtime', '.evidence')) {
    New-Item -ItemType Directory -Path (Join-Path $ResolvedRoot $RelativePath) -Force | Out-Null
}
$env:TEMP = Join-Path $ResolvedRoot '.tmp'
$env:TMP = $env:TEMP
$env:UV_CACHE_DIR = Join-Path $ResolvedRoot '.cache/uv'
$env:UV_PYTHON_INSTALL_DIR = Join-Path $ResolvedRoot '.cache/python'
$env:UV_NO_MANAGED_PYTHON = '1'
$env:npm_config_cache = Join-Path $ResolvedRoot '.cache/npm'
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $ResolvedRoot '.cache/playwright'
$env:PYTHONPYCACHEPREFIX = Join-Path $ResolvedRoot '.cache/py'
$env:PYTHONPATH = Join-Path $ResolvedRoot 'engine/src'
$env:NEXT_TELEMETRY_DISABLED = '1'
if (-not $env:SANDBOX_RUNTIME_DIR) { $env:SANDBOX_RUNTIME_DIR = Join-Path $ResolvedRoot '.runtime' }

function Stop-SandboxListener([Diagnostics.Process]$Launcher, [int]$Port) {
    if ($null -eq $Launcher) { return }
    $bound = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
    foreach ($connection in $bound) {
        $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($connection.OwningProcess)"
        if ($owner -and ($owner.ProcessId -eq $Launcher.Id -or $owner.ParentProcessId -eq $Launcher.Id)) {
            Stop-Process -Id $owner.ProcessId -ErrorAction SilentlyContinue
        }
    }
    if (-not $Launcher.HasExited) { Stop-Process -InputObject $Launcher -ErrorAction SilentlyContinue }
}
