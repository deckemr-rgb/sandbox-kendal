param(
    [string]$Python = '',
    [switch]$SkipBrowser
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot/enter-env.ps1" -Root $Root
Push-Location -LiteralPath $Root
try {
    if (-not $Python) { $Python = '3.12' }
    uv venv --python $Python --no-python-downloads --allow-existing .venv
    if ($LASTEXITCODE) { throw 'Pembuatan virtual environment gagal.' }
    uv pip sync --python .venv/Scripts/python.exe --require-hashes requirements.lock.txt
    if ($LASTEXITCODE) { throw 'Instalasi dependensi Python gagal.' }
    npm.cmd --prefix web ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Instalasi dependensi web gagal.' }
    if (-not $SkipBrowser) {
        node web/node_modules/@playwright/test/cli.js install chromium
        if ($LASTEXITCODE) { throw 'Instalasi Chromium gagal.' }
    }
} finally {
    Pop-Location
}
