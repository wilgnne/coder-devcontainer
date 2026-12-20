#!/bin/sh
set -eu
api() {
  curl --silent --show-error --fail-with-body --unix-socket /var/run/docker.sock "$@" 
}
url=http://localhost/v1.47/containers
if [ "${1:-}" = follow ]; then
  id=$(cat .runner-id)
  rm .runner-id
else
  # Older v6 workspaces keep their original volume. Never replace missing data.
  case "$REQUEST" in
    *'"Target":"__CODER_VOLUME_MOUNTPOINT__"'*)
      volume=$(api http://localhost/v1.47/volumes/coder-workspaces) || {
        echo "Volume legado coder-workspaces indisponível." >&2
        exit 1
      }
      mountpoint=$(printf '%s' "$volume" | sed -n 's|.*"Mountpoint":"\(/[^"]*\)".*|\1|p')
      case "$mountpoint" in
        *[!A-Za-z0-9_./-]*|'') echo 'Mountpoint Docker inválido' >&2; exit 1 ;;
        */coder-workspaces/_data) ;;
        *) echo 'É necessário um volume Docker local chamado coder-workspaces' >&2; exit 1 ;;
      esac
      REQUEST=$(printf '%s' "$REQUEST" | sed "s|\"Target\":\"__CODER_VOLUME_MOUNTPOINT__\"|\"Target\":\"$mountpoint\"|")
      ;;
  esac
  # Older destroy requests have no hostname.
  runner=$(printf '%s' "$REQUEST" | sed -n 's/.*"Hostname":"\(coder-[a-zA-Z0-9_.-]*-runner\)".*/\1/p')
  response=$(printf '%s' "$REQUEST" | api -H 'Content-Type: application/json' --data-binary @- "$url/create${runner:+?name=$runner}") || {
    echo "$response" >&2
    exit 1
  }
  id=$(printf '%s' "$response" | sed -n 's/^.*"Id":"\([0-9a-f]*\)".*$/\1/p')
  test -n "$id"
  if [ "${1:-}" = create ]; then
    printf '%s' "$id" > .runner-id
    exit 0
  fi
fi
trap 'api -X DELETE "$url/$id?force=true" >/dev/null' EXIT
api -X POST "$url/$id/start"
if [ "${1:-}" = follow ]; then
  api --no-buffer "$url/$id/logs?stdout=true&stderr=true&follow=true"
fi
status=$(api -X POST "$url/$id/wait")
case "$status" in
  *'"StatusCode":0,'*|*'"StatusCode":0}'*) echo "Operação concluída" ;;
  *) echo "Falha no auxiliar: $status" >&2; exit 1 ;;
esac
