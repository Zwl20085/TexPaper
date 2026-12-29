#!/bin/sh
# Publishes a new version of the installed app. Everyone who has it gets the update within a few hours.
# Raise "version" in package.json, commit and push it to main, then: sh release.sh "What is new, in a sentence or two"
set -e
cd "$(dirname "$0")"; repo=Zwl20085/ieee-paper-editor; v=$(node -p "require('./package.json').version"); sha=$(git rev-parse HEAD)
[ -n "$1" ] || { echo 'Say what is new: sh release.sh "..."'; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first, so that the release has a source."; exit 1; }
git fetch -q origin main; git merge-base --is-ancestor "$sha" origin/main || { echo "Push this commit to main first."; exit 1; }
if gh api "repos/$repo/git/ref/tags/v$v" >/dev/null 2>&1; then echo "Version $v is already out. Raise the version in package.json."; exit 1; fi
(cd .. && npm ci && npm test && npm run build); npm ci
[ "$(uname)" = Linux ] && xvfb-run -a node test.mjs || { [ "$(uname)" != Linux ] && node test.mjs; }
sh build-win.sh; grep -q "^version: $v$" out/latest.yml
notes="$1

**Install:** download \`TexPaper-Setup.exe\` below and run it. An installed copy updates itself.
SHA-256: \`$(sha256sum out/TexPaper-Setup.exe | cut -d' ' -f1)\`

The installer is not signed, so Windows may warn before it runs. The [README](https://github.com/$repo#install-it) says what to expect.
Source code: this tag, and the [tex-sources branch](https://github.com/$repo/tree/tex-sources) for the LaTeX engine, packages and fonts."
# A draft first, so that nobody sees a release with half of its files.
id=$(gh api "repos/$repo/releases" -f tag_name="v$v" -f target_commitish="$sha" -f name="TexPaper $v" -f body="$notes" -F draft=true --jq .id)
for f in TexPaper-Setup.exe TexPaper-Setup.exe.blockmap latest.yml; do gh api "https://uploads.github.com/repos/$repo/releases/$id/assets?name=$f" -H "Content-Type: application/octet-stream" --input "out/$f" --jq '"\(.name) \(.size) \(.state)"'; done
gh api -X PATCH "repos/$repo/releases/$id" -F draft=false -f make_latest=true --jq .html_url
