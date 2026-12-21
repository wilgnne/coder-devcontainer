# Contributing

Start from a branch of main. Keep changes focused and explain any effect on existing workspaces, especially during stop, upgrade and deletion.

Run these checks with Terraform, Bash and Node.js installed.

```sh
terraform fmt -check
terraform init -backend=false -lockfile=readonly
terraform validate
sh -n invoke.sh
sh -n storage.sh
bash -n runner/run.sh
for file in runner/*.cjs; do node --check "$file" || exit 1; done
```

For integration tests, use a disposable Coder deployment and dedicated Docker host. Build the runner under a unique development tag and update the image in the test copy of main.tf. Publish the template under a separate name.

1. Create a workspace from the sample Dev Container. Check the agent user, project path and logs.
2. Test a Compose repository with two services and a shared volume. Write a marker in the clone and the volume.
3. Stop and start. Verify markers, container names, labels and the absence of an idle runner.
4. Delete the test workspace. Confirm the containers and project network are gone and data remains.
5. Document the tested versions, expected results and any skipped cases in the pull request. Remove secrets and personal host details from logs.

### Private SSH clones

On the disposable deployment, authorize only the test user's Coder public key on a private Git repository. Use two fresh workspace UUIDs.

- Exercise a real Coder build from an empty workspace. Wait for the main agent to connect after Terraform completes. Running the helper with an already registered token misses the first-build authorization race.
- Request a nonexistent branch and verify the agent logs report the clone failure and Docker removes the runner. Stop another workspace during bootstrap and verify no runner or project container remains running.
- Clone using both `git@host:team/repo.git` and `ssh://git@host:2222/team/repo.git`. Verify the requested branch and unmodified origin URL.
- Check that each UUID has its own `state/known_hosts` with mode 0600. Retry a failed clone with the same UUID after rotating the test server key. SSH must reject the changed key. Verify that a fresh UUID accepts it. Confirm that access denial removes the incomplete checkout and logs omit key material.
- In a disposable private repository, push a new commit from a second checkout. As the Dev Container remote user, run `git pull --ff-only`, commit a change and push to a test branch. Verify both commit IDs from the server. Restart and check that unrelated known_hosts entries remain intact and the server key appears once. A rotated server key must still fail verification.
- Restart an existing clone with a local edit and verify it survives without SSH access.

## Releases

Use a full clone and run `scripts/check.sh` with Terraform, Node.js, Bash, zip and unzip. The check validates the extracted installation archive. On pull requests, GitHub Actions also builds the Linux AMD64 runner. The active main ruleset in [.github/main-ruleset.json](.github/main-ruleset.json) requires an up-to-date PR, resolved conversations and **Validate template** from GitHub Actions. Administrators can compare it with `gh api repos/{owner}/{repo}/rulesets` and fetch the individual rule by ID. Editing JSON alone does not update GitHub.

Each merge or squash into main publishes one numbered release. Use a descriptive PR title for the generated notes. Do not push version tags manually. `scripts/version.sh` counts first-parent commits after v12. On a feature branch this is only an estimate. The source checkout keeps its development image. Only the staged installation archive receives the release image tag.

The Template workflow uses the built-in token to publish the runner to GHCR under the version, sha-<commit> and main tags. Keep the package public and grant this repository write access. The workflow checks anonymous access before publishing a GitHub Release with the installation ZIP and its SHA-256 file. Use the installation instructions in [README.md](README.md) to verify downloads.

### Operator recovery

1. Find the push with `gh run list --workflow release.yml --branch main --event push` and check `gh run view RUN_ID --log-failed`. Redact credentials before sharing logs.
2. For transient errors use `gh run rerun RUN_ID --failed` and `gh run watch RUN_ID --exit-status`. For the current main commit, `gh workflow run release.yml --ref main` also works. A published release is skipped. A retry reuses its versioned image after checking the revision and replaces draft assets.
3. Check `gh release view VERSION --json assets,tagName,url` and pull the numbered runner anonymously. For a defective release, revert via PR to publish a new version. Never rewrite tags. Existing workspaces can keep the previous template and cached runner.

For local packaging, run `scripts/package.sh zip > /tmp/template.zip` or `scripts/package.sh > /tmp/template.tar.gz` from a clean checkout. The script adds Coder metadata from `docs/coder-frontmatter.yaml`. Extract before using the CLI.
