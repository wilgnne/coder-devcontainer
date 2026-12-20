#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R main.tf .terraform.lock.hcl storage.sh invoke.sh coder-storage.override.yaml \
  runner docs .devcontainer .github CHANGELOG.md CONTRIBUTING.md SECURITY.md "$stage/"
{
  cat "$stage/docs/coder-frontmatter.yaml"
  printf '\n'
  cat README.md
} > "$stage/README.md"
rm "$stage/docs/coder-frontmatter.yaml"
tar -czf - -C "$stage" .
