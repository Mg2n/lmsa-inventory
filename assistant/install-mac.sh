#!/bin/bash
# Installs the assistant worker as a macOS LaunchAgent: starts at login, restarts if it stops.
# Undo:  launchctl bootout gui/$(id -u)/com.lmsa.assistant && rm ~/Library/LaunchAgents/com.lmsa.assistant.plist
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-$HOME/venv/bin/python}"
PLIST="$HOME/Library/LaunchAgents/com.lmsa.assistant.plist"
mkdir -p "$DIR/logs" "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.lmsa.assistant</string>
  <key>ProgramArguments</key><array><string>$PY</string><string>$DIR/worker.py</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$DIR/logs/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$DIR/logs/launchd.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/com.lmsa.assistant" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "assistant worker installed (com.lmsa.assistant)"
