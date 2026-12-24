[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# Configuration

## Choose a project

All three workspace parameters are fixed at creation. The following behavior requires a runner built from the same revision as the template.

| Parameter | Default | Effect |
| --- | --- | --- |
| `repository` | Empty | Initialize Git in `workspaces/<workspace-name>` without a remote, or supply an HTTP(S) or SSH URL to clone. |
| `branch` | Empty | Use the remote default branch for clones or `main` for local projects. A clone accepts a branch or tag. A new repository needs a valid branch name. |
| `orca` | `false` | Install [Orca Web and Codex](#orca-web-and-codex) when enabled. |

For a local project, leave the Git URL blank in Coder. For a clone, use a URL such as `https://github.com/owner/project.git` without embedded credentials or a trailing slash. The checkout directory uses the final URL component without its `.git` suffix.

The runner checks `.devcontainer/devcontainer.json` first, then `.devcontainer.json`. During initial setup only, if both are absent, it writes the following file to `.devcontainer/devcontainer.json`.

```json
{
  "name": "Ubuntu",
  "image": "mcr.microsoft.com/devcontainers/base:ubuntu26.04",
  "remoteUser": "vscode"
}
```

The runner leaves this file uncommitted. Review it before adding it to Git. Existing configurations are parsed as JSONC. Invalid configuration stops startup. On later starts the runner reuses the working tree, so restore a removed configuration before restarting. Local projects have no initial commit. Create one before publishing to a remote.

Use trusted projects on a dedicated Docker host. Hooks can run in the runner with Docker socket access. Review the [security model](../SECURITY.md) before granting access.

## Private repositories

For SSH, register the workspace owner's public key from **Coder → Settings → SSH Keys** with the Git provider. Use `git@github.com:owner/repo.git` or `ssh://git@git.example.org:2222/team/repo.git`. The runner uses Coder's `gitssh` for the initial clone. No GitHub integration is required for SSH. Only run trusted projects since the agent can obtain the owner's Git key.

The runner uses `StrictHostKeyChecking=accept-new`. It trusts the first key it sees for each SSH host and port and stores it in `<storage-root>/<workspace-UUID>/state/known_hosts`. A first connection can be intercepted. After a key change, verify the new fingerprint independently before removing the old entry. Each workspace starts with its own trust history. At each SSH startup, including restarts with an existing checkout, the runner copies missing public host entries to the remote user's `~/.ssh/known_hosts` after lifecycle commands. Existing host entries take precedence. The agent uses Coder's Git SSH credentials for pull and push. The container needs OpenSSH, including `ssh-keygen`, and a writable SSH directory. If the server rotates keys, check both files. The container keeps its own policy for other servers. Remove any previous `ssh_known_hosts` template override when upgrading.

For private GitHub repositories over HTTPS, configure GitHub external authentication in Coder and append `--variable github_auth_id=YOUR_INTEGRATION_ID` to the push command. The token is used for the initial HTTPS clone from github.com. Configure developer credentials separately for later Git operations.

## Runner distribution

[GitHub Actions](../.github/workflows/release.yml) publishes the [runner image](https://github.com/wilgnne/coder-devcontainer/pkgs/container/coder-devcontainer-runner) to GHCR. Each template release selects a numbered tag. The provisioner checks the host daemon before creating the helper, including on stop and delete. A missing image is fetched through the Docker Engine API. No Docker CLI or registry login is needed inside Coder.

Use the [release ZIP](../README.md#2-publish-the-template) for installation. The release workflow sets the runner image in the packaged template. Keep older images available for stop and delete operations recorded in Terraform state.

Packaging a development checkout alone leaves its image reference unchanged. To exercise runner changes, build `runner/` under a unique tag on a dedicated test host and point a test copy of `main.tf` at that image. Follow the [disposable deployment procedure](../CONTRIBUTING.md) and keep the current workspace running.

## Example with a database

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

Supply the password before the runner resolves Compose, for example through a protected project environment file prepared during staging. An interactive shell variable on the host is not automatically forwarded to the runner. Keep secrets out of Git. Connect to `db:5432` from the app. The database needs no host port.

## GPU and KVM

The template leaves device requests to the project. Include only the hardware the project needs. For an image or Dockerfile, add the following property to the JSON.

```json
{ "runArgs": ["--gpus=all", "--device=/dev/kvm:/dev/kvm:rw"] }
```

For Compose, add `gpus: all` and/or `devices: ["/dev/kvm:/dev/kvm:rw"]` to the relevant service. Configure the NVIDIA runtime on the host and grant the remote user access to KVM as needed. Host runtime defaults may expose devices independently. Recreate containers after changing device requests.

## Orca Web and Codex

<img src="orca.png" alt="Orca ADE" width="48">

Choose `orca=true` at creation. Existing workspaces default to false. This option is immutable because it changes the container security profile at creation. Keep existing environments until you have migrated any uncommitted work.

The deployment needs public Coder apps and wildcard HTTPS with WebSocket upgrades. Use a trusted Debian or Ubuntu Dev Container with Bash, Git, APT, root or passwordless sudo, and a writable Git checkout. The installer downloads checksum-pinned Orca 1.4.317 and the full Codex CLI 0.179.0 package when Codex is absent. A preinstalled Codex takes precedence. The profile under `.git/coder-orca-web/profile` is private to the workspace user. Deleting its checkout removes the profile. Treat backups as credentials.

The pinned Linux package includes the [official Orca supervisor](https://github.com/stablyai/orca/tree/v1.4.317/src/cli/runtime/serve/updates). The agent runs its CLI as the workspace user with `serve --supervise` and the terminal daemon. Desktop can request an orcad update over the paired connection. Allow outbound HTTPS and free space in the persistent profile for staging. The installed base stays pinned. Orca selects the active runtime on restart.

During a planned stop or deletion, the matching runner asks Orca to exit as the Dev Container remote user before Docker stops the container. The wrapper waits for the supervisor while holding its service lock. This applies after an enabled workspace has started with the updated template and runner. The first transition may still use the previous stop request. Shutdown is best effort so a missing or hung installation cannot block workspace teardown indefinitely.

A forced shutdown or another active client can leave profile participants behind. On Linux a container restart may change the PID namespace even when the hostname and kernel boot ID stay the same. [Orca checks ownership during maintenance](https://github.com/stablyai/orca/blob/v1.4.317/src/main/persistence/profile-state/access/profile-state-access-owner.ts) and can roll back an update if it cannot prove a participant exited. The template leaves these records intact. If this repeats after other clients have exited, preserve the private profile and contact Orca support.

For an existing Orca-enabled workspace, save work and update to a template version containing these scripts at the next planned Coder restart. Editing the checkout alone leaves the old process running. Keep the same checkout and private profile. Check `orca-web status`, reconnect Desktop to the existing host and check for updates there. Expect a brief disconnect during activation. If the backend stays unavailable, check disk space, network access and terminal daemon startup locally. Repeated failures can stop the supervisor. Preserve the profile and avoid forcing restarts or sharing private logs.

| App | Loopback port | Access |
| --- | --- | --- |
| Orca Web | 6770 | Public gateway with native Orca authentication |
| Orca backend | 6771 | Internal only |
| Abrir Orca | 6772 | Workspace owner |
| Parear Orca Desktop | 6772 | Workspace owner |

Use **Abrir Orca** to open the pairing confirmation in Orca Mobile. Use **Parear Orca Desktop** to connect Orca Desktop. Keep pairing links out of logs. In a trusted workspace terminal, use `orca-web cli account add --agent codex` for managed sign-in. Desktop accounts stay on their own host. For standalone CLI use `codex login --device-auth`. No account is bundled.

The runner includes a seccomp policy. It applies this policy only to the project container or selected Compose development service. Existing project seccomp declarations take priority and can still block sandboxing. The policy adapts [Moby's default profile](https://github.com/moby/profiles/blob/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json) under [Apache 2.0](../orca/LICENSE.moby). It also permits clone, unshare, mount, umount2 and pivot_root for bubblewrap. This increases kernel exposure. The template grants no extra capabilities, leaves seccomp filtering enabled and requires a host that allows unprivileged user namespaces. A host LSM or outer Docker policy may still restrict them.

Run `orca-web status` and `codex sandbox -- sh -c 'id; grep ^Seccomp /proc/self/status'` in the development container. For a read-only agent check, use `codex exec --sandbox read-only "Run hostname and pwd"`. Run gateway tests with `node --test orca/runtime/orca-web-gateway.test.mjs` from this repository.

### Refreshing Orca invitations

For Blueprint, run `orca-web cli pair --address <host> --environment local --rotate --json` for every request. Read `result.pairingUrl` privately and never log or cache the response. The updated wrapper adds `--rotate` automatically to `cli pair`. Use the explicit flag on older installations of the wrapper with Orca v1.4.317.

Opening or reloading the pairing page, **Gerar link de acesso**, **Atualizar** and `orca-web pair HTTPS_APP_URL` each request a new single-use invitation. Desktop and Web share one invitation. Only the most recently issued pending invitation in the same scope remains valid, including across tabs and concurrent CLI calls. Mobile uses a separate scope. Already paired clients stay paired. Existing workspaces need the updated runtime scripts for the page changes.
