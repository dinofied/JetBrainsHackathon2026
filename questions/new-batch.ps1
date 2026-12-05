# Creates (or overwrites) a batch file from a compact text source. Faster to write and review than raw JSON.
# Usage: powershell -ExecutionPolicy Bypass -File questions\new-batch.ps1 -Source my-batch.txt -Batch questions\batches\batch-06.json [-Unreviewed]
# Then run build.ps1 to validate and regenerate questions.json.
#
# Source syntax (one item per line; blank lines and lines starting with '#' are ignored):
#   Q <id> | <category> | <question text>        starts a question
#   <rarity 1-6> <Answer text> [= alias, alias]   one answer; aliases are lowercased; '=' is optional
# Example:
#   Q hw-component-001 | hardware | Name a part inside a computer.
#   1 CPU = processor, central processing unit
#   3 Heat sink = heatsink
param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Batch, [switch]$Unreviewed)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Esc([string]$s) { ($s | ConvertTo-Json) }

$questions = New-Object System.Collections.ArrayList
$cur = $null; $n = 0
foreach ($line in [IO.File]::ReadAllLines((Resolve-Path $Source), [Text.Encoding]::UTF8)) {
    $n++; $l = $line.Trim()
    if (-not $l -or $l.StartsWith('#')) { continue }
    if ($l -match '^Q\s+(\S+)\s*\|\s*([^|]+?)\s*\|\s*(.+)$') {
        $cur = [pscustomobject]@{ id = $Matches[1]; category = $Matches[2]; text = $Matches[3].Trim(); answers = (New-Object System.Collections.ArrayList) }
        [void]$questions.Add($cur); continue
    }
    if (-not $cur) { throw "line ${n}: answer before any Q line" }
    if ($l -notmatch '^([1-6])\s+(.+)$') { throw "line ${n}: expected '<rarity> <answer> [= aliases]': $l" }
    $r = [int]$Matches[1]; $rest = $Matches[2]
    $text = $rest; $aliases = @()
    $eq = $rest.IndexOf(' = ')
    if ($eq -ge 0) {
        $text = $rest.Substring(0, $eq)
        $aliases = @($rest.Substring($eq + 3) -split ',' | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ })
    }
    $text = $text.Trim()
    $aliases = @($aliases | Where-Object { $_ -ne $text.ToLowerInvariant() } | Select-Object -Unique)
    [void]$cur.answers.Add([pscustomobject]@{ text = $text; aliases = $aliases; rarity = $r })
}

$reviewed = if ($Unreviewed) { 'false' } else { 'true' }
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('{'); [void]$sb.AppendLine('  "questions": [')
for ($i = 0; $i -lt $questions.Count; $i++) {
    $q = $questions[$i]
    [void]$sb.AppendLine('    {')
    [void]$sb.AppendLine("      `"id`": $(Esc $q.id),"); [void]$sb.AppendLine("      `"text`": $(Esc $q.text),"); [void]$sb.AppendLine("      `"category`": $(Esc $q.category),")
    [void]$sb.AppendLine('      "answers": [')
    $src = @($q.answers); $ans = @(0..($src.Count - 1) | Sort-Object @{e = { $src[$_].rarity } }, @{e = { $_ } } | ForEach-Object { $src[$_] })
    for ($j = 0; $j -lt $ans.Count; $j++) {
        $a = $ans[$j]; $al = (@($a.aliases) | ForEach-Object { Esc $_ }) -join ', '; $c = if ($j -lt $ans.Count - 1) { ',' } else { '' }
        [void]$sb.AppendLine("        { `"text`": $(Esc $a.text), `"aliases`": [$al], `"rarity`": $($a.rarity) }$c")
    }
    [void]$sb.AppendLine('      ],'); [void]$sb.AppendLine("      `"reviewed`": $reviewed")
    $c = if ($i -lt $questions.Count - 1) { ',' } else { '' }; [void]$sb.AppendLine("    }$c")
}
[void]$sb.AppendLine('  ]'); [void]$sb.AppendLine('}')
$out = if (Test-Path $Batch) { (Resolve-Path $Batch).Path } else { [IO.Path]::GetFullPath($Batch) }
[IO.File]::WriteAllText($out, $sb.ToString(), $utf8)
Write-Host ("written: {0} ({1} questions, {2} answers)" -f $Batch, $questions.Count, (($questions | ForEach-Object { $_.answers.Count }) | Measure-Object -Sum).Sum)
