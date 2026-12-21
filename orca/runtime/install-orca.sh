#!/usr/bin/env bash
set -euo pipefail

version="${1:?Orca release tag is required}"
destination="${2:?Installation directory is required}"
case "$(uname -m)" in
  x86_64) asset=orca-linux.AppImage; sha=5150d066bcf76ab5cb2fa65d78fe76420ae4d5e0694aad2c41b7148d35753fed ;;
  aarch64|arm64) asset=orca-linux-arm64.AppImage; sha=7138823f9f32ccad978601ea0d2f5d4645fab0e1e7bc3818cf1ce965f447ec95 ;;
  *) echo 'Unsupported Orca architecture' >&2; exit 1 ;;
esac

staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT
curl -fsSL --retry 3 \
  "https://github.com/stablyai/orca/releases/download/$version/$asset" \
  -o "$staging/orca.AppImage"
echo "$sha  $staging/orca.AppImage" | sha256sum -c -
chmod +x "$staging/orca.AppImage"
(cd "$staging" && ./orca.AppImage --appimage-extract >/dev/null)
mkdir -p "$destination"
cp -a "$staging/squashfs-root/." "$destination/"
chmod -R a+rX "$destination"
printf '%s\n' "$version" > "$destination/orca-web-version"
chmod 644 "$destination/orca-web-version"
