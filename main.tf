terraform {
  required_version = ">= 1.5"
  required_providers {
    coder = {
      source  = "coder/coder"
      version = "~> 2.20.0"
    }
  }
}

data "coder_workspace" "me" {}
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
  display_name = "Repositório Git (HTTP ou HTTPS)"
  type         = "string"
  mutable      = false
  validation {
    regex = "^https?://[a-zA-Z0-9.-]+(:[0-9]+)?/([a-zA-Z0-9_.-]+/)+[a-zA-Z0-9_][a-zA-Z0-9_.-]*$"
    error = "Informe uma URL Git sem credenciais e sem barra final."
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

locals {
  root = "/tank/docker/coder-workspaces"
  runner = {
    Image = "local/coder-repo-runner:v1"
    Tty   = true
    Env   = ["WORKSPACE_ID=${data.coder_workspace.me.id}"]
    HostConfig = {
      Mounts = [
        { Type = "bind", Source = local.root, Target = local.root },
        { Type = "bind", Source = "/var/run/docker.sock", Target = "/var/run/docker.sock" }
      ]
    }
  }
  start = merge(local.runner, {
    Cmd = ["start"]
    Env = concat(local.runner.Env, [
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
    command     = "sh ./invoke.sh"
    environment = { REQUEST = sensitive(jsonencode(local.start)) }
  }

  provisioner "local-exec" {
    when        = destroy
    command     = "sh ./invoke.sh"
    environment = { REQUEST = self.input }
  }
}
