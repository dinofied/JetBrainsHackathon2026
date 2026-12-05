# Runs the Edge Case server from a dedicated "live" clone and keeps it in step with origin/main.
#
#   powershell -ExecutionPolicy Bypass -File tools\live-server.ps1 [-LiveDir C:\path\to\edge-case-live] [-Interval 30]
#
# - First run: clones the repo into -LiveDir (default: <your home>\edge-case-live).
# - Every -Interval seconds: git fetch. If origin/main moved, it fast-forwards the live clone.
#   * server/ changed      -> restarts the server (in-progress games are lost; they are kept in memory)
#   * web/ or questions/   -> no restart needed (web is served no-cache, questions.json hot-reloads)
# - If the server process dies, it is started again.
# - The live clone is deploy-only: never edit files in it. Work in your own checkout and push to main.
# Nothing on GitHub can run code on this machine: the script only pulls.
# Stop with Ctrl+C (the server keeps running; stop it with: Stop-Process -Id (Get-Content <LiveDir>\server\data\live.pid)).

param(
  [string]$LiveDir = (Join-Path $HOME 'edge-case-live'),
  [string]$Repo = 'https://github.com/dinofied/JetBrainsHackathon2026.git',
  [int]$Interval = 30,
  [int]$Port = 8080
)

$ErrorActionPreference = 'Stop'

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = Join-Path $env:ProgramFiles 'nodejs\node.exe' }
if (-not (Test-Path $node)) { throw 'Node.js not found. Install Node 20+ first.' }

function Write-Log($msg) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $msg) }

if (-not (Test-Path (Join-Path $LiveDir '.git'))) {
  Write-Log "Cloning $Repo into $LiveDir"
  git clone --quiet --branch main $Repo $LiveDir
}

$serverDir = Join-Path $LiveDir 'server'
$dataDir = Join-Path $serverDir 'data'
New-Item -ItemType Directory -Force $dataDir | Out-Null
$pidFile = Join-Path $dataDir 'live.pid'
$logFile = Join-Path $dataDir 'server.log'

function Get-ServerProcess {
  if (Test-Path $pidFile) {
    $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node') { return $p }
  }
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
  $p = Start-Process -FilePath $node -ArgumentList 'src/index.js' -WorkingDirectory $serverDir `
       -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err" -WindowStyle Hidden -PassThru
  Set-Content -Path $pidFile -Value $p.Id
  Write-Log "Server started (pid $($p.Id)) at commit $(git -C $LiveDir rev-parse --short HEAD); log: $logFile"
}

if (-not (Get-ServerProcess)) { Start-Server } else { Write-Log 'Server already running' }

$ips = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.PrefixOrigin -ne 'WellKnown' }).IPAddress
foreach ($ip in $ips) { Write-Log "Players: http://${ip}:$Port   TV: http://${ip}:$Port/tv" }
Write-Log "Watching origin/main every $Interval s. Ctrl+C to stop watching."

while ($true) {
  Start-Sleep -Seconds $Interval
  try {
    git -C $LiveDir fetch --quiet origin main
    $local = git -C $LiveDir rev-parse HEAD
    $remote = git -C $LiveDir rev-parse origin/main
    if ($local -ne $remote) {
      $changed = git -C $LiveDir diff --name-only $local $remote
      git -C $LiveDir reset --quiet --hard origin/main
      Write-Log "Updated to $(git -C $LiveDir rev-parse --short HEAD) ($(@($changed).Count) files changed)"
      if ($changed | Where-Object { $_ -like 'server/*' }) { Stop-Server; Start-Server }
    }
    if (-not (Get-ServerProcess)) { Write-Log 'Server was not running, starting it'; Start-Server }
  } catch {
    Write-Log "Update check failed: $($_.Exception.Message)"
  }
}
