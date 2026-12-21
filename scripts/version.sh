#!/usr/bin/env bash
set -euo pipefail
# Last manual release (v12). Count each squash or merge exactly once.
base=708187d8f64a0483f301757afa5b0c8de4b537e1
git merge-base --is-ancestor "$base" HEAD
count=$(git rev-list --first-parent --count "$base..HEAD")
echo "v$((12 + count))"
