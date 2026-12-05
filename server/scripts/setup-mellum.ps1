# Downloads (if missing) and registers the Mellum models with Ollama.
#   powershell -ExecutionPolicy Bypass -File server\scripts\setup-mellum.ps1 [-ModelDir C:\Users\<you>\models] [-Only instruct|4b]
# Result: Ollama models "mellum-instruct" (default judge, chat) and "mellum-4b" (completion, experiment).
param(
  [string]$ModelDir = "$env:USERPROFILE\models",
  [string]$Only = ""
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $ModelDir | Out-Null

$models = @(
  @{ name = 'mellum-instruct'; file = 'Mellum2.1-12B-A2.5B-Instruct-Q4_K_M.gguf';
     url = 'https://huggingface.co/JetBrains/Mellum2.1-12B-A2.5B-Instruct-GGUF/resolve/main/Mellum2.1-12B-A2.5B-Instruct-Q4_K_M.gguf'; key = 'instruct' },
  @{ name = 'mellum-4b'; file = 'mellum-4b-base.Q8_0.gguf';
     url = 'https://huggingface.co/JetBrains/Mellum-4b-base-gguf/resolve/main/mellum-4b-base.Q8_0.gguf'; key = '4b' }
)

foreach ($m in $models) {
  if ($Only -and $Only -ne $m.key) { continue }
  $path = Join-Path $ModelDir $m.file
  if (-not (Test-Path $path)) {
    Write-Host "Downloading $($m.file) ..."
    curl.exe -L -C - -o $path $m.url
  }
  $modelfile = Join-Path $env:TEMP "Modelfile.$($m.name)"
  "FROM $path`nPARAMETER temperature 0`nPARAMETER num_ctx 2048" | Set-Content -Encoding ascii $modelfile
  Write-Host "Registering $($m.name) ..."
  ollama create $m.name -f $modelfile
}
ollama list
