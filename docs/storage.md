[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# Storage and Compose

## How the root is selected

For a new workspace, Terraform records the root once. Every start then uses the recorded location. A custom path must already exist. Use a dedicated absolute path with at least two components. The [validator](../storage.sh) rejects paths under `/var/lib/docker`, the bare `/tank` directory and relative path segments. A missing or invalid custom mount fails the start.

```mermaid
flowchart TD
  E["Compose / Arcane environment"] --> T["Provisioner reads WORKSPACE_STORAGE_ROOT"]
  T --> Q{"Value set?"}
  Q -->|Yes| Z["Existing directory<br/>ZFS required under /tank"]
  Q -->|No| B["Docker creates default directory"]
  Z --> U["Host root / workspace UUID"]
  B --> U
  U --> S["workspaces/"]
  U --> V["volumes/"]
  U --> F["state/"]
  style Z fill:#183758,stroke:#80baff,color:#fff
  style B fill:#103f38,stroke:#5adebd,color:#fff
```

The default root is `/var/lib/docker-devcontainer-host/workspaces`. Docker creates it automatically. To use an existing directory like `/srv/workspaces` or a ZFS directory like `/tank/docker/coder-workspaces`, configure the **provisioner**. Paths under `/tank` require ZFS at startup.

For Coder with its built-in provisioner, merge [the override](../coder-storage.override.yaml) into the Coder service in Compose or Arcane. Preserve the existing database and network configuration. The socket group must match the host socket GID, available via `stat -c %g /var/run/docker.sock`.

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
├── workspaces/<repository>/   Git working tree
├── volumes/<volume-key>/      Persistent local volume data
└── state/                     Generated configuration and CLI results
```

For a new project without a URL, `<repository>` uses the initial workspace name. Renaming the workspace keeps the original directory. Existing local projects in `project` keep that directory. A clone uses the repository basename. A new workspace with the same display name gets a different UUID. Reusing a name will not recover a local repository. Back up unpublished work, including untracked files, before migration.

The private `state/` directory may contain SSH host keys in `known_hosts`, generated overrides and a filtered `bootstrap.log` from a failed start. A previous failure log can survive a successful restart. Check its modification time. If Orca is enabled, protect the profile inside the Git metadata when backing up the project.

The template maps ordinary Compose named volumes and named Dev Container mounts through Docker's local bind driver. Services sharing a volume key share its directory. External volumes, custom drivers, existing driver options, bind mounts and tmpfs keep their own semantics. Images, build caches and anonymous volumes use Docker storage.

**Before upgrading**, back up the checkout and state and take application-consistent database backups. Terraform pins the original root. Changing the variable only affects new workspaces. Existing v6 workspaces may still depend on the Docker volume `coder-workspaces`. Protect it from pruning. Retain older runner tags while Terraform still references them for stop or delete. Moving data requires a separate migration.

## Who mounts what

The runner needs the entire root at the same absolute path the daemon sees. A project normally receives its own checkout and declared mounts. The generated Compose override lives outside the checkout.

```mermaid
flowchart TB
  C["Provisioner"] -->|Docker API| D["Docker Engine"]
  D --> R["Runner"]
  subgraph H["Host storage"]
    F["Storage root"] --> U["Workspace UUID"]
    U --> S["workspaces/"]
    U --> V["volumes/"]
    U --> J["state/"]
  end
  F -->|Bind| R
  R -->|Write overrides| J
  S -->|Bind| A["Dev Container"]
  V -->|Local driver| B["Compose services"]
  style R fill:#372951,stroke:#bca2ff,color:#fff
  style F fill:#183758,stroke:#80baff,color:#fff
```

## Named volumes on ZFS

In this example the root is `/tank/docker/coder-workspaces`. Each service receives its own directory through a named volume backed by a bind mount. Mount targets depend on the image and the project's Compose file.

```mermaid
flowchart TB
  R["Runner"] --> J["devcontainer.json + Compose"]
  J --> O["Generated volumes.json"]
  O --> D["Host Docker Engine"]
  subgraph Z["ZFS dataset / workspace UUID"]
    S["workspaces/demo"]
    P["volumes/pgdata"]
    K["volumes/cache"]
    M["volumes/objects"]
  end
  subgraph W["Compose project"]
    A["App + agent"]
    DB["PostgreSQL 17"]
    KV["Redis"]
    OBJ["MinIO"]
  end
  D -->|Start project| W
  S -->|/workspaces/demo| A
  P -->|/var/lib/postgresql/data| DB
  K -->|/data| KV
  M -->|/data| OBJ
  style Z fill:#183758,stroke:#80baff,color:#fff
  style W fill:#103f38,stroke:#5adebd,color:#fff
```

The host directories persist after workspace deletion. Removing a Docker volume record can leave its bind source intact. Inspect the actual source with `docker volume inspect` before cleanup. [Earlier designs](design-history.md) used different storage layouts.
