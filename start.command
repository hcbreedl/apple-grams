#!/bin/bash
# Mac: double-click. Linux: run ./start.command
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then echo "Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again."; read -r -p "Press Enter to close."; exit 1; fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then echo "Node.js 20 or newer is needed. You have $(node -v). Get the LTS version from https://nodejs.org."; read -r -p "Press Enter to close."; exit 1; fi
if [ ! -d node_modules/ws ]; then echo "Setting up (first run only)..."; npm install --omit=dev --no-audit --no-fund || { read -r -p "Setup failed. Press Enter to close."; exit 1; }; fi
exec node server/index.js
