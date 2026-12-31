# Launch Content Clipper as a native Windows Desktop App (Electron + embedded FastAPI backend)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path "$Root\frontend\dist\index.html")) {
    Write-Host "Building studio UI..." -ForegroundColor Cyan
    Push-Location "$Root\frontend"
    npm run build
    Pop-Location
}

Write-Host "Launching Content Clipper Desktop App..." -ForegroundColor Green
Push-Location "$Root\desktop"
npm start
Pop-Location
