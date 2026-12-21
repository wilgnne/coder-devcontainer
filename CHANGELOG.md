# Release history

Each numbered iteration has its own annotated Git tag and [downloadable template](https://github.com/wilgnne/coder-devcontainer/releases). The numbers track design iterations. They do not imply semantic versioning.

| Version | Change |
| --- | --- |
| [v12](https://github.com/wilgnne/coder-devcontainer/releases/tag/v12) | Use the Coder workspace name for the Orca server and suggest the same name on the Desktop pairing page. |
| [v11](https://github.com/wilgnne/coder-devcontainer/releases/tag/v11) | Optional Orca Web, native WSS pairing and sandboxed Codex in the development container. |
| [v10](https://github.com/wilgnne/coder-devcontainer/releases/tag/v10) | Publish the Linux AMD64 runner to GHCR and automatically pull it on cache misses. |
| [v9](https://github.com/wilgnne/coder-devcontainer/releases/tag/v9) | Readable names for the runner, single container and Compose replicas. UUIDs remain stable across renames. |
| v8 | Projects choose GPU and KVM access. |
| v7 | Host directory fallback, write checks and the docker-devcontainer-host template name. |
| v6 | Named Docker volume fallback for hosts without ZFS. |
| v5 | Configurable ZFS root pinned to each workspace. Partially reconstructed. |
| v4 | Per-workspace local volumes, Compose mount resolution and a Volumes log source. |
| v3 | Separate Git, Dev Containers and Docker log sources. |
| v2 | Build output streaming and log replay in the agent. |
| v1 | Persistent Git checkout, direct host provisioning and agent startup diagnostics. |

## Provenance

For v1–v4, the Terraform files came from the Coder pilot. Docker images and BuildKit build records supplied the runner scripts and Dockerfiles. Earlier v1 agent changes and the first v4 volume implementation are separate commits. Documentation for these tags was added during recovery.

The original v5 runner survived. The separate pilot for that version was unavailable. The storage integration was reconstructed using the v4 and v6 files, runner defaults and test logs. Treat v5 as a historical reference.

For v6–v9 the local template archives were available. The runtime files were checked against the Coder versions. Documentation was edited to remove a local project reference. Release archives are Git exports, so their checksums differ from local pilot archives.

Terraform validation and syntax checks covered all numbered versions. This does not represent a fresh deployment test of every historical version. The v9 pilot covered single and Compose workspaces, including persistence through a workspace rename.
