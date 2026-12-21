# Contexto de desenvolvimento

## Arquitetura

O template `coder-devcontainer` inicia o Dev Container diretamente no Docker do host. O runner é temporário. O agente Coder `main` roda no container final. O antigo `Orca-in-Docker` usava um container intermediário e o agente `repo`.

- `main.tf` e `invoke.sh` controlam o ciclo de vida. `runner/` prepara o clone, os volumes e o Dev Container.
- Com `orca=true`, `orca.tf` instala os arquivos de `orca/runtime/` via `orca/start.sh.tftpl`. O Desktop se conecta por WSS, sem SSH. O gateway público usa 6770, o backend interno 6771 e o pareamento privado 6772.
- Consulte [configuração](docs/configuration.md) e [armazenamento](docs/storage.md) para detalhes.
