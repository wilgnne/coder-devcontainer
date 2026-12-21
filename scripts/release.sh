#!/usr/bin/env bash
set -euo pipefail
[[ $GITHUB_REF == refs/heads/main && $(git rev-parse HEAD) == "$GITHUB_SHA" ]]
version=$(scripts/version.sh)
image="ghcr.io/${GITHUB_REPOSITORY,,}-runner"
file="coder-devcontainer-$version.zip"
if git rev-parse --verify -q "refs/tags/$version" >/dev/null; then
  [[ $(git rev-list -1 "$version") == "$GITHUB_SHA" ]] || exit 1
fi
if draft=$(gh release view "$version" --json isDraft -q .isDraft); then
  if [[ $draft == false ]]; then
    echo "$version already published"
    exit 0
  fi
fi

RUNNER_IMAGE="$image:$version" scripts/package.sh zip > "$file"
unzip -tq "$file"
sha256sum "$file" > "$file.sha256"

echo "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
revision=org.opencontainers.image.revision
if ! docker pull "$image:$version" 2>"$RUNNER_TEMP/pull-error"; then
  cat "$RUNNER_TEMP/pull-error" >&2
  grep -Eqi "manifest unknown|not found|manifest_unknown" "$RUNNER_TEMP/pull-error" || exit 1
  docker build --platform linux/amd64 --label "$revision=$GITHUB_SHA" \
    --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
    -t "$image:$version" runner
  docker push "$image:$version"
fi
[[ $(docker inspect -f "{{index .Config.Labels \"$revision\"}}" "$image:$version") == "$GITHUB_SHA" ]]
docker tag "$image:$version" "$image:sha-$GITHUB_SHA"
docker push "$image:sha-$GITHUB_SHA"
anon=$(mktemp -d)
docker --config "$anon" pull "$image:$version"
digest=$(docker inspect -f '{{index .RepoDigests 0}}' "$image:$version")
if [[ $(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) == "$GITHUB_SHA" ]]; then
  docker tag "$image:$version" "$image:main"
  docker push "$image:main"
fi

if [[ $draft != true ]]; then
  gh release create "$version" --draft --target "$GITHUB_SHA" --title "$version" \
    --generate-notes --notes "Upload $file in Coder. Runner (linux/amd64) — $digest"
fi
gh release upload "$version" "$file" "$file.sha256" --clobber
gh release edit "$version" --draft=false
