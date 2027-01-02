#!/bin/sh
# Makes out/TexPaper-Setup.exe on Windows (Git Bash), or on Linux with wine and xvfb. Build ../dist first.
set -e
cd "$(dirname "$0")"; rm -rf out build/new.texpaper
# The empty paper that Windows copies for New > TexPaper paper.
node ../dist-cli/texpaper.mjs new build/new.texpaper > /dev/null
if [ "$(uname)" = Linux ]; then
  # Wine crashes on some long environments, so it gets a short one.
  exec env -i HOME="$HOME" PATH="$PATH" HTTPS_PROXY="$HTTPS_PROXY" NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS" xvfb-run -a npx electron-builder --win --publish never "$@"
fi
exec npx electron-builder --win --publish never "$@"
