#!/bin/sh
set -eu
if [ -z "${WORKSPACE_STORAGE_ROOT:-}" ]; then
  echo '{"root":"coder-workspaces"}'
  exit 0
fi
root=$WORKSPACE_STORAGE_ROOT
root=${root%/}
case "$root/" in
  *[!A-Za-z0-9_./-]*|*//*|*/../*|*/./*|/tank/)
    echo "Prefixo de armazenamento inválido: $root" >&2
    exit 1 ;;
  /tank/*) ;;
  *) echo 'O prefixo deve ser um diretório absoluto sob /tank.' >&2; exit 1 ;;
esac
printf '{"root":"%s"}\n' "$root"
