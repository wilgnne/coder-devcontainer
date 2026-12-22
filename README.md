<h1 align="center">coder-devcontainer</h1>

<p align="center"><strong>Run a repository’s Dev Container directly on a Coder Docker host.</strong></p>

<p align="center">
  <a href="https://github.com/wilgnne/coder-devcontainer/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/wilgnne/coder-devcontainer?color=2878cf&amp;label=template"></a>
  <a href="https://github.com/wilgnne/coder-devcontainer/actions/workflows/runner.yml"><img alt="Publish runner" src="https://github.com/wilgnne/coder-devcontainer/actions/workflows/runner.yml/badge.svg"></a>
  <a href="https://github.com/wilgnne/coder-devcontainer/pkgs/container/coder-devcontainer-runner"><img alt="GHCR runner for Linux AMD64" src="https://img.shields.io/badge/GHCR-linux%2Famd64-138477"></a>
</p>

<p align="center">
  <a href="docs/pt-BR.md">Português</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/storage.md">Storage</a> ·
  <a href="docs/architecture.md#troubleshooting">Troubleshooting</a>
</p>

![Coder starts a temporary runner on the Docker host. The runner prepares a persistent checkout and starts the Coder agent inside the project's Dev Container.](docs/workspace.svg)

Enter a Git URL and an optional branch or tag to clone a repository. Leave `repository` empty to initialize a local Git repository in `workspaces/<workspace-name>` without a remote. The initial branch defaults to `main` for local projects.

On first setup, if neither `.devcontainer/devcontainer.json` nor `.devcontainer.json` exists, the runner writes a basic Ubuntu Dev Container to `.devcontainer/devcontainer.json` without committing it. Once the agent starts, the runner exits. Your checkout and service data survive workspace restarts.

> [!WARNING]
> Use a dedicated Docker host with trusted users and repositories. Project hooks can control Docker and access other workspace data. Read the [security model](SECURITY.md) before installing.

## Optional Orca workspace

Enable **Orca Web + Codex** when creating a workspace from this revision. The Coder agent starts Orca 1.4.317 in the development container. Open **Parear Orca Desktop** to pair over WSS or **Orca Web** for the browser. See [setup, permissions and sandbox checks](docs/configuration.md#orca-web-and-codex).

## Quick start

### 1. Prepare the host

Use Linux AMD64 with Docker Engine API v1.47 and access to GHCR. The provisioner needs Terraform ≥ 1.5, `sh`, `sed`, `curl` and access to `/var/run/docker.sock`. Both the runner and the Dev Container must reach the Coder access URL.

### 2. Publish the template

For the Coder web UI, download `coder-devcontainer-<version>.zip` from the [release assets](https://github.com/wilgnne/coder-devcontainer/releases/latest) and upload it directly under **Templates → New template**. Avoid GitHub’s automatic **Source code (zip)** archive.

Sign in to the GitHub and Coder CLIs. In an empty directory, download and verify the latest release.

```sh
repo=wilgnne/coder-devcontainer
version=$(gh release view --repo "$repo" --json tagName -q .tagName)
gh release download "$version" --repo "$repo" --pattern "coder-devcontainer-$version.zip*"
sha256sum -c "coder-devcontainer-$version.zip.sha256"
unzip -q "coder-devcontainer-$version.zip" -d template
coder templates push docker-devcontainer-host --directory template
```

Docker pulls the [versioned runner](https://github.com/wilgnne/coder-devcontainer/pkgs/container/coder-devcontainer-runner) on first use. No local build is required. For private repositories, [configure GitHub authentication](docs/configuration.md) before pushing the template.

### 3. Try this repository

The [sample Dev Container](.devcontainer/devcontainer.json) runs as `vscode`. Review the branch before starting it.

```sh
coder create demo -t docker-devcontainer-host \
  --parameter repository=https://github.com/wilgnne/coder-devcontainer.git \
  --parameter branch=main
coder ssh demo -- 'pwd -P && id && git rev-parse --short HEAD'
```

Expect `/workspaces/coder-devcontainer`, the user `vscode` and a short commit ID. Edit a file, stop the workspace and start it again. Your edit should still be there. Later starts reuse the checkout without pulling changes.

## Explore the template

| I want to… | Guide |
| --- | --- |
| Follow the startup sequence from Docker to the agent | [Architecture and lifecycle](docs/architecture.md) |
| Move new workspaces to ZFS or configure Arcane | [Storage and volume mappings](docs/storage.md) |
| Run a database beside my Dev Container | [Compose example](docs/configuration.md#example-with-a-database) |
| Request GPU or KVM access from a project | [Device configuration](docs/configuration.md#gpu-and-kvm) |
| Diagnose a failed build or offline agent | [Log sources and troubleshooting](docs/architecture.md#logs) |
| Understand the move away from Docker-in-Docker | [Design history](docs/design-history.md) |

Tested with Coder 2.40.1 and Dev Containers CLI 0.93.0. The template accepts `.devcontainer/devcontainer.json` or `.devcontainer.json`. The repository and initial branch are fixed at creation.

[Release history](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
