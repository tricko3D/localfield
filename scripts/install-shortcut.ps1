$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$StartScript = Join-Path $PSScriptRoot "start.ps1"
$Icon = Join-Path $Root "assets\icon.ico"
if (-not (Test-Path $Icon)) {
  node (Join-Path $PSScriptRoot "make-icon.mjs")
}

function New-GateShortcut([string]$Path) {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($Path)
  $shortcut.TargetPath = "powershell.exe"
  $shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$StartScript`""
  $shortcut.WorkingDirectory = $Root
  $shortcut.WindowStyle = 7
  $shortcut.Description = "Start LocalField and open the owner dashboard"
  if (Test-Path $Icon) { $shortcut.IconLocation = $Icon }
  $shortcut.Save()
  Write-Host "Wrote $Path"
}

$desktop = [Environment]::GetFolderPath("Desktop")
$startMenu = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs"
New-GateShortcut (Join-Path $desktop "LocalField.lnk")
New-GateShortcut (Join-Path $startMenu "LocalField.lnk")
