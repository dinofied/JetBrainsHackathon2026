# Merges questions/batches/batch-*.json into questions/questions.json and validates the schema.
# Usage: powershell -ExecutionPolicy Bypass -File questions\build.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$batchDir = Join-Path $root 'batches'
$out = Join-Path $root 'questions.json'

$all = New-Object System.Collections.ArrayList
$errors = New-Object System.Collections.ArrayList
$ids = @{}

foreach ($f in (Get-ChildItem $batchDir -Filter 'batch-*.json' | Sort-Object Name)) {
    $raw = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
    try { $data = $raw | ConvertFrom-Json } catch { [void]$errors.Add("$($f.Name): invalid JSON: $_"); continue }
    foreach ($q in $data.questions) {
        $where = "$($f.Name) / $($q.id)"
        if (-not $q.id -or -not $q.text -or -not $q.category) { [void]$errors.Add("$where : missing id/text/category") }
        if ($ids.ContainsKey($q.id)) { [void]$errors.Add("$where : duplicate id") } else { $ids[$q.id] = $true }
        if ($q.reviewed -isnot [bool]) { [void]$errors.Add("$where : reviewed must be boolean") }
        $seen = @{}
        $texts = @{}
        foreach ($a in $q.answers) {
            if (-not $a.text) { [void]$errors.Add("$where : answer without text") ; continue }
            $tk = $a.text.ToLowerInvariant().Trim()
            if ($texts.ContainsKey($tk)) { [void]$errors.Add("$where : duplicate answer '$($a.text)'") } else { $texts[$tk] = $true }
            if ($a.rarity -isnot [int] -or $a.rarity -lt 1 -or $a.rarity -gt 6) { [void]$errors.Add("$where / $($a.text): rarity must be int 1-6") }
            $keys = @($a.text.ToLowerInvariant().Trim())
            foreach ($al in @($a.aliases)) {
                if ($null -eq $al) { continue }
                if ($al -cne $al.ToLowerInvariant()) { [void]$errors.Add("$where / $($a.text): alias '$al' not lowercase") }
                $keys += $al.Trim()
            }
            foreach ($k in ($keys | Select-Object -Unique)) {
                if ($seen.ContainsKey($k) -and $seen[$k] -ne $a.text) { [void]$errors.Add("$where : '$k' used by both '$($seen[$k])' and '$($a.text)'") }
                $seen[$k] = $a.text
            }
        }
        [void]$all.Add($q)
    }
}

if ($errors.Count -gt 0) {
    $errors | ForEach-Object { Write-Host "ERROR: $_" -ForegroundColor Red }
    Write-Host "Build FAILED, questions.json not written." -ForegroundColor Red
    exit 1
}

# Emit JSON by hand so single-element arrays stay arrays and the output is compact and readable.
function Esc([string]$s) { ($s | ConvertTo-Json) }
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('{')
[void]$sb.AppendLine('  "version": 1,')
[void]$sb.AppendLine('  "questions": [')
for ($i = 0; $i -lt $all.Count; $i++) {
    $q = $all[$i]
    [void]$sb.AppendLine('    {')
    [void]$sb.AppendLine("      `"id`": $(Esc $q.id),")
    [void]$sb.AppendLine("      `"text`": $(Esc $q.text),")
    [void]$sb.AppendLine("      `"category`": $(Esc $q.category),")
    [void]$sb.AppendLine('      "answers": [')
    $ans = @($q.answers)
    for ($j = 0; $j -lt $ans.Count; $j++) {
        $a = $ans[$j]
        $al = (@($a.aliases) | Where-Object { $null -ne $_ } | ForEach-Object { Esc $_ }) -join ', '
        $comma = if ($j -lt $ans.Count - 1) { ',' } else { '' }
        [void]$sb.AppendLine("        { `"text`": $(Esc $a.text), `"aliases`": [$al], `"rarity`": $($a.rarity) }$comma")
    }
    [void]$sb.AppendLine('      ],')
    [void]$sb.AppendLine("      `"reviewed`": $(([string]$q.reviewed).ToLower())")
    $comma = if ($i -lt $all.Count - 1) { ',' } else { '' }
    [void]$sb.AppendLine("    }$comma")
}
[void]$sb.AppendLine('  ]')
[void]$sb.AppendLine('}')

# Write atomically (temp file + move) so the server's file watcher never sees a half-written file.
$tmp = "$out.tmp"
[System.IO.File]::WriteAllText($tmp, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))
Move-Item -Force $tmp $out

$reviewed = @($all | Where-Object { $_.reviewed }).Count
Write-Host "OK: $($all.Count) questions written ($reviewed reviewed) -> $out"
foreach ($q in $all) {
    $hist = 1..6 | ForEach-Object { $r = $_; @($q.answers | Where-Object { $_.rarity -eq $r }).Count }
    Write-Host ("  {0,-22} answers={1,3}  by rarity 1-6: {2}  reviewed={3}" -f $q.id, @($q.answers).Count, ($hist -join '/'), $q.reviewed)
}
