[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# How the design evolved

These diagrams show earlier designs and alternatives considered during development. For installation, follow the [current architecture](architecture.md) and [storage guide](storage.md).

## Current design

The [current runner](../runner/run.sh) uses the host Docker daemon and persistent storage keyed by workspace UUID. A workspace can begin with a clone or a local Git repository. The runner supplies an Ubuntu configuration on first setup when needed. Startup runs independently after Terraform launches the runner, so it can authenticate and send [agent logs](architecture.md#logs) before the development container is ready.

## Original setup · Docker inside the workspace

Arcane managed Coder and PostgreSQL through Compose. Docker stored separate home and daemon volumes for each outer workspace. Running a Dev Container inside that workspace put its image layers and service data inside the nested daemon's volume.

```mermaid
flowchart TB
  A["Arcane / Compose"] --> C["Coder server"]
  A --> P["Coder database"]
  C -->|Docker socket| W["Outer workspace"]
  subgraph H["Host Docker volumes"]
    V["Home volume"]
    D["Docker data volume"]
  end
  V -->|/home/coder| W
  D -->|/var/lib/docker| W
  W --> N["Nested Docker Engine"]
  N --> X["Dev Container"]
```

## Early proposal · move both volumes to ZFS

This would have moved storage off the root filesystem while keeping the nested daemon. The direct-host template instead runs the agent in the development container, leaving images and build caches with the host daemon.

```mermaid
flowchart TB
  subgraph Z["ZFS / workspace UUID"]
    H["home/"]
    D["docker/"]
  end
  H --> V["Local bind volume"]
  D --> R["Local bind volume"]
  V -->|/home/coder| W["Outer workspace"]
  R -->|/var/lib/docker| W
  W --> N["Nested Docker"]
```

## v6 · one fallback Docker volume

When the operator omitted the storage variable, v6 created a shared Docker volume. Between operations, no persistent container necessarily referenced that volume. Pruning unused named volumes could put the checkout and service files at risk.

```mermaid
flowchart TB
  Q{"Storage root configured?"}
  Q -->|Yes| Z["Dedicated ZFS directory"]
  Q -->|No| V[("coder-workspaces volume")]
  Z --> U["Workspace UUID"]
  V --> U
  U --> S["Checkout"]
  U --> D["Service data"]
  U --> F["State"]
```

## Alternative considered · keep a permanent reference

A read-only mount in the Coder server could keep the shared volume in use while the server container existed. Removing that container could also remove the reference. Starting with v7, new workspaces default to a host directory instead.

```mermaid
flowchart TB
  C["Coder server"] -->|Read-only reference| V[("coder-workspaces")]
  R["Temporary runner"] -->|Read and write| V
  V --> A["Workspace A"]
  V --> B["Workspace B"]
```

Existing workspaces keep their original storage mapping. Upgrading the template does not copy their data.
