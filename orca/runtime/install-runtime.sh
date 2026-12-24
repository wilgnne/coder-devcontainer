#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
version=${1:?Orca release required}
state=${2:?Persistent state directory required}
remote_user=${3:?Remote user required}
[[ $(id -u) -eq 0 ]] || { echo 'Run the installer as root.' >&2; exit 1; }
command -v apt-get >/dev/null && command -v apt-cache >/dev/null || {
  echo 'Orca installation requires apt-get and apt-cache.' >&2; exit 1;
}

# Resolve package transitions from repository metadata rather than distro names.
# Older APT distributions use the original names, newer ones the t64 variants.
resolve_package() {
  local candidate
  for candidate in "$@"; do
    if LC_ALL=C apt-cache policy "$candidate" 2>/dev/null |
        awk '$1 == "Candidate:" && $2 != "(none)" { found=1 } END { exit !found }'; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  echo "No installable APT package found for: $*" >&2
  return 1
}

if [[ ! -f /opt/orca-web/.coder-dependencies-apt-v3 ]]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  packages=(openssl bash tar gzip ca-certificates curl dbus dbus-user-session nodejs procps util-linux xvfb
    libpango-1.0-0 libcairo2 libnss3 libgbm1 libdrm2 libxkbcommon0
    libx11-xcb1 libxcb-dri3-0 libxcomposite1 libxdamage1 libxfixes3
    libxrandr2 libxrender1 libxss1 libxtst6)
  for alternatives in \
      'libgtk-3-0t64 libgtk-3-0' \
      'libasound2t64 libasound2' \
      'libcups2t64 libcups2' \
      'libatk1.0-0t64 libatk1.0-0' \
      'libatk-bridge2.0-0t64 libatk-bridge2.0-0' \
      'libatspi2.0-0t64 libatspi2.0-0'; do
    read -r -a candidates <<< "$alternatives"
    packages+=("$(resolve_package "${candidates[@]}")")
  done
  apt-get install -y --no-install-recommends "${packages[@]}"
  mkdir -p /opt/orca-web
  touch /opt/orca-web/.coder-dependencies-apt-v3
fi

if [[ ! -x /opt/orca-web/resources/bin/orca-ide || ! -x /opt/orca-web/resources/bin/orca-terminal-host || ! -f /opt/orca-web/orca-web-version ]] || \
    [[ $(cat /opt/orca-web/orca-web-version) != "$version" ]]; then
  bash ./install-orca.sh "$version" /opt/orca-web
fi
if command -v ldd >/dev/null && [[ -f /opt/orca-web/orca-ide ]]; then
  dependencies=$(ldd /opt/orca-web/orca-ide 2>&1) || {
    printf 'Orca binary is incompatible with system libraries:\n%s\n' "$dependencies" >&2
    exit 1
  }
  if [[ "$dependencies" == *'not found'* ]]; then
    printf 'Orca requires unavailable system libraries:\n%s\n' "$dependencies" >&2
    exit 1
  fi
fi
# Explicit mode also repairs a parent previously created under umask 077.
bash ./install-codex.sh
install -d -m 755 /usr/local/lib/orca-web
install -d -m 755 /usr/local/lib/orca-web/vendor
install -m 644 vendor/qrcode.js /usr/local/lib/orca-web/vendor/qrcode.js
install -m 755 orca-web.sh orca-web-init.sh /usr/local/lib/orca-web/
install -m 644 orca-web-gateway.mjs orca-web-pair.mjs orca-web-lock.mjs \
  orca-web-desktop.html /usr/local/lib/orca-web/
printf '%s\n' "$remote_user" > /etc/orca-web-user
printf '%s\n' "$state" > /etc/orca-web-state
chmod 644 /etc/orca-web-user /etc/orca-web-state
ln -sf /usr/local/lib/orca-web/orca-web.sh /usr/local/bin/orca-web
# This template starts Orca through Coder; remove the legacy login hook if present.
if [[ -f /etc/profile.d/orca-web-coder.sh ]]; then
  rm /etc/profile.d/orca-web-coder.sh
fi
/usr/local/lib/orca-web/orca-web-init.sh
