#!/usr/bin/env bash
# Build the game from main and push it to the gh-pages branch.
# The gh-pages branch is branched from origin/main, so every deploy
# is tied to the main game history.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

npm run build
git fetch origin main

SHA="$(git rev-parse --short origin/main)"
WORK="$(mktemp -d)"
trap 'git -C "$ROOT" worktree remove --force "$WORK/site" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

git worktree add --force --detach "$WORK/site" origin/main >/dev/null
cd "$WORK/site"
git checkout -B gh-pages origin/main >/dev/null 2>&1

# Put the built site at the root of the branch.
cp -r "$ROOT/dist/." .
touch .nojekyll
git add -A
git add -f index.html .nojekyll
git add -f assets 2>/dev/null || true

git commit -m "Deploy built game from main @ ${SHA}"
git push --force origin gh-pages
echo "Deployed main @ ${SHA} to gh-pages"
