---
display_name: Docker Dev Containers (Host)
description: Launch a repository's Dev Container on the host Docker daemon with persistent workspace storage.
icon: /icon/docker.png
tags: [docker, devcontainer, gpu, kvm]
---

# coder-devcontainer

[Português](docs/pt-BR.md) · [Releases](https://github.com/wilgnne/coder-devcontainer/releases) · [History](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

Give Coder a Git URL and an optional branch or tag. The template clones the repository once, runs its Dev Container on the host Docker daemon and starts the Coder agent inside the development container. The repository chooses the image, Dockerfile, Compose services and devices. A temporary runner handles provisioning and exits.

**Use a dedicated Docker host with trusted users and repositories.** Repository hooks can control the host through the Docker socket. Anyone who can change the checked-out code can affect later starts. Review [the security model](SECURITY.md) before installing.

## Install v10

Tested on Linux with Coder 2.40.1. The template requires Terraform 1.5 or newer and pins provider selections in `.terraform.lock.hcl`. The runner includes Docker CLI, Compose, Git, Node.js and Dev Containers CLI 0.93.0.

- Use a Linux Docker Engine that accepts API v1.47. The provisioner needs `sh`, `sed`, `curl` and permission to use `/var/run/docker.sock`.
- Use a Linux AMD64 host with access to GHCR. The template pulls `ghcr.io/wilgnne/coder-devcontainer-runner:v10` on demand and reuses the cached image. Keep each workspace on the same host. Use matching provisioner and container architectures.
- Make the Coder access URL reachable from the runner and development containers. A loopback address inside a container points to that container.
- Authenticate the Coder CLI against the intended deployment with template management permissions.

Download the template and its checksum with GitHub CLI. Run these commands in a fresh directory.

```sh
gh release download v10 --repo wilgnne/coder-devcontainer --pattern 'coder-devcontainer-v10.tar.gz*'
sha256sum -c coder-devcontainer-v10.tar.gz.sha256
mkdir template
tar -xzf coder-devcontainer-v10.tar.gz -C template
coder templates push docker-devcontainer-host --directory template
```

For private GitHub repositories, configure GitHub external authentication in Coder and append `--variable github_auth_id=YOUR_INTEGRATION_ID` to the push command. The token is used for the initial HTTPS clone from github.com. Configure developer credentials separately for later Git operations.

### Runner distribution

[GitHub Actions](.github/workflows/runner.yml) publishes the [runner image](https://github.com/wilgnne/coder-devcontainer/pkgs/container/coder-devcontainer-runner) to GHCR. Each template release selects a numbered tag. The provisioner checks the host daemon before creating the helper, including on stop and delete. A missing image is fetched through the Docker Engine API. No Docker CLI or registry login is needed inside Coder.

Keep older local images while upgrading workspaces from v9 or earlier. Terraform can still use the old image during cleanup.

### Try a workspace

This repository includes a [minimal Dev Container](.devcontainer/devcontainer.json) on `main`. Review the branch before running it. In Coder select **docker-devcontainer-host**, or run the following command.

```sh
coder create demo -t docker-devcontainer-host \
  --parameter repository=https://github.com/wilgnne/coder-devcontainer.git \
  --parameter branch=main
coder ssh demo -- 'pwd -P && id && git rev-parse --short HEAD'
```

Expect the checkout under `/workspaces/coder-devcontainer` and the agent running as `vscode`. Edit a file, stop and start the workspace, then confirm the change survived. Both parameters are immutable. Leave `branch` empty for the default branch. Use HTTPS without embedded credentials or a trailing slash.

## How a start works

```mermaid
flowchart TD
  C[Coder provisioner] -->|Docker socket| D[Host Docker Engine]
  D --> R[Temporary runner]
  R -->|Clone once| S[(Host workspace directory)]
  R -->|Dev Containers CLI via socket| D
  D --> A[Development container]
  D --> B[Optional Compose services]
  S -->|Checkout| A
  S -->|Named volume data| B
  R -->|Copy and start agent as remoteUser| A
  A -->|Agent connection| Coder[Coder server]
```

1. Terraform records the storage root. The runner mounts it at the same absolute path the daemon sees, locks the workspace and checks write access.
2. Git clones into a temporary directory and moves the checkout into place. Later starts reuse the working tree, including uncommitted changes. Pull updates yourself.
3. The runner reads `.devcontainer/devcontainer.json` or `.devcontainer.json` as JSONC, prepares volume mappings and runs `devcontainer up`.
4. It assigns Docker names, checks mounts and runs lifecycle commands through `devcontainer run-user-commands`. Editor attachment hooks are skipped.
5. It copies the agent into the development container and launches it as the resolved remote user. The provisioner removes the runner. No nested daemon is required.

| Operation | What changes |
| --- | --- |
| Stop | Stops project containers. The checkout and volumes remain. |
| Start | Reuses compatible containers and the existing checkout. |
| Rename | If enabled in Coder, stop and start to refresh Docker names. The UUID stays the same. |
| Delete | Removes project containers and Compose networks. Retains files and volumes for manual recovery or cleanup. |
| Rebuild | Create a new workspace from a committed revision. It gets a new UUID and separate data. |

For owner `alex` and workspace `demo`, a single container is `coder-alex-demo`. A Compose database is `coder-alex-demo-db-1`. The helper is `coder-alex-demo-runner`. Compose project names and storage use the workspace UUID. Avoid host port conflicts and explicit global container names.

## Storage and Compose

The default root is `/var/lib/docker-devcontainer-host/workspaces`. Docker creates it automatically. To use an existing directory like `/srv/workspaces` or a ZFS directory like `/tank/docker/coder-workspaces`, configure the **provisioner**. Paths under `/tank` require ZFS at startup.

For Coder with its built-in provisioner, merge [the override](coder-storage.override.yaml) into the Coder service in Compose or Arcane. Preserve the existing database and network configuration. The socket group must match the host socket GID, available via `stat -c %g /var/run/docker.sock`.

```yaml
services:
  coder:
    environment:
      WORKSPACE_STORAGE_ROOT: "${WORKSPACE_STORAGE_ROOT:-}"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    group_add:
      - "${DOCKER_GID}"
```

Set `DOCKER_GID` in the Compose environment. Optionally set `WORKSPACE_STORAGE_ROOT=/tank/docker/coder-workspaces`, create the directory on the host and recreate the service. The Docker daemon mounts the directory directly into the runner. Coder itself needs no storage bind. With external provisioners, put the socket and variables on the provisioner instead.

```text
<root>/<workspace-uuid>/
├── workspaces/<repository>/   Git checkout
├── volumes/<volume-key>/      Persistent local volume data
└── state/                     Generated configuration and CLI results
```

The template maps ordinary Compose named volumes and named Dev Container mounts through Docker's local bind driver. Services sharing a volume key share its directory. External volumes, custom drivers, existing driver options, bind mounts and tmpfs keep their own semantics. Images, build caches and anonymous volumes use Docker storage.

**Before upgrading**, back up the checkout and state and take application-consistent database backups. Terraform pins the original root. Changing the variable only affects new workspaces. Existing v6 workspaces may still depend on the Docker volume `coder-workspaces`. Protect it from pruning. Retain older runner tags while Terraform still references them for stop or delete. Moving data requires a separate migration.

### Example with a database

Commit both files in your project. The relative bind makes the checkout available at the path configured in the JSON.

`.devcontainer/devcontainer.json`

```json
{
  "dockerComposeFile": "compose.yaml",
  "service": "app",
  "workspaceFolder": "/workspaces/${localWorkspaceFolderBasename}",
  "remoteUser": "vscode"
}
```

`.devcontainer/compose.yaml`

```yaml
services:
  app:
    image: mcr.microsoft.com/devcontainers/base:ubuntu
    command: sleep infinity
    volumes:
      - ../..:/workspaces
    depends_on: [db]
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?Provide a development password}"
    volumes:
      - pgdata:/var/lib/postgresql/data
volumes:
  pgdata: {}
```

Supply the password to Compose before configuration is resolved. An interactive shell variable on the host is not automatically forwarded to the runner. Keep secrets out of Git. Connect to `db:5432` from the app. The database needs no host port.

### GPU and KVM

The template adds no device requests since v8. Include only the hardware the project needs. For an image or Dockerfile, add the following property to the JSON.

```json
{ "runArgs": ["--gpus=all", "--device=/dev/kvm:/dev/kvm:rw"] }
```

For Compose, add `gpus: all` and/or `devices: ["/dev/kvm:/dev/kvm:rw"]` to the relevant service. Configure the NVIDIA runtime on the host and grant the remote user access to KVM as needed. Host runtime defaults may expose devices independently. Recreate containers after changing device requests.

## Troubleshooting

During provisioning, open the Coder build log. Once connected, the agent replays bounded snapshots under **Git**, **Dev Containers**, **Docker** and **Volumes**. For continuous service output use `docker logs` on the host.

| Symptom | Check |
| --- | --- |
| Runner image missing | Check registry connectivity on the Docker host with `docker pull ghcr.io/wilgnne/coder-devcontainer-runner:v10`. For offline hosts, preload that exact tag with Docker save/load. |
| Agent offline | Check the access URL, architecture, executable `/tmp`, shell, `id` and `ln`. After an external container restart, stop and start through Coder. |
| Wrong working directory | Check the Compose bind and `workspaceFolder`. Run `pwd -P` to resolve the agent symlink. |
| Storage or volume conflict | Inspect the Volumes log and `docker volume inspect`. Verify the mount and back up the old location before migrating. |
| Container name already in use | Inspect Docker labels and resolve ownership before renaming anything. |
| Missing Git-ignored files | Make required inputs available before Compose resolution. The runner only clones committed files. |

See the [release history](CHANGELOG.md) for recovered versions and validation limits.
