# Applies a plain-text "ops" file to a batch file (used to merge reviewer feedback and live-event additions).
# Usage: powershell -ExecutionPolicy Bypass -File questions\apply-ops.ps1 -Batch batches\batch-04.json -Ops ops.txt [-DryRun]
# Ops syntax (one per line; '#' comments; <ref> = answer text, any alias, or text without "()" / " (...)" suffix, case-insensitive):
#   Q <question-id>                      select question
#   WORDING <new question text>
#   REVIEWED                             set reviewed=true on current question
#   RARITY <ref> = N
#   DROP <ref>
#   RENAME <ref> = New Text
#   RMALIAS <ref> = a, b
#   ALIAS <ref> = a, b                   (colliding aliases are skipped)
#   SPLIT <alias> FROM <ref> AS <Text> = N   (remove alias from ref, add it as its own answer)
#   ADD <Text> | a, b | N                (skipped if Text collides; colliding aliases dropped)
param([Parameter(Mandatory)][string]$Batch, [Parameter(Mandatory)][string]$Ops, [switch]$DryRun)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$data = [IO.File]::ReadAllText((Resolve-Path $Batch), [Text.Encoding]::UTF8) | ConvertFrom-Json
$qs = @{}
foreach ($q in $data.questions) {
    $list = New-Object System.Collections.ArrayList
    foreach ($a in $q.answers) { [void]$list.Add([pscustomobject]@{ text = $a.text; aliases = [System.Collections.ArrayList]@(@($a.aliases) | Where-Object { $_ }); rarity = [int]$a.rarity }) }
    $q.answers = $list
    $qs[$q.id] = $q
}
function Norm([string]$s) { $s.ToLowerInvariant().Trim() }
function Keys($q, $except) {
    $h = @{}
    foreach ($a in $q.answers) { if ($a -eq $except) { continue }; $h[(Norm $a.text)] = $a; foreach ($al in $a.aliases) { $h[(Norm $al)] = $a } }
    $h
}
function Find($q, [string]$ref) {
    $r = Norm $ref
    foreach ($a in $q.answers) { if ((Norm $a.text) -eq $r) { return $a } }
    foreach ($a in $q.answers) { if (@($a.aliases | ForEach-Object { Norm $_ }) -contains $r) { return $a } }
    foreach ($a in $q.answers) { $t = Norm $a.text; $t2 = ($t -replace '\(\)$', '') -replace '\s*\(.*\)$', ''; if ($t2 -eq $r -or $t2 -eq ($r -replace '\(\)$', '')) { return $a } }
    return $null
}
function SplitList([string]$s) { @($s -split ',' | ForEach-Object { (Norm $_) } | Where-Object { $_ -and $_ -ne '(none)' -and $_ -ne 'none' -and $_ -ne '-' }) }
function AddAliases($q, $a, $list) {
    $keys = Keys $q $a
    foreach ($al in $list) {
        if ($al -eq (Norm $a.text) -or ($a.aliases -contains $al)) { continue }
        if ($keys.ContainsKey($al)) { $script:log += "  skip alias '$al' on '$($a.text)': used by '$($keys[$al].text)'"; continue }
        [void]$a.aliases.Add($al); $keys[$al] = $a
    }
}
$script:log = @(); $cur = $null; $n = 0; $counts = @{}
foreach ($line in [IO.File]::ReadAllLines((Resolve-Path $Ops), [Text.Encoding]::UTF8)) {
    $l = $line.Trim(); $n++
    if (-not $l -or $l.StartsWith('#')) { continue }
    $op, $rest = $l -split '\s+', 2
    $op = $op.ToUpperInvariant()
    if ($op -eq 'Q') { $cur = $qs[$rest.Trim()]; if (-not $cur) { throw "line ${n}: unknown question '$rest'" }; continue }
    if (-not $cur) { throw "line ${n}: no question selected" }
    $counts[$op] = 1 + [int]$counts[$op]
    switch ($op) {
        'WORDING' { $cur.text = $rest.Trim() }
        'REVIEWED' { $cur.reviewed = $true }
        'RARITY' { $ref, $v = $rest -split '\s=\s', 2; $a = Find $cur $ref; if ($a) { $a.rarity = [int]$v.Trim() } else { $script:log += "  [$($cur.id)] RARITY: no answer '$ref'" } }
        'RENAME' { $ref, $v = $rest -split '\s=\s', 2; $a = Find $cur $ref; $v = $v.Trim()
            if (-not $a) { $script:log += "  [$($cur.id)] RENAME: no answer '$ref'"; break }
            $k = Keys $cur $a; if ($k.ContainsKey((Norm $v))) { $script:log += "  [$($cur.id)] RENAME: '$v' exists, dropping '$($a.text)'"; $cur.answers.Remove($a); break }
            $a.text = $v; $a.aliases.Remove((Norm $v)) }
        'DROP' { $a = Find $cur $rest; if ($a) { $cur.answers.Remove($a) } else { $script:log += "  [$($cur.id)] DROP: no answer '$rest'" } }
        'RMALIAS' { $ref, $v = $rest -split '\s=\s', 2; $a = Find $cur $ref; if ($a) { foreach ($x in (SplitList $v)) { $a.aliases.Remove($x) } } else { $script:log += "  [$($cur.id)] RMALIAS: no answer '$ref'" } }
        'ALIAS' { $ref, $v = $rest -split '\s=\s', 2; $a = Find $cur $ref; if ($a) { AddAliases $cur $a (SplitList $v) } else { $script:log += "  [$($cur.id)] ALIAS: no answer '$ref'" } }
        'SPLIT' {
            if ($rest -notmatch '^(.+?)\s+FROM\s+(.+?)\s+AS\s+(.+?)\s=\s*([1-6])\s*$') { throw "line ${n}: bad SPLIT" }
            $al = Norm $Matches[1]; $a = Find $cur $Matches[2]; $text = $Matches[3].Trim(); $r = [int]$Matches[4]
            if (-not $a) { $script:log += "  [$($cur.id)] SPLIT: no answer '$($Matches[2])'"; break }
            $a.aliases.Remove($al); $a.aliases.Remove((Norm $text))
            $keys = Keys $cur $null
            if ($keys.ContainsKey((Norm $text))) { $script:log += "  [$($cur.id)] SPLIT: '$text' already exists"; break }
            $new = [pscustomobject]@{ text = $text; aliases = (New-Object System.Collections.ArrayList); rarity = $r }
            [void]$cur.answers.Add($new); AddAliases $cur $new @($al)
        }
        'ADD' {
            $parts = $rest -split '\|'
            if ($parts.Count -lt 3) { throw "line ${n}: bad ADD" }
            $text = $parts[0].Trim(); $r = [int](($parts[2] -replace '[^1-6]', '').Substring(0, 1))
            $keys = Keys $cur $null
            if ($keys.ContainsKey((Norm $text))) { $script:log += "  [$($cur.id)] skip ADD '$text': exists as '$($keys[(Norm $text)].text)'"; break }
            $new = [pscustomobject]@{ text = $text; aliases = (New-Object System.Collections.ArrayList); rarity = $r }
            [void]$cur.answers.Add($new); AddAliases $cur $new (SplitList $parts[1])
        }
        default { throw "line ${n}: unknown op '$op'" }
    }
}
$script:log | ForEach-Object { Write-Host $_ }
Write-Host ("ops applied: " + (($counts.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ' '))
if ($DryRun) { Write-Host 'DRY RUN: batch not written'; exit 0 }
# Write back: answers sorted by rarity (stable), one answer per line.
function Esc([string]$s) { ($s | ConvertTo-Json) }
$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('{'); [void]$sb.AppendLine('  "questions": [')
$qarr = @($data.questions)
for ($i = 0; $i -lt $qarr.Count; $i++) {
    $q = $qarr[$i]
    [void]$sb.AppendLine('    {')
    [void]$sb.AppendLine("      `"id`": $(Esc $q.id),"); [void]$sb.AppendLine("      `"text`": $(Esc $q.text),"); [void]$sb.AppendLine("      `"category`": $(Esc $q.category),")
    [void]$sb.AppendLine('      "answers": [')
    $src = @($q.answers); $ans = @(0..($src.Count-1) | Sort-Object @{e={$src[$_].rarity}}, @{e={$_}} | ForEach-Object { $src[$_] })
    for ($j = 0; $j -lt $ans.Count; $j++) {
        $a = $ans[$j]; $al = (@($a.aliases) | ForEach-Object { Esc $_ }) -join ', '; $c = if ($j -lt $ans.Count - 1) { ',' } else { '' }
        [void]$sb.AppendLine("        { `"text`": $(Esc $a.text), `"aliases`": [$al], `"rarity`": $($a.rarity) }$c")
    }
    [void]$sb.AppendLine('      ],'); [void]$sb.AppendLine("      `"reviewed`": $(([string]$q.reviewed).ToLower())")
    $c = if ($i -lt $qarr.Count - 1) { ',' } else { '' }; [void]$sb.AppendLine("    }$c")
}
[void]$sb.AppendLine('  ]'); [void]$sb.AppendLine('}')
[IO.File]::WriteAllText((Resolve-Path $Batch), $sb.ToString(), $utf8)
Write-Host "written: $Batch"
