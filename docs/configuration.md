[← README](../README.md) · [Architecture](architecture.md) · [Storage](storage.md) · [Configuration](configuration.md) · [Design history](design-history.md)

# Configuration

For private GitHub repositories, configure GitHub external authentication in Coder and append `--variable github_auth_id=YOUR_INTEGRATION_ID` to the push command. The token is used for the initial HTTPS clone from github.com. Configure developer credentials separately for later Git operations.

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
