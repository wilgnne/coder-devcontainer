data "coder_parameter" "orca" {
  name         = "orca"
  display_name = "Orca Web + Codex"
  description  = "Instala Orca e Codex em Debian/Ubuntu com sudo. Publica o gateway com autenticação do Orca e ajusta seccomp para o sandbox."
  type         = "bool"
  default      = "false"
  mutable      = false
}

locals {
  orca_icon    = "https://raw.githubusercontent.com/stablyai/orca/v1.4.317/resources/icon.png"
  orca_enabled = tobool(data.coder_parameter.orca.value)
  orca_count   = local.orca_enabled ? data.coder_workspace.me.start_count : 0
  orca_runtime_files = {
    for name in fileset("${path.module}/orca/runtime", "**") :
    name => filebase64("${path.module}/orca/runtime/${name}")
    if !endswith(name, ".test.mjs")
  }
}

resource "coder_script" "orca_web" {
  count              = local.orca_count
  agent_id           = coder_agent.main.id
  display_name       = "Install and start Orca Web"
  icon               = "/icon/openai-codex.svg"
  run_on_start       = true
  start_blocks_login = true
  timeout            = 1200
  script = templatefile("${path.module}/orca/start.sh.tftpl", {
    runtime_files = local.orca_runtime_files
    orca_version  = "v1.4.317"
  })
}

resource "coder_app" "orca" {
  count        = local.orca_count
  agent_id     = coder_agent.main.id
  slug         = "orca"
  display_name = "Orca Web"
  url          = "http://localhost:6770"
  icon         = local.orca_icon
  subdomain    = true
  share        = "public"
  open_in      = "tab"
  healthcheck {
    url       = "http://localhost:6770/"
    interval  = 10
    threshold = 6
  }
}

resource "coder_app" "orca_pair" {
  count        = local.orca_count
  agent_id     = coder_agent.main.id
  slug         = "orca-pair"
  display_name = "Parear Orca Desktop"
  url          = "http://localhost:6772"
  icon         = local.orca_icon
  subdomain    = true
  share        = "owner"
  open_in      = "tab"
  healthcheck {
    url       = "http://localhost:6772/"
    interval  = 10
    threshold = 6
  }
}

resource "coder_app" "orca_open" {
  count        = local.orca_count
  agent_id     = coder_agent.main.id
  slug         = "orca-open"
  display_name = "Abrir Orca"
  url          = "http://localhost:6772"
  icon         = local.orca_icon
  subdomain    = true
  share        = "owner"
  open_in      = "tab"
  healthcheck {
    url       = "http://localhost:6772/"
    interval  = 10
    threshold = 6
  }
}
