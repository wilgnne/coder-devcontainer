[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# Workspace architecture

The provisioner talks to the Docker Engine on the workspace host. The diagram shows a deployment with Coder and its database managed by Compose or Arcane. An external provisioner can also hold the socket.

```mermaid
flowchart TB
  U["Dashboard · SSH · IDE"] <--> C["Coder server"]
  C --- DB[("Coder database")]
  C --> T["Terraform provisioner"]
  T -->|Docker socket| D["Host Docker Engine"]
  D -->|Create| R["Temporary runner"]
  R -->|Dev Containers CLI| D
  R -->|Clone, initialize or reuse| S[("Workspace files")]
  D --> W["Dev Container"]
  S -->|Bind checkout| W
  R -->|Copy and start| A["Coder agent inside Dev Container"]
  W --- A
  A -.->|Connect| C
  style R fill:#372951,stroke:#bca2ff,color:#fff
  style S fill:#183758,stroke:#80baff,color:#fff
  style W fill:#103f38,stroke:#5adebd,color:#fff
```

## Startup sequence

Every start uses a temporary runner. Docker can reuse a cached image. The first start prepares a [new or cloned Git project](configuration.md#choose-a-project).

```mermaid
sequenceDiagram
  participant C as Coder
  participant D as Docker host
  participant R as Runner
  participant S as Storage
  participant W as Dev Container
  C->>D: Apply Terraform template
  opt Runner image missing
    D->>D: Pull versioned image from GHCR
  end
  D->>R: Start helper with Docker socket
  C->>C: Complete Terraform and register agent
  R->>C: Wait for an authenticated agent log write
  R->>C: Stream filtered provisioning logs
  R->>C: Fetch agent binary
  alt New checkout
    R->>S: Clone or initialize Git repository
  else Existing checkout
    R->>S: Reuse local changes
  end
  S-->>R: Dev Container configuration
  R->>S: Prepare volume mappings
  R->>D: devcontainer up
  D->>W: Start project and mount checkout
  R->>W: Run project hooks
  R->>W: Copy agent and logs
  R->>W: Launch agent as remoteUser
  par Agent connection
    W->>C: Authenticate and publish logs
  and Runner cleanup
    R-->>D: Exit
    D->>D: Remove helper
  end
```

## Provisioning steps

1. Terraform records the storage root. The runner mounts it at the same absolute path the daemon sees, locks the workspace and checks write access.
2. The runner clones or initializes Git in a temporary directory, adds the Ubuntu configuration if needed and moves the project into place. Later starts reuse the working tree, including uncommitted changes. Pull updates yourself.
3. The runner reads `.devcontainer/devcontainer.json` or `.devcontainer.json` as JSONC, prepares volume mappings and runs `devcontainer up`.
4. It assigns Docker names, checks mounts and runs lifecycle commands through `devcontainer run-user-commands`. Editor attachment hooks are skipped.
5. It copies the agent into the development container and launches it as the resolved remote user. Docker auto-removes startup runners. No nested daemon is required.

| Operation | What changes |
| --- | --- |
| Stop | Stops project containers. The checkout and volumes remain. |
| Start | Reuses compatible containers and the existing checkout. |
| Rename | If enabled in Coder, stop and start to refresh Docker names. The UUID stays the same. |
| Delete | Removes project containers and Compose networks. Retains files and volumes for manual recovery or cleanup. |
| Rebuild | A new workspace gets a new UUID and separate data. Back up local work first. A clone can only retrieve revisions published to the remote. |

For owner `alex` and workspace `demo`, a single container is `coder-alex-demo`. A Compose database is `coder-alex-demo-db-1`. The stop or delete helper is `coder-alex-demo-runner`. Startup uses `coder-<UUID>-bootstrap-runner`. Compose project names and storage use the workspace UUID. Avoid host port conflicts and explicit global container names.

## What stays running

This example uses three Compose services. The repository decides which services and devices to request. A single-image project can run with just the development container.

```mermaid
flowchart TB
  C["Coder server"] <-->|Agent| A
  subgraph P["Workspace Compose network"]
    A["Dev Container + agent"] --> DB["PostgreSQL"]
    A --> K["Redis"]
    A --> M["MinIO"]
  end
  S[("Persistent checkout")] --> A
  G["GPU / KVM"] -.->|Optional| A
  style A fill:#103f38,stroke:#5adebd,color:#fff
  style S fill:#183758,stroke:#80baff,color:#fff
```

## Logs

Terraform starts the runner and returns so Coder can register the agent token. The runner waits up to two minutes for an authenticated log write before invoking Git. A successful Terraform build only confirms that the runner started. Wait for the agent to connect. Stop and delete cancel any pending startup runner before acquiring the workspace lock.

Check the agent logs for startup progress and failures. While the runner is active, administrators can inspect `docker logs coder-<UUID>-bootstrap-runner`. After a failure in the clone or Dev Container setup, the last filtered diagnostic log is available under `<storage-root>/<UUID>/state/bootstrap.log`. Treat it as private workspace data.

The runner checks for pending lines every 400 ms and sends up to 64 per request. Each source has its own queue. A failed request is retried, so an ambiguous response can cause duplicates. The runner allows a short final drain before starting the agent. Missing lines can result from network failures or the per-source limits.

| Source | Byte budget | Snapshot inside the Dev Container |
| --- | ---: | --- |
| Git | 32,000 | `/tmp/coder-git.log` |
| Dev Containers | 160,000 | `/tmp/coder-devcontainer.log` |
| Docker | 192,000 | `/tmp/coder-docker.log` |
| Volumes | 32,000 | `/tmp/coder-volumes.log` |

Live delivery stops for a source when its budget is exhausted. The local snapshot retains early and recent lines, marking omitted lines. Filtering reduces credential exposure. Review diagnostics before sharing them.

The startup script separately checks the working directory, user and available devices.

```mermaid
flowchart TB
  subgraph R["Temporary runner"]
    G["Git"] --> L["Filter and classify"]
    V["Volumes"] --> L
    D["Docker / BuildKit"] --> L
    CLI["Dev Containers"] --> L
  end
  L -->|Live batches| A["Coder agent log API"]
  L -->|Copy four snapshots| F["/tmp/coder-*.log"]
  I["Startup diagnostics"] --> A
  A --> UI["Workspace log tabs"]
  style L fill:#372951,stroke:#bca2ff,color:#fff
  style UI fill:#103f38,stroke:#5adebd,color:#fff
```

## Troubleshooting

Start with the Coder build log for Terraform and runner creation failures. Switch to [agent logs](#logs) for project setup. For continuous service output use `docker logs` on the host.

| Symptom | Check |
| --- | --- |
| Runner image missing | Check registry connectivity on the Docker host and pull the exact image referenced by the installed template. For offline hosts, preload that tag with Docker save/load. |
| Build succeeded, agent still offline | Check runner progress and the Coder access URL. If authorization times out before storage setup, there may be no new `bootstrap.log`. |
| Missing configuration on restart | Restore a supported JSON file in the persistent project. Automatic generation runs only during initial setup. |
| Agent exited after startup | Check the access URL, architecture, executable `/tmp`, shell, `id` and `ln`. After an external container restart, stop and start through Coder. |
| Wrong working directory | Check the Compose bind and `workspaceFolder`. Run `pwd -P` to resolve the agent symlink. |
| Storage or volume conflict | Inspect the Volumes log and `docker volume inspect`. Verify the mount and back up the old location before migrating. |
| Container name already in use | Inspect Docker labels and resolve ownership before renaming anything. |
| Missing Git-ignored files | Make required inputs available before Compose resolution. The runner only clones committed files. |

See the [release history](../CHANGELOG.md) for recovered versions and validation limits.
