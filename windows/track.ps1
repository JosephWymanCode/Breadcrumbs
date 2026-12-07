# Reports which project folders you changed since the last run. Run by Task Scheduler every 30 min (see install.ps1).
# Each top-level folder under a watched root counts as one project. Use -WhatIf to print the report without sending it.
param([switch]$WhatIf)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'breadcrumbs'
$cfg = Get-Content (Join-Path $dir 'config.json') -Raw | ConvertFrom-Json
$stateFile = Join-Path $dir 'last.txt'
$logFile = Join-Path $dir 'log.txt'
function Write-Log($msg) { # keeps the last 200 lines
  $old = @(if (Test-Path $logFile) { Get-Content $logFile -Tail 199 })
  Set-Content $logFile ($old + "$((Get-Date).ToString('s')) $msg")
}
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
try {
  # The server takes at most 500 items per request; network errors are retried with backoff.
  for ($i = 0; $i -lt $items.Count; $i += 500) {
    $batch = @($items[$i..([Math]::Min($i + 499, $items.Count - 1))])
    $body = @{ secret = $cfg.secret; items = $batch } | ConvertTo-Json -Depth 4
    for ($try = 1; ; $try++) {
      try { $res = Invoke-RestMethod -Uri $cfg.url -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json; charset=utf-8'; break }
      catch { if ($try -ge 3) { throw }; Start-Sleep -Seconds (10 * $try) }
    }
    if ($res -is [string]) { $res = try { $res | ConvertFrom-Json } catch { $res } }
    if ("$res" -like 'ok*') { $res = @{ ok = $true; n = "$res".Substring(3) } } # a server not yet redeployed answers "ok N"
    if (-not $res.ok) { throw "Breadcrumbs did not take the report: $(if ($res.error) { $res.error } else { $res })" } # keep last.txt so nothing is lost
    Write-Log "sent $($res.n) of $($batch.Count) item(s), skipped $($res.skipped)"
  }
} catch { Write-Log "not sent, will try again next run: $_"; throw }
$now.ToUniversalTime().ToString('o') | Set-Content $stateFile
