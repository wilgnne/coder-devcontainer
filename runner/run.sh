#!/bin/bash
set -euo pipefail
base="/tank/docker/coder-workspaces/$WORKSPACE_ID"
project="coder-${WORKSPACE_ID}"
export COMPOSE_PROJECT_NAME="$project"
label="coder.direct.workspace=$WORKSPACE_ID"
mkdir -p "$base"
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

agent_token="$AGENT_TOKEN"
agent_script=$(printf '%s' "$BOOTSTRAP" | base64 -d)
unset AGENT_TOKEN BOOTSTRAP
repo_name=$(basename "${REPOSITORY%.git}")
[[ "$repo_name" =~ ^[a-zA-Z0-9_][a-zA-Z0-9._-]*$ ]] || exit 2
mkdir -p "$base/workspaces"
repo="$base/workspaces/$repo_name"
if [[ ! -d "$repo/.git" ]]; then
  tmp=$(mktemp -d "$base/clone.XXXXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  args=()
  if [[ -n "$BRANCH" ]]; then args+=(--branch "$BRANCH"); fi
  if [[ -n "${GIT_TOKEN:-}" ]]; then
    [[ "$REPOSITORY" == https://github.com/* ]] || exit 2
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader
    export GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GIT_TOKEN" | base64 -w0)"
  fi
  GIT_TERMINAL_PROMPT=0 git clone "${args[@]}" -- "$REPOSITORY" "$tmp/repo"
  mv -T "$tmp/repo" "$repo"
fi
unset GIT_TOKEN GIT_CONFIG_COUNT GIT_CONFIG_KEY_0 GIT_CONFIG_VALUE_0
cd "$repo"
config="$repo/.devcontainer/devcontainer.json"
if [[ ! -f "$config" ]]; then config="$repo/.devcontainer.json"; fi
if [[ ! -f "$config" ]]; then echo 'devcontainer.json ausente' >&2; exit 1; fi
node /opt/coder/config.cjs "$config" "$state"
devcontainer up --workspace-folder "$repo" --config "$config" \
  --override-config "$state/override.json" --id-label "$label" \
  --gpu-availability all --update-remote-user-uid-default never \
  --mount-workspace-git-root false --mount-git-worktree-common-dir false \
  --skip-post-attach --log-level info > "$state/result.json" || {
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
docker exec --user "$user" --workdir "$folder" "$cid" sh -c 'test -r /dev/kvm && test -w /dev/kvm && test -c /dev/nvidia0'
export CODER_AGENT_TOKEN="$agent_token"
docker exec -d --user "$user" --workdir "$folder" -e CODER_AGENT_TOKEN "$cid" sh -c "$agent_script"
echo "Agente iniciado em $cid ($user, $folder)"
