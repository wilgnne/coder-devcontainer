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

## Publishing the runner

Changes to runner files or the workflow on main publish the main tag and a commit-specific tag. Manual runs are also available. For a release, update the numbered image tag in main.tf and the installation guides, then push the matching Git tag (for example, v11). Wait for the publish workflow and verify anonymous pulls before distributing the template. Keep release tags immutable. The host caches each version by tag.

## Packaging the Coder template

Keep the public README free of YAML front matter. Generate the release archive from a clean checkout so Coder receives the display name, icon, description and tags from `docs/coder-frontmatter.yaml`.

```sh
./scripts/package.sh > coder-devcontainer.tar.gz
./scripts/package.sh zip > coder-devcontainer.zip
```

Extract this archive before running `coder templates push` to include the template metadata.
