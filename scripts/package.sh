#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R main.tf orca.tf orca .terraform.lock.hcl storage.sh invoke.sh coder-storage.override.yaml \
  runner docs .devcontainer .github CHANGELOG.md CONTRIBUTING.md SECURITY.md "$stage/"
{
  cat "$stage/docs/coder-frontmatter.yaml"
  printf '\n'
  cat README.md
} > "$stage/README.md"
rm "$stage/docs/coder-frontmatter.yaml"
if [ -n "${RUNNER_IMAGE:-}" ]; then
  printf "%s\n" "$RUNNER_IMAGE" | grep -Eq "^ghcr.io/[a-z0-9_.-]+/[a-z0-9_.-]+-runner:v[0-9]+$" || exit 2
  sed -i -E "s|ghcr.io/wilgnne/coder-devcontainer-runner:v[0-9]+|$RUNNER_IMAGE|g" "$stage/main.tf" "$stage/docs/architecture.md" "$stage/docs/pt-BR.md"
  grep -Fq "Image    = \"$RUNNER_IMAGE\"" "$stage/main.tf" || exit 1
fi
case "${1:-tar.gz}" in
  tar.gz) tar -czf - -C "$stage" . ;;
  zip)
    (cd "$stage" && zip -qrX template.zip . -x '*/.DS_Store' '*/._*' '*/__MACOSX/*' '__MACOSX/*' '._*' '.DS_Store' && cat template.zip)
    ;;
  *) echo "Usage: $0 [tar.gz|zip]" >&2; exit 2 ;;
esac
