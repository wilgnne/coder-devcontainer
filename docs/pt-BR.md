[README](../README.md) · [Arquitetura](architecture.md) · [Armazenamento](storage.md) · [Configuração](configuration.md)

# Dev Containers no Coder

O template cria um Dev Container diretamente no Docker do host. O runner temporário prepara o projeto, executa os comandos de inicialização e inicia o agente `main` com o usuário do Dev Container.

![Fluxo entre o Coder, o runner e o Dev Container](workspace.svg)

## Criar um workspace

| Objetivo | Repositório Git | Branch ou tag inicial |
| --- | --- | --- |
| Começar um projeto local | Deixe vazio | Deixe vazio para usar `main` ou indique uma branch |
| Clonar um projeto | Informe a URL HTTP(S) ou SSH | Deixe vazio para usar a branch padrão ou indique uma branch ou tag |

O projeto local começa em `workspaces/<nome-do-workspace>`, sem remoto e sem commits. A pasta do clone usa o nome do repositório sem o sufixo `.git`. O repositório, a branch inicial e a opção **Orca Web + Codex** ficam definidos na criação.

O runner procura primeiro `.devcontainer/devcontainer.json` e depois `.devcontainer.json`. Se ambos estiverem ausentes na criação do projeto, ele grava `.devcontainer/devcontainer.json` com a imagem `mcr.microsoft.com/devcontainers/base:ubuntu26.04` e o usuário `vscode`. Revise o arquivo antes de incluí-lo em um commit. Uma configuração existente inválida interrompe a inicialização.

Nas próximas inicializações, o runner preserva a árvore de trabalho, inclusive alterações sem commit. Atualize o clone com Git quando necessário. Se remover a configuração, restaure um dos arquivos aceitos antes de reiniciar.

## Instalação

Use um host Linux AMD64 dedicado, com Docker Engine API v1.47 e acesso ao GHCR. O provisionador precisa de Terraform 1.5 ou posterior, `sh`, `sed`, `curl` e acesso a `/var/run/docker.sock`. O runner e o Dev Container precisam alcançar a URL do Coder. Leia o [modelo de segurança](../SECURITY.md).

Na interface do Coder, envie o ZIP `coder-devcontainer-<versão>.zip` dos [arquivos da release](https://github.com/wilgnne/coder-devcontainer/releases/latest). Para instalar pela linha de comando, autentique as CLIs do GitHub e do Coder e execute em um diretório vazio.

```sh
repo=wilgnne/coder-devcontainer
version=$(gh release view --repo "$repo" --json tagName -q .tagName)
gh release download "$version" --repo "$repo" --pattern "coder-devcontainer-$version.zip*"
sha256sum -c "coder-devcontainer-$version.zip.sha256"
unzip -q "coder-devcontainer-$version.zip" -d template
coder templates push docker-devcontainer-host --directory template
```

Cada release associa o template à imagem do runner daquela revisão. O checkout de desenvolvimento mantém uma referência própria em `main.tf`. Para testar alterações locais no runner, construa uma imagem da mesma revisão e use uma cópia do template em um [ambiente descartável](../CONTRIBUTING.md). Editar o checkout ou gerar o ZIP por si só não atualiza a imagem instalada.

## Prefixo no Arcane

O caminho padrão é `/var/lib/docker-devcontainer-host/workspaces`. Para usar outro diretório, configure `WORKSPACE_STORAGE_ROOT` no provisionador antes da criação. O diretório personalizado deve existir no host. Caminhos sob `/tank/` exigem ZFS. Consulte o [exemplo de Compose](../coder-storage.override.yaml) e o [guia de armazenamento](storage.md).

O Terraform mantém o caminho registrado para cada UUID. Alterar o prefixo só afeta workspaces novos. Proteja o volume legado `coder-workspaces` se ainda houver workspaces que dependam dele.

## Repositórios privados

Para SSH, cadastre a chave pública do proprietário em **Coder → Settings → SSH Keys** no provedor Git. Use `git@github.com:org/repo.git` ou `ssh://git@servidor:2222/org/repo.git`. O runner usa `coder gitssh` no clone inicial. Execute apenas projetos confiáveis, pois o agente tem acesso à chave do usuário.

O runner usa `StrictHostKeyChecking=accept-new`. A primeira conexão confia na chave apresentada pelo servidor e pode sofrer interceptação. Cada workspace registra as chaves por servidor e porta em `<prefixo>/<UUID>/state/known_hosts`. Se a chave mudar, o SSH bloqueará a conexão. Confirme a nova impressão digital por um canal independente antes de remover a entrada antiga. A cada início via SSH, inclusive ao reutilizar o clone, o runner adiciona as chaves públicas de servidores ausentes ao `~/.ssh/known_hosts` do usuário remoto após os comandos de ciclo de vida. As entradas existentes têm prioridade. Em caso de rotação, confira os dois arquivos. Para `git pull` e `git push` pelo agente Coder, o container precisa de OpenSSH com `ssh-keygen` e permissão para gravar em `~/.ssh`. Outros servidores seguem a política SSH do container. Ao atualizar, remova a variável antiga `ssh_known_hosts` se estiver configurada.

Para repositórios privados do github.com via HTTPS, configure a integração GitHub no Coder e acrescente ao comando `coder templates push` a opção `--variable github_auth_id=ID_DA_INTEGRACAO`. A autenticação destina-se ao clone inicial. As operações Git posteriores dentro do workspace precisam das credenciais do desenvolvedor.

## Funcionamento

O Terraform termina assim que inicia o runner. Aguarde a conexão do agente `main` e confira os [logs](#logs). Parar ou excluir o workspace cancela uma inicialização pendente. A parada preserva os contêineres do projeto. A exclusão remove esses contêineres e as redes do projeto Compose, mantendo os arquivos e volumes. Um workspace criado com o mesmo nome recebe outro UUID. Faça backup dos dados locais antes de migrar.

## Nomes dos contêineres

O template usa o prefixo `coder-<usuário>-<workspace>` em minúsculas. O contêiner único recebe esse nome. No Compose, o auxiliar acrescenta o nome do serviço e o número da réplica, por exemplo `coder-pilot-projeto-db-1`. O runner de inicialização usa `coder-<UUID>-bootstrap-runner`. O auxiliar de parada e exclusão usa o sufixo `-runner`.

Os nomes dos serviços são aplicados após devcontainer up, inclusive aos contêineres reutilizados. Ao renomear um workspace no Coder, pare e inicie para atualizar os nomes no Docker. O projeto Compose, as labels de identificação, os volumes e os diretórios continuam vinculados ao UUID. Se um nome já estiver ocupado, o Docker rejeita a operação e o log do agente registra o conflito.

## Volumes dos serviços

Para projetos Compose, o runner resolve os serviços, gera `state/volumes.json` e prepara pastas em `<prefixo>/<UUID>/volumes/<nome>`. O driver local do Docker faz o bind automaticamente. Volumes compartilhados entre serviços do mesmo projeto usam a mesma pasta. Cada UUID tem armazenamento próprio.

A regra abrange volumes locais padrão do Compose e montagens nomeadas em mounts do devcontainer.json, em texto ou objeto. Use nomes literais para volumes. Volumes externos, drivers personalizados, driver_opts existentes, binds e tmpfs seguem a configuração do projeto. A fonte Volumes mostra os caminhos e as montagens verificadas.

Para um workspace antigo com dados em um volume local do Docker, faça a migração separadamente antes da troca. Se o nome esperado já estiver vinculado a outro armazenamento, a inicialização falha para evitar troca silenciosa de dados. Um novo UUID recebe novos diretórios. A exclusão do workspace conserva os dados e os volumes.

## Escopo e requisitos do repositório

Restrinja o template a usuários e repositórios confiáveis. A configuração do repositório pode executar comandos no auxiliar com o socket Docker do host. Bind mounts e portas publicadas no Compose usam o host real. Use nomes e portas exclusivos se rodar várias cópias. Para Compose, monte o projeto no workspaceFolder definido no JSON. O diretório pai do clone é exclusivo por workspace, compatível com ../..:/workspaces nos arquivos em .devcontainer.

Arquivos locais ignorados pelo Git, como o .devcontainer/.env, precisam ser fornecidos pelo projeto antes que o runner resolva a configuração do Compose. A imagem final precisa de shell, id, ln e /tmp executável. O agente é iniciado com docker exec e depende do ciclo de parada e início pelo Coder para voltar após uma reinicialização externa do contêiner.

## GPU e KVM opcionais

Cada projeto escolhe os dispositivos necessários. Para um Dev Container de imagem ou Dockerfile, inclua os argumentos desejados em `devcontainer.json`.

```json
{
  "runArgs": ["--gpus=all", "--device=/dev/kvm:/dev/kvm:rw"]
}
```

Para Compose, configure o serviço que usará os dispositivos.

```yaml
services:
  app:
    gpus: all
    devices:
      - /dev/kvm:/dev/kvm:rw
```

A GPU NVIDIA exige suporte no Docker do host. Para KVM, o usuário precisa de permissão no dispositivo. Aplique alterações de dispositivos ao criar ou recriar o contêiner. A CLI pode reutilizar contêineres antigos ao reiniciar.

Confira os dispositivos declarados no terminal do workspace.

```sh
pwd -P
nvidia-smi -L
sh -c 'exec 3<>/dev/kvm'
```

## Logs

Consulte o log do build para erros do Terraform ou da criação do runner. Depois, acompanhe **Git**, **Docker**, **Dev Containers** e **Volumes** nos logs do agente. O runner aguarda até dois minutos pela autorização do Coder e verifica a fila de envio a cada 400 ms. A conexão do agente ao final confirma que o Dev Container iniciou.

A transmissão tem limites por categoria. Falhas de rede podem causar lacunas ou duplicações. Consulte os [limites e arquivos locais](architecture.md#logs) em `/tmp/coder-*.log` no Dev Container. Em caso de falha após a preparação do armazenamento, confira a data de `<prefixo>/<UUID>/state/bootstrap.log` no host. Trate os diagnósticos como dados privados.

## Orca Web e Codex

Ao criar um workspace, habilite **Orca Web + Codex** para instalar o runtime no Dev Container. O agente é `main`. No celular, use **Abrir Orca** para confirmar o pareamento no aplicativo. Somente o proprietário pode usar os dois botões de pareamento, **Abrir Orca** e **Parear Orca Desktop**. Mantenha os links e o perfil em sigilo. O gateway Web é público e usa autenticação do Orca. Faça o login da conta no próprio ambiente remoto. Consulte os [requisitos e ajustes de segurança](configuration.md#orca-web-and-codex).
