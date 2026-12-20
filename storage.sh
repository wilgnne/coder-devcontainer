#!/bin/sh
set -eu
# An empty value delegates the default to Terraform.
root=${WORKSPACE_STORAGE_ROOT:-}
if [ -z "$root" ]; then
  echo '{"root":""}'
  exit 0
fi
root=${root%/}
case "$root/" in
  *[!A-Za-z0-9_./-]*|*//*|*/../*|*/./*|/tank/|/var/lib/docker/*)
    echo "Prefixo de armazenamento inválido: $root" >&2
    exit 1 ;;
  /*/*/) ;;
  *) echo 'Informe um diretório absoluto dedicado aos workspaces.' >&2; exit 1 ;;
esac
printf '{"root":"%s"}\n' "$root"
