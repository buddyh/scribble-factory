#!/usr/bin/env bash
#
# Installs Scribble Factory as a launchd user agent so it starts at login and
# restarts if it dies. Run it again after pulling changes to reinstall.
#
# Usage: deploy/install-service.sh [--uninstall]

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="${SERVICE_LABEL:-lab.scribble-factory}"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$ROOT/logs"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed $LABEL."
  exit 0
fi

# Resolve node now rather than trusting launchd's minimal PATH, which does not
# include nvm and would otherwise fail with a bare "node: not found".
NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "node is not on PATH. Install it or run this from a shell where node works." >&2
  exit 1
fi

# Keep the service on the patched Node 24 line selected by .nvmrc.
"$NODE_BIN" -e 'const [major, minor, patch] = process.versions.node.split(".").map(Number); if (major !== 24 || minor < 22 || (minor === 22 && patch < 1)) { console.error("Node 24.22.1 or newer on the 24.x line is required; run nvm use."); process.exit(1); }'

if [[ ! -f "$ROOT/server/dist/index.js" ]]; then
  echo "No build found. Run 'npm run build' first." >&2
  exit 1
fi

if [[ ! -f "$ROOT/.env" ]]; then
  echo "No .env found. Run 'scripts/bootstrap-env.sh' first." >&2
  exit 1
fi

mkdir -p "$LOG_DIR" "$HOME/Library/LaunchAgents"

cat > "$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LABEL</string>

    <key>ProgramArguments</key>
    <array>
        <string>$NODE_BIN</string>
        <string>$ROOT/server/dist/index.js</string>
    </array>

    <key>WorkingDirectory</key>
    <string>$ROOT</string>

    <key>EnvironmentVariables</key>
    <dict>
        <key>NODE_ENV</key>
        <string>production</string>
        <key>PATH</key>
        <string>$(dirname "$NODE_BIN"):/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
    </dict>

    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <!-- Do not hammer the API keys if it is crash-looping on a bad config. -->
    <key>ThrottleInterval</key>
    <integer>15</integer>

    <key>StandardOutPath</key>
    <string>$LOG_DIR/scribble-factory.log</string>
    <key>StandardErrorPath</key>
    <string>$LOG_DIR/scribble-factory.error.log</string>
</dict>
</plist>
PLIST_EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
launchctl enable "gui/$(id -u)/$LABEL"

echo "Installed $LABEL"
echo "  plist : $PLIST"
echo "  logs  : $LOG_DIR/scribble-factory.log"
echo
echo "Status:  launchctl print gui/$(id -u)/$LABEL | head -20"
echo "Restart: launchctl kickstart -k gui/$(id -u)/$LABEL"
