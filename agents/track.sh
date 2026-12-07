#!/bin/sh
# Reports which project folders you changed since the last run (macOS/Linux twin of windows/track.ps1). Run every 30 min by install.sh.
# Each top-level folder under a watched root counts as one project. Use --dry-run to print the report without sending it.
# Config: ~/.config/breadcrumbs/config, lines of  url=...  secret=...  root=... (one root= line per folder).
set -eu
DIR=${BREADCRUMBS_DIR:-$HOME/.config/breadcrumbs}
CFG=$DIR/config STATE=$DIR/last DRY=
[ "${1:-}" = "--dry-run" ] && DRY=1
[ -f "$CFG" ] || { echo "No config at $CFG. Run install.sh first." >&2; exit 1; }

url=$(sed -n 's/^url=//p' "$CFG" | head -n 1)
secret=$(sed -n 's/^secret=//p' "$CFG" | head -n 1)

mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"; }                      # GNU, then BSD/macOS
iso() { date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$1" +%Y-%m-%dT%H:%M:%SZ; }
json() { printf '%s' "$1" | tr '\t\r\n' '   ' | tr -d '\001-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# Changed files in project $1, skipping build/dependency folders. "$1/." so a project itself named "build" is not skipped.
changed() {
  if [ -f "$STATE" ]; then set -- "$1" -newer "$STATE"; else set -- "$1" -mtime -14; fi # first run looks back 2 weeks
  p=$1; shift
  find "$p/." \( -name node_modules -o -name .git -o -name .venv -o -name venv -o -name __pycache__ -o -name bin -o -name obj \
    -o -name dist -o -name build -o -name .next -o -name .cache \) -prune -o -type f "$@" -print # errors (e.g. macOS blocking a folder) go to error.log
}

# Marked before scanning, so a file saved during the run is picked up next time.
touch "$STATE.new"

items= count=0
while IFS= read -r root; do
  [ -n "$root" ] || continue
  [ -d "$root" ] || { echo "Folder not found: $root" >&2; continue; }
  for proj in "$root"/*/; do
    [ -d "$proj" ] || continue
    proj=${proj%/} name=${proj##*/}
    # shortcut: stats every changed file in the project; fine for normal folders, prune more names if a run gets slow.
    newest=$(changed "$proj" | while IFS= read -r f; do printf '%s %s\n' "$(mtime "$f")" "$f"; done | sort -n | tail -n 1)
    [ -n "$newest" ] || continue
    bestT=${newest%% *} best=${newest#* }; best=${best#"$proj/./"}
    count=$((count + 1))
    if [ -n "$DRY" ]; then echo "  $name: $best"; continue; fi
    items="$items${items:+,}{\"name\":\"$(json "$name")\",\"file\":\"$(json "$best")\",\"time\":\"$(iso "$bestT")\"}"
  done
done <<EOF
$(sed -n 's/^root=//p' "$CFG")
EOF

if [ -n "$DRY" ]; then echo "Would report $count project(s)"; rm -f "$STATE.new"; exit 0; fi
if [ "$count" -gt 0 ]; then
  # -L: Apps Script answers a POST with a redirect to the result.
  res=$(printf '{"secret":"%s","items":[%s]}' "$(json "$secret")" "$items" | curl -fsSL -H 'Content-Type: application/json' --data-binary @- "$url")
  case "$res" in ok*) ;; *) echo "Breadcrumbs rejected the report: $res" >&2; rm -f "$STATE.new"; exit 1 ;; esac # keep the old state so nothing is lost
fi
mv "$STATE.new" "$STATE"
