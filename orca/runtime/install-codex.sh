#!/usr/bin/env bash
set -euo pipefail
if command -v codex >/dev/null; then
  codex --version
  exit 0
fi
version=0.179.0
case "$(uname -m)" in
  x86_64) arch=x64; sha='4+3scHuHLyLkwveuIEifTvBeNJq+P66Y1S/e/b6DhJ07egobs0yjfLqDt4eLgrKHqGjjZOZGPC7D6ExlGWBMqA==' ;;
  aarch64) arch=arm64; sha='lC8ru79BqsM45MgS5GD7oRYKucRp7KrKrSPkk9WMecOZPJ2M9HQc/RAHn7kujvevS5UDQG1d+eBAExAvL9jTzg==' ;;
  *) exit 1 ;;
esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 "https://registry.npmjs.org/@openai/codex/-/codex-$version-linux-$arch.tgz" -o "$tmp/pkg"
[[ $(openssl dgst -sha512 -binary "$tmp/pkg" | base64 -w0) == "$sha" ]] || { echo 'Invalid Codex digest' >&2; exit 1; }
dest="/opt/coder-codex-$version"
install -d -m755 "$dest"
tar --no-same-owner --strip-components=3 -xzf "$tmp/pkg" -C "$dest" --wildcards 'package/vendor/*/*'
chmod -R a+rX "$dest"
ln -s "$dest/bin/codex" /usr/local/bin/codex
codex --version
