#!/bin/bash
set -euo pipefail
# Report progress before the final Dev Container exists. Keep the credential
# off the command line and send only fixed messages to the agent log endpoint.
agent_log() {
  printf 'Coder-Session-Token: %s\n' "$agent_token" |
    curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -X PATCH -H @- \
      -H 'Content-Type: application/json' \
      --data "{\"logs\":[{\"level\":\"$1\",\"output\":\"$2\"}]}" \
      "${CODER_AGENT_URL%/}/api/v2/workspaceagents/me/logs"
}

if [[ "$1" == start ]]; then
  agent_token="$AGENT_TOKEN"
  deadline=$((SECONDS + 120))
  while :; do
    code=$(agent_log info "Preparando o workspace." || true)
    [[ "$code" == 2?? ]] && break
    if (( SECONDS >= deadline )); then
      echo "[Erro] Coder não autorizou o agente (HTTP $code)." >&2
      exit 1
    fi
    sleep 2
  done
  phase="a preparação do armazenamento"
  trap 'agent_log error "Falha durante $phase. Verifique a montagem e o bloqueio do workspace." >/dev/null || true' EXIT
fi

root="${WORKSPACE_STORAGE_ROOT:?}"
if [[ "$root" == coder-workspaces ]]; then
  root=$(docker volume inspect coder-workspaces --format '{{.Mountpoint}}')
  mountpoint -q "$root" || { echo "Volume coder-workspaces ausente" >&2; exit 1; }
elif [[ "$1" == start && "$root" == /tank/* && $(stat -f -c %T "$root") != zfs ]]; then
  echo "O prefixo configurado requer ZFS montado." >&2
  exit 1
fi
if ! mountpoint -q "$root" || [[ ! -d "$root" ]]; then
  echo "Diretório de armazenamento indisponível: $root" >&2
  exit 1
fi
base="$root/$WORKSPACE_ID"
project="coder-${WORKSPACE_ID}"
export COMPOSE_PROJECT_NAME="$project"
label="coder.direct.workspace=$WORKSPACE_ID"
mkdir -p "$base"
if [[ "$1" == start ]]; then
  probe=$(mktemp "$base/.write-test.XXXXXXXX")
  rm "$probe"
fi
# A stop/delete can arrive while the detached runner holds the lock.
if [[ "$1" == stop || "$1" == delete ]]; then
  bootstrap=$(docker ps -q --filter "label=coder.direct.bootstrap=$WORKSPACE_ID")
  if [[ -n "$bootstrap" ]]; then
    # AutoRemove may have already removed a runner that just finished.
    if ! docker stop -t 5 "$bootstrap" && docker inspect "$bootstrap" >/dev/null 2>&1; then
      exit 1
    fi
  fi
fi
exec 9>"$base/.lock"
flock -w 60 9
state="$base/state"
mkdir -p "$state"
chmod 700 "$state"

containers() {
  docker ps -aq --filter "label=$label"
  docker ps -aq --filter "label=com.docker.compose.project=$project"
}

case "$1" in
  stop|delete)
    ids=$(containers | sort -u)
    if [[ -n "$ids" ]]; then
      if [[ "${CODER_ENABLE_ORCA:-}" == true && -s "$state/result.json" ]]; then
        node /opt/coder/stop-orca.cjs "$state/result.json"
      fi
      # Docker returns only hexadecimal IDs.
      docker stop $ids
      if [[ "$1" == delete ]]; then docker rm $ids; fi
    fi
    if [[ "$1" == delete ]]; then
      docker network ls -q --filter "label=com.docker.compose.project=$project" | xargs -r docker network rm
    fi
    exit 0 ;;
  start) ;;
  *) exit 2 ;;
esac

exec 3>&1 4>&2
exec > >(node /opt/coder/logs.cjs) 2>&1
logger=$!
finish_log() {
  exec 1>&3 2>&4 3>&- 4>&-
  wait "$logger"
  logger=""
}

stop_failed_start() {
  status=$?
  if [[ -n "${tmp:-}" ]]; then rm -rf -- "$tmp"; fi
  if (( status != 0 )); then
    echo "[Erro] Provisionamento interrompido (código $status)."
    agent_log error "Falha durante $phase (código $status). Consulte state/bootstrap.log no host Docker." >/dev/null || true
    containers | sort -u | xargs -r docker stop
  fi
  if [[ -n "$logger" ]]; then finish_log; fi
  if (( status != 0 )); then
    cat /tmp/coder-{git,docker,devcontainer,volumes}.log > "$state/bootstrap.log"
  fi
}
trap stop_failed_start EXIT
echo "[Volumes] Armazenamento: $WORKSPACE_STORAGE_ROOT ($root)"
unset AGENT_TOKEN
phase="o download do agente"
curl -fsSL --retry 3 "${CODER_AGENT_URL%/}/bin/coder-linux-$ARCH" -o /tmp/coder
chmod 755 /tmp/coder
phase="a preparação do repositório"
if [[ -n "$REPOSITORY" ]]; then
  repo_name=$(basename "${REPOSITORY%.git}")
elif [[ -f "$state/local-project-name" ]]; then
  # Keep the original path across workspace renames.
  repo_name=$(<"$state/local-project-name")
elif [[ -d "$base/workspaces/project/.git" ]]; then
  repo_name=project
else
  repo_name=$WORKSPACE_NAME
fi
[[ "$repo_name" =~ ^[a-zA-Z0-9_][a-zA-Z0-9._-]*$ ]] || exit 2
if [[ -z "$REPOSITORY" && ! -f "$state/local-project-name" ]]; then
  echo "$repo_name" > "$state/local-project-name.tmp"
  mv "$state/local-project-name.tmp" "$state/local-project-name"
fi
mkdir -p "$base/workspaces"
repo="$base/workspaces/$repo_name"
known_hosts="$state/known_hosts"
if [[ ! -d "$repo/.git" ]]; then
  tmp=$(mktemp -d "$base/clone.XXXXXXXX")
  args=()
  if [[ -n "$BRANCH" ]]; then args+=(--branch "$BRANCH"); fi
  if [[ -n "${GIT_TOKEN:-}" && "$REPOSITORY" == https://github.com/* ]]; then
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader
    export GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GIT_TOKEN" | base64 -w0)"
  fi
  clone() {
    echo "[Git] Clonando em $repo"
    GIT_TERMINAL_PROMPT=0 git clone --progress "${args[@]}" -- "$REPOSITORY" "$tmp/repo"
  }
  case "$REPOSITORY" in
    "") git init --initial-branch="${BRANCH:-main}" "$tmp/repo" ;;
    http://*|https://*) clone ;;
    ssh://*|*@*:*)
      phase="o clone SSH (confira a URL, a branch, a chave do Coder e o servidor)"
      touch "$known_hosts"
      chmod 600 "$known_hosts"
      CODER_AGENT_TOKEN="$agent_token" GIT_SSH_VARIANT=ssh \
        GIT_SSH_COMMAND="/tmp/coder gitssh -- -oBatchMode=yes -oStrictHostKeyChecking=accept-new -oHashKnownHosts=no -oUserKnownHostsFile=$known_hosts" \
        clone || {
          echo "[Git] Verifique a identidade do servidor em $known_hosts e o acesso da chave SSH do Coder ao repositório." >&2
          exit 1
        }
      ;;
    *) echo "[Git] URL não suportada." >&2; exit 1 ;;
  esac
  # Generate only on first checkout so restarts preserve local edits and deletions.
  dir="$tmp/repo/.devcontainer"
  if [[ ! -f "$dir/devcontainer.json" && ! -e "$tmp/repo/.devcontainer.json" ]]; then
    [[ ! -L "$dir" && ! -L "$dir/devcontainer.json" && ! -L "$tmp/repo/.devcontainer.json" ]] || {
      echo "Não foi possível criar a configuração sobre um link simbólico." >&2
      exit 1
    }
    mkdir -p "$dir"
    cat > "$dir/devcontainer.json" <<'JSON'
{
  "name": "Ubuntu",
  "image": "mcr.microsoft.com/devcontainers/base:ubuntu26.04",
  "remoteUser": "vscode"
}
JSON
  fi
  touch "$state/new-clone"
  mv -T "$tmp/repo" "$repo"
  echo "[Git] Repositório pronto."
else
  echo "[Git] Reutilizando repositório em $repo"
fi
unset GIT_TOKEN GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0
phase="a inicialização do Dev Container"
cd "$repo"
git config --global --add safe.directory "$repo"
if revision=$(git rev-parse --verify --quiet --short HEAD); then
  echo "[Git] Revisão $revision"
else
  echo "[Git] Repositório sem commits."
fi
echo "[Docker] Servidor $(docker version --format '{{.Server.Version}}')"
export BUILDKIT_PROGRESS=plain COMPOSE_PROGRESS=plain
config="$repo/.devcontainer/devcontainer.json"
if [[ ! -f "$config" ]]; then config="$repo/.devcontainer.json"; fi
if [[ ! -f "$config" ]]; then echo 'devcontainer.json ausente' >&2; exit 1; fi
node /opt/coder/config.cjs "$config" "$state"
echo "[Dev Containers] devcontainer up ($config)"
devcontainer up --workspace-folder "$repo" --config "$config" \
  --override-config "$state/override.json" --id-label "$label" \
  --update-remote-user-uid-default never \
  --mount-workspace-git-root false --mount-git-worktree-common-dir false \
  --skip-post-create --log-level info > "$state/result.json" || {
    cat "$state/result.json" >&2
    exit 1
  }
result() {
  node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]] || "")' "$state/result.json" "$1"
}
cid=$(result containerId)
user=$(result remoteUser)
folder=$(result remoteWorkspaceFolder)
[[ -n "$cid" && -n "$user" && -n "$folder" ]]
if [[ -f "$state/new-clone" ]]; then
  uid=$(docker exec --user "$user" "$cid" id -u)
  gid=$(docker exec --user "$user" "$cid" id -g)
  chown -hR "$uid:$gid" "$repo"
  rm "$state/new-clone"
fi
echo "[Docker] Contêineres deste workspace"
mapfile -t workspace_ids < <(containers | sort -u)
for id in "${workspace_ids[@]}"; do
  info=$(docker inspect --format '{{.Name}} {{index .Config.Labels "com.docker.compose.service"}} {{index .Config.Labels "com.docker.compose.container-number"}} {{index .Config.Labels "com.docker.compose.oneoff"}}' "$id")
  read -r current service number oneoff <<< "$info"
  if [[ "${oneoff,,}" == true ]]; then continue; fi
  target="$CONTAINER_PREFIX"
  if [[ -n "$service" ]]; then
    target+="-$service-$number"
  fi
  if [[ "$current" != "/$target" ]]; then
    docker rename "$id" "$target"
  fi
done
docker inspect --format '{{.Name}} | {{.Config.Image}} | {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "${workspace_ids[@]}"
node /opt/coder/volumes.cjs "$state" "${workspace_ids[@]}"
echo "[Dev Containers] devcontainer run-user-commands"
devcontainer run-user-commands --workspace-folder "$repo" --container-id "$cid" \
  --config "$config" --override-config "$state/override.json" --skip-post-attach
# Reapply the host trust learned at clone time even when only the container
# was recreated. Run as remoteUser and keep the private state directory outside.
if [[ -s "$known_hosts" ]]; then
  phase="a configuração do known_hosts do usuário"
  docker exec -i --user "$user" "$cid" sh -eu -c '
    umask 077
    mkdir -p "${HOME:?}/.ssh"
    file="$HOME/.ssh/known_hosts"
    while IFS= read -r entry; do
      host=${entry%% *}
      case "$host" in ""|"#"*) continue ;; esac
      if [ -s "$file" ]; then
        # Respect existing entries, including hashed hosts and revocations.
        if ssh-keygen -F "$host" -f "$file" >/dev/null; then
          continue
        else
          # Only status 1 means no match. Do not append on command errors.
          [ "$?" -eq 1 ] || exit 1
        fi
        # A pre-existing file may end without a newline.
        if [ -n "$(tail -c 1 "$file")" ]; then printf "\n" >> "$file"; fi
      fi
      printf "%s\n" "$entry" >> "$file"
    done
  ' < "$known_hosts"
fi
phase="a inicialização do agente"
docker cp /tmp/coder "$cid:/tmp/coder-direct"
docker exec --user "$user" "$cid" ln -sfn "$folder" /tmp/coder-workspace
echo "[Docker] Dev Container ${cid:0:12} pronto. Usuário $user, pasta $folder."
finish_log
for source in git devcontainer docker volumes; do
  docker cp "/tmp/coder-$source.log" "$cid:/tmp/coder-$source.log"
done
export CODER_AGENT_TOKEN="$agent_token"
docker exec -d --user "$user" --workdir "$folder" -e CODER_AGENT_TOKEN -e CODER_AGENT_URL \
  "$cid" /tmp/coder-direct agent
echo "Agente iniciado em $cid ($user, $folder)"
