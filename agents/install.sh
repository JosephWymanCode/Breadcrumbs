#!/bin/sh
# One-time setup on a Mac or Linux computer:  sh install.sh   (safe to run again to change settings)
# Asks for your web app URL, secret and project folders, then runs track.sh every 30 minutes.
set -eu
DIR=$HOME/.config/breadcrumbs
mkdir -p "$DIR"
cp "$(dirname "$0")/track.sh" "$DIR/track.sh"
chmod +x "$DIR/track.sh"

printf 'Web app URL (ends in /exec, leave off ?k=...): '; read -r url
printf 'Secret (the part after ?k= in your personal link): '; read -r secret
printf 'Project folders to watch, comma-separated (e.g. ~/Projects, ~/Documents/Writing): '; read -r roots

umask 077 # the config holds your secret
{
  echo "url=$url"
  echo "secret=$secret"
  echo "$roots" | tr ',' '\n' | while IFS= read -r r; do
    r=$(printf '%s' "$r" | sed 's/^ *//; s/ *$//')
    case "$r" in "~"*) r=$HOME${r#\~} ;; esac
    [ -n "$r" ] || continue
    [ -d "$r" ] || echo "Folder not found (will be skipped until it exists): $r" >&2
    case "$(uname):$r" in Darwin:"$HOME"/Documents*|Darwin:"$HOME"/Desktop*|Darwin:"$HOME"/Downloads*)
      echo "Note: macOS hides $r from background jobs until you allow it: System Settings > Privacy & Security > Full Disk Access > +, press Cmd+Shift+G, type /bin/sh, then Open." >&2 ;; esac
    echo "root=$r"
  done
} > "$DIR/config"

if [ "$(uname)" = Darwin ]; then
  PLIST=$HOME/Library/LaunchAgents/com.breadcrumbs.track.plist
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.breadcrumbs.track</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>$DIR/track.sh</string></array>
  <key>StartInterval</key><integer>1800</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>$DIR/error.log</string>
</dict></plist>
EOF
  launchctl unload "$PLIST" 2>/dev/null || true # reload cleanly on a re-run
  launchctl load "$PLIST"
  how="To remove it: launchctl unload $PLIST && rm $PLIST"
else
  line="*/30 * * * * /bin/sh \"$DIR/track.sh\" 2>>\"$DIR/error.log\""
  { crontab -l 2>/dev/null | grep -v 'breadcrumbs/track.sh' || true; echo "$line"; } | crontab - # replaces any old line
  how="To remove it: crontab -l | grep -v breadcrumbs/track.sh | crontab -"
fi

sh "$DIR/track.sh" --dry-run
echo
echo "Installed. It checks your folders every 30 minutes."
echo "$how"
