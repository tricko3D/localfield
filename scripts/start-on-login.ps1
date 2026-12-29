param(
  [ValidateSet("on", "off", "status")]
  [string]$Toggle = "status"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$startup = [Environment]::GetFolderPath("Startup")
$link = Join-Path $startup "LocalField.lnk"
$oldLink = Join-Path $startup "Comfy Gate.lnk" # its name before it was called LocalField
if (Test-Path $oldLink) { Move-Item -Force $oldLink $link }
$StartScript = Join-Path $PSScriptRoot "start.ps1"
$Icon = Join-Path $Root "assets\icon.ico"

if ($Toggle -eq "status") {
  if (Test-Path $link) { Write-Host "Start on login is ON" } else { Write-Host "Start on login is OFF" }
  exit 0
}

if ($Toggle -eq "off") {
  if (Test-Path $link) { Remove-Item $link }
  Write-Host "Start on login disabled"
  exit 0
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = "powershell.exe"
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
$shortcut.WorkingDirectory = $Root
$shortcut.WindowStyle = 7
if (Test-Path $Icon) { $shortcut.IconLocation = $Icon }
$shortcut.Save()
Write-Host "Start on login enabled: $link"
