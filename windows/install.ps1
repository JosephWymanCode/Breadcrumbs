# One-time setup on your PC. Right-click > Run with PowerShell (or: powershell -ExecutionPolicy Bypass -File install.ps1)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'breadcrumbs'
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'track.ps1') $dir -Force

$url = (Read-Host 'Web app URL (ends in /exec, leave off ?k=...)').Trim()
$secret = (Read-Host 'Secret (in Breadcrumbs: gear, then PC agent)').Trim()
$roots = (Read-Host 'Project folders to watch, comma-separated (e.g. C:\Users\you\Projects, C:\Users\you\Documents\Writing)') -split ',' |
  ForEach-Object { $_.Trim() } | Where-Object { $_ }
foreach ($r in $roots) { if (-not (Test-Path -LiteralPath $r)) { Write-Warning "Folder not found: $r" } }
@{ url = $url; secret = $secret; roots = @($roots) } | ConvertTo-Json | Set-Content (Join-Path $dir 'config.json')

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$dir\track.ps1`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName 'Breadcrumbs' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null

& "$dir\track.ps1" -WhatIf
Write-Host "`nInstalled. It runs every 30 minutes. To remove it: Unregister-ScheduledTask 'Breadcrumbs'"
