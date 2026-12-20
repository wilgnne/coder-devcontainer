#!/bin/sh
set -eu
root=${WORKSPACE_STORAGE_ROOT:-/tank/docker/coder-workspaces}
root=${root%/}
case "$root/" in
  *[!A-Za-z0-9_./-]*|*//*|*/../*|*/./*|/tank/)
    echo "Prefixo de armazenamento inválido: $root" >&2
    exit 1 ;;
  /tank/*) ;;
  *) echo 'O prefixo deve ser um diretório absoluto sob /tank.' >&2; exit 1 ;;
esac
printf '{"root":"%s"}\n' "$root"
