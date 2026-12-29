#!/bin/sh
# Puts the built app (dist) on the gh-pages branch, which GitHub Pages serves. Run `npm run build` and the tests first.
set -e
cd "$(dirname "$0")/.."; dist=${1:-dist}; from=${2:-$(git rev-parse --short HEAD)}
touch "$dist/.nojekyll"; export GIT_INDEX_FILE="$(mktemp -u)"
parent=
if git fetch -q origin gh-pages 2>/dev/null; then
  head=$(git rev-parse FETCH_HEAD); parent="-p $head"; [ -f "$(git rev-parse --git-dir)/shallow" ] && git fetch -q --deepen=12 origin gh-pages
  # Tabs that are still open on an older version load parts of it on demand, so its files stay for ten more publishes.
  for c in $(git rev-list --reverse --max-count=10 "$head"); do git ls-tree -r "$c" assets/ | git update-index --add --index-info; done
fi
git --work-tree="$dist" add -f --ignore-removal . ; tree=$(git write-tree)
commit=$(printf 'Publish %s\n%s' "$from" "${NOTE:+
$NOTE
}" | git commit-tree "$tree" $parent)
git push origin "$commit:refs/heads/gh-pages"
