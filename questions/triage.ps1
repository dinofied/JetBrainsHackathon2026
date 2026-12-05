# Lists answers players typed that matched nothing, grouped by question, so valid ones can be added.
# Usage: powershell -ExecutionPolicy Bypass -File questions\triage.ps1 [-QuestionId web-httpstatus-001] [-Min 1] [-Server http://localhost:8080]
# The admin token is read at runtime from server/data/admin-token.txt. Never copy it into /questions or any committed file.
param(
    [string]$QuestionId = '',
    [int]$Min = 1,
    [string]$Server = 'http://localhost:8080'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$tokenFile = Join-Path $root 'server\data\admin-token.txt'
if (-not (Test-Path $tokenFile)) { Write-Host "No token file at $tokenFile (is the server set up?)" -ForegroundColor Red; exit 1 }
$token = ([System.IO.File]::ReadAllText($tokenFile)).Trim()

$url = "$Server/api/admin/unmatched"
if ($QuestionId) { $url += "?questionId=$([uri]::EscapeDataString($QuestionId))" }
$resp = Invoke-RestMethod -Uri $url -Headers @{ 'x-admin-token' = $token }
$entries = @($resp)
if ($resp.PSObject.Properties.Name -contains 'entries') { $entries = @($resp.entries) }

# Load questions to show the question text.
$qfile = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'questions.json'
$qtext = @{}
foreach ($q in ([System.IO.File]::ReadAllText($qfile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).questions) { $qtext[$q.id] = $q.text }

$entries | Where-Object { $_.count -ge $Min } | Group-Object questionId | Sort-Object { -($_.Group | Measure-Object count -Sum).Sum } | ForEach-Object {
    Write-Host ""
    Write-Host ("== {0}  {1}" -f $_.Name, $qtext[$_.Name]) -ForegroundColor Cyan
    $_.Group | Sort-Object count -Descending | ForEach-Object {
        Write-Host ("  {0,4}x  {1}" -f $_.count, $(if ($_.normalized) { $_.normalized } else { $_.answer }))
    }
}
