terraform {
  required_version = ">= 1.5"
  required_providers {
    external = {
      source  = "hashicorp/external"
      version = "~> 2.3"
    }
    coder = {
      source  = "coder/coder"
      version = "~> 2.20.0"
    }
  }
}

data "coder_workspace" "me" {}
data "coder_workspace_owner" "me" {}
data "coder_provisioner" "me" {}

variable "github_auth_id" {
  type        = string
  description = "ID da integração GitHub do Coder para clones privados. Vazio usa HTTPS público."
  default     = ""
}

data "coder_external_auth" "github" {
  count = var.github_auth_id == "" ? 0 : 1
  id    = var.github_auth_id
}

data "coder_parameter" "repository" {
  name         = "repository"
  default      = "https://example.org/owner/repo.git"
  display_name = "Repositório Git (HTTPS, HTTP ou SSH)"
  type         = "string"
  mutable      = false
  validation {
    regex = "^((https?://|ssh://([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?)[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?/|[a-zA-Z0-9_][a-zA-Z0-9_.-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*:)([a-zA-Z0-9_.-]+/)+[a-zA-Z0-9_][a-zA-Z0-9_.-]*$"
    error = "Informe uma URL Git HTTP(S) ou SSH sem senha nem barra final."
  }
}

data "coder_parameter" "branch" {
  name         = "branch"
  display_name = "Branch ou tag inicial (opcional)"
  type         = "string"
  default      = ""
  mutable      = false
}

resource "coder_agent" "main" {
  os   = "linux"
  dir  = "/tmp/coder-workspace"
  arch = data.coder_provisioner.me.arch
}

data "external" "storage" {
  program = ["sh", "./storage.sh"]
}

resource "terraform_data" "storage" {
  input = coalesce(data.external.storage.result.root, local.default_root)
  lifecycle {
    ignore_changes = [input]
  }
}

locals {
  container_prefix = lower("coder-${data.coder_workspace_owner.me.name}-${data.coder_workspace.me.name}")
  default_root     = "/var/lib/docker-devcontainer-host/workspaces"
  root             = terraform_data.storage.output
  storage_mount = local.root == "coder-workspaces" ? {
    Type        = "volume"
    Source      = local.root
    Target      = "__CODER_VOLUME_MOUNTPOINT__"
    BindOptions = null
    } : {
    Type        = "bind"
    Source      = local.root
    Target      = local.root
    BindOptions = { CreateMountpoint = local.root == local.default_root }
  }
  runner = {
    Image    = "ghcr.io/wilgnne/coder-devcontainer-runner:v11"
    Hostname = "${local.container_prefix}-runner"
    Tty      = true
    Env = [
      "CONTAINER_PREFIX=${local.container_prefix}",
      "WORKSPACE_ID=${data.coder_workspace.me.id}",
      "WORKSPACE_STORAGE_ROOT=${local.root}"
    ]
    HostConfig = {
      Mounts = [
        local.storage_mount,
        { Type = "bind", Source = "/var/run/docker.sock", Target = "/var/run/docker.sock" }
      ]
    }
  }
  # The server registers agent credentials only after Terraform returns.
  ssh_clone = !startswith(data.coder_parameter.repository.value, "http://") && !startswith(data.coder_parameter.repository.value, "https://")
  start = merge(local.runner, {
    Hostname = local.ssh_clone ? "coder-${data.coder_workspace.me.id}-bootstrap-runner" : local.runner.Hostname
    HostConfig = merge(local.runner.HostConfig, {
      AutoRemove = local.ssh_clone
    })
    Labels = local.ssh_clone ? { "coder.direct.bootstrap" = data.coder_workspace.me.id } : {}
    Cmd    = ["start"]
    Env = concat(local.runner.Env, [
      "CODER_ENABLE_ORCA=${local.orca_enabled}",
      "REPOSITORY=${data.coder_parameter.repository.value}",
      "BRANCH=${data.coder_parameter.branch.value}",
      "GIT_TOKEN=${try(data.coder_external_auth.github[0].access_token, "")}",
      "AGENT_TOKEN=${coder_agent.main.token}",
      "CODER_AGENT_URL=${data.coder_workspace.me.access_url}",
      "ARCH=${data.coder_provisioner.me.arch}"
    ])
  })
}

resource "terraform_data" "lifetime" {
  input = jsonencode(merge(local.runner, { Cmd = ["delete"] }))
  provisioner "local-exec" {
    when        = destroy
    command     = "sh ./invoke.sh"
    environment = { REQUEST = self.input }
  }
}

resource "terraform_data" "runtime" {
  count            = data.coder_workspace.me.start_count
  depends_on       = [terraform_data.lifetime]
  input            = jsonencode(merge(local.runner, { Cmd = ["stop"] }))
  triggers_replace = [sha256(coder_agent.main.token)]

  provisioner "local-exec" {
    command     = "sh ./invoke.sh create"
    environment = { REQUEST = sensitive(jsonencode(local.start)) }
  }

  provisioner "local-exec" {
    command = local.ssh_clone ? "sh ./invoke.sh detach" : "sh ./invoke.sh follow"
  }

  provisioner "local-exec" {
    when        = destroy
    command     = "sh ./invoke.sh"
    environment = { REQUEST = self.input }
  }
}

resource "coder_script" "startup" {
  agent_id     = coder_agent.main.id
  display_name = "Inicialização do Dev Container"
  icon         = "/icon/terminal.svg"
  run_on_start = true
  timeout      = 30
  script       = <<-SCRIPT
    #!/bin/sh
    set -eu
    cd /tmp/coder-workspace
    printf 'Diretório do projeto: %s\n' "$(pwd -P)"
    printf 'Usuário do agente: %s (UID %s)\n' "$(id -un)" "$(id -u)"
    if [ -c /dev/kvm ]; then
      if (exec 3<>/dev/kvm); then
        echo 'KVM: /dev/kvm aberto para leitura e escrita'
      else
        echo 'KVM: falha ao abrir /dev/kvm' >&2
      fi
    fi
    if [ -c /dev/nvidiactl ] && command -v nvidia-smi >/dev/null 2>&1; then
      nvidia-smi --query-gpu=name,driver_version --format=csv,noheader || echo 'Falha no diagnóstico NVIDIA' >&2
    fi
  SCRIPT
}

resource "coder_script" "provision" {
  agent_id = coder_agent.main.id
  for_each = {
    git = {
      display_name = "Git"
      icon         = "/icon/git.svg"
    }
    devcontainer = {
      display_name = "Dev Containers"
      icon         = "/icon/devcontainers.svg"
    }
    docker = {
      display_name = "Docker"
      icon         = "/icon/docker.png"
    }
    volumes = {
      display_name = "Volumes"
      icon         = "/icon/database.svg"
    }
  }
  display_name = each.value.display_name
  icon         = each.value.icon
  run_on_start = true
  timeout      = 60
  script       = "cat /tmp/coder-${each.key}.log"
}
