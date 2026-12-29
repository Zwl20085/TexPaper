#!/bin/sh
# Prints the text of a release: whats-new.md, how to install, and the checksum of out/TexPaper-Setup.exe.
cd "$(dirname "$0")"; repo=https://github.com/Zwl20085/ieee-paper-editor
cat whats-new.md
cat <<T

**Install:** download \`TexPaper-Setup.exe\` below and run it. An installed copy updates itself.
SHA-256: \`$(sha256sum < out/TexPaper-Setup.exe | cut -d' ' -f1)\`

The installer is not signed, so Windows may say "Windows protected your PC": choose More info, then Run anyway. The [README]($repo#install-it) says more.
Source code: this tag, and the [tex-sources branch]($repo/tree/tex-sources) for the LaTeX engine, packages and fonts.
T
