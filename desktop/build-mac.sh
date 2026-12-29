#!/bin/sh
# Builds TexPaper from this code and puts it in Applications. Run it again after `git pull` to update.
set -e
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo "This script is for a Mac."; exit 1; }
command -v node >/dev/null || { echo "Install Node.js 22 or newer from https://nodejs.org first, then run this again."; exit 1; }
(cd .. && npm ci && npm run build)
npm ci
rm -rf out; npx electron-builder --mac dir --publish never
app=$(ls -d out/mac*/TexPaper.app); to=/Applications; [ -w "$to" ] || { to=$HOME/Applications; mkdir -p "$to"; }
if pgrep -xq TexPaper; then echo "Quit TexPaper, then run this again."; exit 1; fi
rm -rf "$to/TexPaper.app"; ditto "$app" "$to/TexPaper.app"
echo "Done. TexPaper is in $to. Your papers are kept when you build it again."; open "$to/TexPaper.app"
