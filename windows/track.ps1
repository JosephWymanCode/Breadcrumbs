# Reports which project folders you changed since the last run. Run by Task Scheduler every 30 min (see install.ps1).
# Each top-level folder under a watched root counts as one project. Use -WhatIf to print the report without sending it.
param([switch]$WhatIf)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'breadcrumbs'
$cfg = Get-Content (Join-Path $dir 'config.json') -Raw | ConvertFrom-Json
$stateFile = Join-Path $dir 'last.txt'
$since = if (Test-Path $stateFile) { [datetime]::Parse((Get-Content $stateFile -Raw).Trim(), $null, 'RoundtripKind') } else { (Get-Date).AddDays(-14) }
$now = Get-Date
$skip = '\\(node_modules|\.git|\.venv|venv|__pycache__|bin|obj|dist|build|\.next|\.cache)(\\|$)'

# shortcut: walks every file in each project folder (including node_modules) before filtering; if a run gets slow, prune the walk.
$items = foreach ($root in $cfg.roots) {
  Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $proj = $_
    $newest = Get-ChildItem -LiteralPath $proj.FullName -Recurse -File -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -gt $since -and $_.FullName -notmatch $skip } |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($newest) {
      @{ name = $proj.Name; file = $newest.FullName.Substring($proj.FullName.Length + 1); time = $newest.LastWriteTime.ToUniversalTime().ToString('o') }
    }
  }
}
$items = @($items)

if ($WhatIf) { "Would report $($items.Count) project(s) changed since $since"; $items | ForEach-Object { "  $($_.name): $($_.file)" }; return }
if ($items.Count) {
  $body = @{ secret = $cfg.secret; items = $items } | ConvertTo-Json -Depth 4
  $res = Invoke-RestMethod -Uri $cfg.url -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json; charset=utf-8'
  if ("$res" -notlike 'ok*') { throw "Breadcrumbs rejected the report: $res" } # keep last.txt so nothing is lost
}
$now.ToUniversalTime().ToString('o') | Set-Content $stateFile
