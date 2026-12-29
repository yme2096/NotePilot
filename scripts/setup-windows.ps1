# Run from the existing NotePilot checkout. No administrator privileges required.
[CmdletBinding()]
param([switch]$SetupOnly)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$companion = Join-Path $PSScriptRoot 'local-notes.py'
if (!(Test-Path $companion)) { throw 'Run this script from the NotePilot repair checkout.' }
if (![Environment]::Is64BitOperatingSystem) { throw '64-bit Windows is required.' }
$drive = Get-Item $root
if ($drive.PSDrive.Free -lt 15GB) { throw 'At least 15 GB free disk space is required.' }
if (!(Get-Command py -ErrorAction SilentlyContinue)) {
    if (!(Get-Command winget -ErrorAction SilentlyContinue)) { throw 'Install Python 3.11 x64 from python.org, then rerun.' }
    & winget install --id Python.Python.3.11 --exact --scope user --accept-package-agreements --accept-source-agreements
    if ($LASTEXITCODE -ne 0) { throw 'Python installation failed.' }
    throw 'Python installed. Open a new PowerShell window and rerun this script.'
}
function Invoke-Checked([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Command failed: $Exe (exit $LASTEXITCODE)" }
}
$homeDir = Join-Path $env:LOCALAPPDATA 'NotePilotAI'
$venv = Join-Path $homeDir 'venv'
$python = Join-Path $venv 'Scripts\python.exe'
New-Item -ItemType Directory -Force $homeDir | Out-Null
if (!(Test-Path $python)) {
    Invoke-Checked 'py' @('-3.11','-m','venv',$venv)
}
Invoke-Checked $python @('-m','pip','install','--disable-pip-version-check','faster-whisper==1.2.1','huggingface-hub<1')
Invoke-Checked $python @('-m','pip','install','--only-binary=:all:','--extra-index-url','https://abetlen.github.io/llama-cpp-python/whl/cpu','llama-cpp-python==0.3.16')
$asr = Join-Path $homeDir 'whisper-large-v3'
$qwen = Join-Path $homeDir 'qwen'
$hf = Join-Path $venv 'Scripts\hf.exe'
Invoke-Checked $hf @('download','Systran/faster-whisper-large-v3','--revision','edaa852ec7e145841d8ffdb056a99866b5f0a478','--local-dir',$asr)
Invoke-Checked $hf @('download','Qwen/Qwen2.5-7B-Instruct-GGUF','--revision','bb5d59e06d9551d752d08b292a50eb208b07ab1f','--include','*q4_k_m*.gguf','--local-dir',$qwen)
$shards = @(Get-ChildItem $qwen -Filter '*q4_k_m*.gguf' | Sort-Object Name)
if ($shards.Count -ne 2 -or !(Test-Path (Join-Path $asr 'model.bin'))) { throw 'Model download incomplete.' }
Invoke-Checked $python @('-c','import av, numpy, faster_whisper, llama_cpp')
Write-Host 'Dependencies and model files installed. No paid API is configured.'
if (!$SetupOnly) {
    Invoke-Checked $python @($companion,'--model',$shards[0].FullName,'--asr-model',$asr,'--threads','4')
}
