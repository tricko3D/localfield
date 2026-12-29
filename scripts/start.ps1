$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Get-EnvValue([string]$Name, [string]$Fallback) {
  $envFile = Join-Path $Root ".env"
  if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
      if ($line -match "^\s*#" -or $line -notmatch "=") { continue }
      $parts = $line.Split("=", 2)
      if ($parts[0].Trim() -eq $Name) { return $parts[1].Trim().Trim('"') }
    }
  }
  if (Test-Path "Env:$Name") { return (Get-Item "Env:$Name").Value }
  return $Fallback
}

function Test-Port([int]$Port) {
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $client.Connect("127.0.0.1", $Port)
    $client.Close()
    return $true
  } catch {
    return $false
  }
}

$port = [int](Get-EnvValue "PORT" "8787")
$comfyPath = Get-EnvValue "COMFYUI_PATH" ""

if ($comfyPath -and -not (Test-Port 8188)) {
  Write-Host "Starting ComfyUI from $comfyPath"
  if ($comfyPath.ToLower().EndsWith(".bat") -or $comfyPath.ToLower().EndsWith(".cmd")) {
    Start-Process -FilePath $comfyPath -WorkingDirectory (Split-Path $comfyPath)
  } else {
    Start-Process -FilePath $comfyPath
  }
}

if (-not (Test-Port $port)) {
  if (-not (Test-Path "web\dist\index.html")) {
    Write-Host "Building the website"
    & npm run build:web
  }
  Write-Host "Starting LocalField on port $port"
  Start-Process -FilePath "node" -ArgumentList "--disable-warning=ExperimentalWarning --import tsx src/index.ts" -WorkingDirectory $Root -WindowStyle Minimized
  $deadline = (Get-Date).AddSeconds(40)
  while ((Get-Date) -lt $deadline -and -not (Test-Port $port)) {
    Start-Sleep -Milliseconds 400
  }
}

Start-Process "http://localhost:$port/admin"
