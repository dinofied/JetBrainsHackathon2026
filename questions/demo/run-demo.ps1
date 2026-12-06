# Runs the demo game: the normal server and game, but with only the demo questions, on its own port
# and with its own data folder (leaderboard, saved games), so it never touches the real booth game.
#   powershell -ExecutionPolicy Bypass -File questions\demo\run-demo.ps1          # start on port 8081
#   powershell -ExecutionPolicy Bypass -File questions\demo\run-demo.ps1 -Reset   # empty the demo leaderboard first
param(
  [int]$Port = 8081,
  [switch]$Reset
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$data = Join-Path $repo 'server\data\demo'   # inside server/data/, which git ignores

if ($Reset -and (Test-Path $data)) {
  Remove-Item -Recurse -Force $data
  Write-Host 'Demo leaderboard and saved games cleared.'
}
New-Item -ItemType Directory -Force $data | Out-Null

$env:PORT = "$Port"
$env:QUESTIONS_FILE = Join-Path $PSScriptRoot 'questions.json'
$env:DATA_DIR = $data
$env:UNMATCHED_FILE = Join-Path $data 'unmatched.json'   # keep demo answers out of the real triage log
$env:VERDICT_CACHE_FILE = Join-Path $data 'verdict-cache.json'

Write-Host "Demo game: http://localhost:$Port   TV: http://localhost:$Port/tv   (Ctrl+C to stop)"
Set-Location (Join-Path $repo 'server')
node src/index.js
