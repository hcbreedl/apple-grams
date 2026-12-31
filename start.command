#!/bin/bash
# Mac: double-click. Linux: run ./start.command
cd "$(dirname "$0")" || exit 1
stop() { echo "$1"; read -r -p "Press Enter to close."; exit 1; }
command -v node >/dev/null 2>&1 || stop "Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again."
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || stop "Node.js 20 or newer is needed. You have $(node -v). Get the LTS version from https://nodejs.org."
# Also repairs a setup that was interrupted.
if ! npm ls --omit=dev --all >/dev/null 2>&1; then echo "Setting up (first run only)..."; npm install --omit=dev --no-audit --no-fund || stop "Setup failed. Check your internet connection, then run this again."; fi
exec node server/index.js
