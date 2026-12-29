#!/bin/sh
# Puts the built app (dist) on the gh-pages branch, which GitHub Pages serves. Run `npm run build` and the tests first.
set -e
cd "$(dirname "$0")/.."; dist=${1:-dist}; from=${2:-$(git rev-parse --short HEAD)}
touch "$dist/.nojekyll"; export GIT_INDEX_FILE="$(mktemp -u)"
git --work-tree="$dist" add -Af . ; tree=$(git write-tree)
git fetch -q origin gh-pages 2>/dev/null && parent="-p $(git rev-parse FETCH_HEAD)" || parent=
commit=$(printf 'Publish %s\n%s' "$from" "${NOTE:+
$NOTE
}" | git commit-tree "$tree" $parent)
git push origin "$commit:refs/heads/gh-pages"
