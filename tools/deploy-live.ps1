# Manually deploys origin/main to the live Edge Case server. Run it only when you decide to update the booth.
#
#   powershell -ExecutionPolicy Bypass -File tools\deploy-live.ps1            # deploy main
#   powershell -ExecutionPolicy Bypass -File tools\deploy-live.ps1 -Status    # show what would change, do nothing
#   powershell -ExecutionPolicy Bypass -File tools\deploy-live.ps1 -Restart   # restart even if server/ didn't change
#
# - The live server runs from a deploy-only clone (default <home>\edge-case-live). It is created on first run.
# - Only server/ changes need a restart. web/ and questions/ changes go live without one (web is served no-cache,
#   questions.json hot-reloads), so players keep their games.
# - A restart ENDS ALL GAMES IN PROGRESS (games live in memory). The script shows how many are active and asks first,
#   unless -Yes is given.
# - Logs are kept per start in <live>\server\data\logs\ (never overwritten).

param(
  [string]$LiveDir = (Join-Path $HOME 'edge-case-live'),
  [string]$Repo = 'https://github.com/dinofied/JetBrainsHackathon2026.git',
  [int]$Port = 8080,
  [switch]$Status,
  [switch]$Restart,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
function Write-Log($msg) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg) }

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
if (-not (Test-Path $node)) { throw 'Node.js not found. Install Node 20+ first.' }

if (-not (Test-Path (Join-Path $LiveDir '.git'))) {
  Write-Log "Cloning $Repo into $LiveDir"
  git clone --quiet --branch main $Repo $LiveDir
}

$serverDir = Join-Path $LiveDir 'server'
$dataDir = Join-Path $serverDir 'data'
$logDir = Join-Path $dataDir 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$pidFile = Join-Path $dataDir 'live.pid'

function Get-ServerProcess {
  if (Test-Path $pidFile) {
    $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node') { return $p }
  }
  return $null
}
function Get-Health {
  try { Invoke-RestMethod "http://localhost:$Port/api/health" -TimeoutSec 3 } catch { $null }
}
# Number of games in progress. The public health check no longer reports it, so ask the admin health check with the
# live clone's token (header only). Falls back to the old public field; $null means "unknown".
function Get-ActiveGames {
  $tokenFile = Join-Path $dataDir 'admin-token.txt'
  if (Test-Path $tokenFile) {
    $t = ([System.IO.File]::ReadAllText($tokenFile)).Trim()
    try { return (Invoke-RestMethod "http://localhost:$Port/api/admin/health" -Headers @{ 'x-admin-token' = $t } -TimeoutSec 3).activeGames } catch { }
  }
  $h = Get-Health
  if ($h -and $null -ne $h.activeGames) { return $h.activeGames }
  return $null
}
function Stop-Server {
  $p = Get-ServerProcess
  if ($p) { Write-Log "Stopping server (pid $($p.Id))"; Stop-Process -Id $p.Id -Force; Start-Sleep -Seconds 1 }
}
function Start-Server {
  $busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($busy) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$($busy[0].OwningProcess)"
    throw "Port $Port is already used by pid $($owner.ProcessId) ($($owner.CommandLine)). Stop it first."
  }
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $p = Start-Process -FilePath $node -ArgumentList 'src/index.js' -WorkingDirectory $serverDir `
       -RedirectStandardOutput (Join-Path $logDir "server-$stamp.log") `
       -RedirectStandardError (Join-Path $logDir "server-$stamp.err.log") -WindowStyle Hidden -PassThru
  Set-Content -Path $pidFile -Value $p.Id
  for ($i = 0; $i -lt 20 -and -not (Get-Health); $i++) { Start-Sleep -Milliseconds 500 }
  $h = Get-Health
  if (-not $h) { throw "Server did not come up. See $logDir\server-$stamp.err.log" }
  Write-Log "Server up (pid $($p.Id)), $($h.questions) questions, logs: $logDir\server-$stamp.*"
}

# --- what would change ---
git -C $LiveDir fetch --quiet origin main
$local = git -C $LiveDir rev-parse HEAD
$remote = git -C $LiveDir rev-parse origin/main
$changed = @()
if ($local -ne $remote) { $changed = @(git -C $LiveDir diff --name-only $local $remote) }
$needsRestart = $Restart -or [bool]($changed | Where-Object { $_ -like 'server/*' }) -or -not (Get-ServerProcess)
$active = Get-ActiveGames
$activeText = if ($null -eq $active) { "unknown" } else { $active }

Write-Log "Live: $(git -C $LiveDir log --oneline -1 $local)"
Write-Log "Main: $(git -C $LiveDir log --oneline -1 $remote)"
if ($changed.Count) { Write-Log "$($changed.Count) files change:"; $changed | ForEach-Object { Write-Host "    $_" } }
else { Write-Log 'Already up to date.' }
Write-Log ("Restart needed: {0}. Active games right now: {1}" -f $(if ($needsRestart) { 'YES (ends those games)' } else { 'no' }), $activeText)

if ($Status) { return }
if (-not $changed.Count -and -not $needsRestart) { return }

if ($needsRestart -and ($null -eq $active -or $active -gt 0) -and -not $Yes) {
  $a = Read-Host "Restart now and end $activeText game(s) in progress? (y/N)"
  if ($a -notmatch '^[yY]') { Write-Log 'Cancelled. Nothing changed.'; return }
}

if ($changed.Count) {
  git -C $LiveDir reset --quiet --hard origin/main
  Write-Log "Live clone now at $(git -C $LiveDir rev-parse --short HEAD)"
}
if ($needsRestart) { Stop-Server; Start-Server } else { Write-Log 'No restart needed: players keep their games.' }
