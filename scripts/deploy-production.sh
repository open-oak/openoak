#!/usr/bin/env bash
# Deploy the current origin/main to Vercel production for the chosen projects.
# Git-triggered Vercel deployments are off (see each vercel.json), so a release
# happens only when a maintainer runs this script.
#
# Usage: scripts/deploy-production.sh <project-dir>... [-- <extra vercel args>]
# Example: scripts/deploy-production.sh apps/todo apps/mcp websites/opentodo
# Extra args go to every vercel command, e.g. -- --global-config ~/.vercel-personal
set -euo pipefail

dirs=()
while [ $# -gt 0 ] && [ "$1" != "--" ]; do dirs+=("$1"); shift; done
[ "${1:-}" = "--" ] && shift
extra=("$@")
if [ ${#dirs[@]} -eq 0 ]; then
  echo "Usage: $0 <project-dir>... [-- <extra vercel args>]" >&2
  exit 2
fi

root=$(git rev-parse --show-toplevel)
git -C "$root" fetch --quiet origin main
work=$(mktemp -d)
trap 'git -C "$root" worktree remove --force "$work" >/dev/null 2>&1 || rm -rf "$work"' EXIT
git -C "$root" worktree add --quiet --detach "$work" origin/main
echo "Deploying origin/main at $(git -C "$work" rev-parse --short HEAD)"

for dir in "${dirs[@]}"; do
  [ -f "$work/$dir/vercel.json" ] || { echo "No vercel.json in $dir" >&2; exit 2; }
done

# Link the repository once; Vercel maps each directory to its project.
(cd "$work" && vercel link --repo --yes "${extra[@]}" >/dev/null)
for dir in "${dirs[@]}"; do
  echo "== $dir"
  (cd "$work/$dir" && vercel deploy --prod --yes "${extra[@]}")
done
