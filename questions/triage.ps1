# Lists answers players typed that matched nothing, grouped by question, so valid ones can be added.
# Usage: powershell -ExecutionPolicy Bypass -File questions\triage.ps1 [-QuestionId web-httpstatus-001] [-Min 1]
#        [-Server http://localhost:8080] [-TokenFile <path>]
# Token lookup (read at runtime only): -TokenFile, else the live deploy clone ~/edge-case-live/server/data/admin-token.txt,
# else this checkout's server/data/admin-token.txt. Never copy the token into /questions or any committed file.
param(
    [string]$QuestionId = '',
    [int]$Min = 1,
    [string]$Server = 'http://localhost:8080',
    [string]$TokenFile = ''
)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
if (-not $TokenFile) {
    $candidates = @((Join-Path $HOME 'edge-case-live\server\data\admin-token.txt'), (Join-Path $root 'server\data\admin-token.txt'))
    $TokenFile = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $TokenFile) { Write-Host "No admin token found. Looked in:`n  $($candidates -join "`n  ")`nPass -TokenFile <path>." -ForegroundColor Red; exit 1 }
}
if (-not (Test-Path $TokenFile)) { Write-Host "No token file at $TokenFile" -ForegroundColor Red; exit 1 }
Write-Host "Using token file: $TokenFile" -ForegroundColor DarkGray
$token = ([System.IO.File]::ReadAllText($TokenFile)).Trim()

$url = "$Server/api/admin/unmatched"
if ($QuestionId) { $url += "?questionId=$([uri]::EscapeDataString($QuestionId))" }
$resp = Invoke-RestMethod -Uri $url -Headers @{ 'x-admin-token' = $token }
$entries = @($resp)
if ($resp.PSObject.Properties.Name -contains 'entries') { $entries = @($resp.entries) }

# Load questions to show the question text.
$qfile = Join-Path $here 'questions.json'
$qtext = @{}
foreach ($q in ([System.IO.File]::ReadAllText($qfile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).questions) { $qtext[$q.id] = $q.text }

$entries | Where-Object { $_.count -ge $Min } | Group-Object questionId | Sort-Object { -($_.Group | Measure-Object count -Sum).Sum } | ForEach-Object {
    Write-Host ""
    Write-Host ("== {0}  {1}" -f $_.Name, $qtext[$_.Name]) -ForegroundColor Cyan
    $_.Group | Sort-Object count -Descending | ForEach-Object {
        Write-Host ("  {0,4}x  {1}" -f $_.count, $(if ($_.normalized) { $_.normalized } else { $_.answer }))
    }
}
