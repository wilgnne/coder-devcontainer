#!/usr/bin/env bash
set -euo pipefail
terraform fmt -check
sh -n invoke.sh
sh -n storage.sh
sh -n scripts/package.sh
for file in runner/*.cjs; do node --check "$file"; done
for file in runner/*.sh orca/runtime/*.sh scripts/*.sh; do bash -n "$file"; done
node --test scripts/*.test.mjs runner/*.test.mjs orca/runtime/*.test.mjs
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
export RUNNER_IMAGE="ghcr.io/wilgnne/coder-devcontainer-runner:$(scripts/version.sh)"
scripts/package.sh zip > "$stage/test.zip"
unzip -q "$stage/test.zip" -d "$stage/template"
cd "$stage/template"
grep -Fxq -- '---' README.md
grep -Fq "$RUNNER_IMAGE" main.tf
terraform init -backend=false -lockfile=readonly
terraform validate
