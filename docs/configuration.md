[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# Configuration

## Private repositories

For SSH, register the workspace owner's public key from **Coder → Settings → SSH Keys** with the Git provider. Use `git@github.com:owner/repo.git` or `ssh://git@git.example.org:2222/team/repo.git`. The runner uses Coder's `gitssh` for the initial clone. No GitHub integration is required for SSH. Only run trusted projects since the agent can obtain the owner's Git key.

The runner uses `StrictHostKeyChecking=accept-new`. It trusts the first key it sees for each SSH host and port and stores it in `<storage-root>/<workspace-UUID>/state/known_hosts`. A first connection can be intercepted. After a key change, verify the new fingerprint independently before removing the old entry. Each workspace starts with its own trust history. At each SSH startup, including restarts with an existing checkout, the runner copies missing public host entries to the remote user's `~/.ssh/known_hosts` after lifecycle commands. Existing host entries take precedence. The agent uses Coder's Git SSH credentials for pull and push. The container needs OpenSSH, including `ssh-keygen`, and a writable SSH directory. If the server rotates keys, check both files. The container keeps its own policy for other servers. Remove any previous `ssh_known_hosts` template override when upgrading.

For private GitHub repositories over HTTPS, configure GitHub external authentication in Coder and append `--variable github_auth_id=YOUR_INTEGRATION_ID` to the push command. The token is used for the initial HTTPS clone from github.com. Configure developer credentials separately for later Git operations.

## Runner distribution

[GitHub Actions](../.github/workflows/runner.yml) publishes the [runner image](https://github.com/wilgnne/coder-devcontainer/pkgs/container/coder-devcontainer-runner) to GHCR. Each template release selects a numbered tag. The provisioner checks the host daemon before creating the helper, including on stop and delete. A missing image is fetched through the Docker Engine API. No Docker CLI or registry login is needed inside Coder.

Keep older local images while upgrading workspaces from v9 or earlier. Terraform can still use the old image during cleanup.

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

Supply the password to Compose before configuration is resolved. An interactive shell variable on the host is not automatically forwarded to the runner. Keep secrets out of Git. Connect to `db:5432` from the app. The database needs no host port.

## GPU and KVM

The template adds no device requests since v8. Include only the hardware the project needs. For an image or Dockerfile, add the following property to the JSON.

```json
{ "runArgs": ["--gpus=all", "--device=/dev/kvm:/dev/kvm:rw"] }
```

For Compose, add `gpus: all` and/or `devices: ["/dev/kvm:/dev/kvm:rw"]` to the relevant service. Configure the NVIDIA runtime on the host and grant the remote user access to KVM as needed. Host runtime defaults may expose devices independently. Recreate containers after changing device requests.

## Orca Web and Codex

<img src="orca.png" alt="Orca ADE" width="48">

Package this checkout with `scripts/package.sh zip > template.zip` and upload the archive to Coder. Choose `orca=true` at creation. Existing workspaces default to false. This option is immutable because it changes the container security profile at creation. Keep existing environments until you have migrated any uncommitted work.

The deployment needs public Coder apps and wildcard HTTPS with WebSocket upgrades. Use a trusted Debian or Ubuntu Dev Container with Bash, Git, APT, root or passwordless sudo, and a writable Git checkout. The installer downloads checksum-pinned Orca 1.4.317 and the full Codex CLI 0.179.0 package when Codex is absent. A preinstalled Codex takes precedence. The profile under `.git/coder-orca-web/profile` is private to the workspace user. Deleting its checkout removes the profile. Treat backups as credentials.

| App | Loopback port | Access |
| --- | --- | --- |
| Orca Web | 6770 | Public gateway with native Orca authentication |
| Orca backend | 6771 | Internal only |
| Abrir Orca | 6772 | Workspace owner |
| Parear Orca Desktop | 6772 | Workspace owner |

Use **Abrir Orca** to open the pairing confirmation in Orca Mobile. Use **Parear Orca Desktop** to connect Orca Desktop. Keep pairing links out of logs. In a trusted workspace terminal, use `orca-web cli account add --agent codex` for managed sign-in. Desktop accounts stay on their own host. For standalone CLI use `codex login --device-auth`. No account is bundled.

The v11 runner includes a seccomp policy. It applies this policy only to the project container or selected Compose development service. Existing project seccomp declarations take priority and can still block sandboxing. The policy adapts [Moby's default profile](https://github.com/moby/profiles/blob/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json) under [Apache 2.0](../orca/LICENSE.moby). It also permits clone, unshare, mount, umount2 and pivot_root for bubblewrap. This increases kernel exposure. The template grants no extra capabilities, leaves seccomp filtering enabled and requires a host that allows unprivileged user namespaces. A host LSM or outer Docker policy may still restrict them.

Run `orca-web status` and `codex sandbox -- sh -c 'id; grep ^Seccomp /proc/self/status'` in the development container. For a read-only agent check, use `codex exec --sandbox read-only "Run hostname and pwd"`. Run gateway tests with `node --test orca/runtime/orca-web-gateway.test.mjs` from this repository.
