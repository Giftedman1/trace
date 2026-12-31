param([string]$Executable)
$ErrorActionPreference = 'Stop'

$traceRoot = Split-Path -Parent $PSScriptRoot
$tracePortable = Join-Path $traceRoot 'data/runtime/ollama-cpu-v0.40.26/ollama.exe'
if (!$Executable) {
  if (Test-Path -LiteralPath $tracePortable -PathType Leaf) {
    $Executable = $tracePortable
    $env:OLLAMA_MODELS = Join-Path $traceRoot 'data/runtime/ollama-models'
    $env:OLLAMA_VULKAN = '0'
  } else {
    $Executable = (Get-Command ollama -ErrorAction Stop).Source
  }
}
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_MAX_LOADED_MODELS = '1'
& $Executable serve
exit $LASTEXITCODE
