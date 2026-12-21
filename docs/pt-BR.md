# docker-devcontainer-host · Coder a partir de um repositório

[Início](../README.md) · [Arquitetura](architecture.md) · [Armazenamento](storage.md) · [Evolução do projeto](design-history.md)

![O Coder inicia um auxiliar temporário que prepara o repositório e inicia o agente no Dev Container.](workspace.svg)

O formulário pede a URL Git e a branch ou tag inicial opcional. Substitua o endereço de exemplo. Use HTTPS ou SSH para repositórios externos. O clone fica em `<prefixo>/<UUID>/workspaces/<nome>`. O workspace reutiliza o clone e preserva edições locais. Atualize o código pelo Git no próprio ambiente.

## Prefixo no Arcane

Com WORKSPACE_STORAGE_ROOT ausente ou vazia, o Docker cria /var/lib/docker-devcontainer-host/workspaces no host na primeira inicialização. O auxiliar confirma a montagem e testa a escrita. O código e os dados ficam em subdiretórios por UUID. A limpeza de volumes do Docker preserva os diretórios do host. Se os registros dos volumes de serviço forem removidos, o próximo provisionamento pode recriá-los apontando para as mesmas pastas.

Para configurar outro destino, acrescente a linha de environment de coder-storage.override.yaml ao serviço coder no Arcane e defina WORKSPACE_STORAGE_ROOT no .env. Use uma pasta dedicada existente como /srv/workspaces ou /tank/docker/coder-workspaces. Caminhos sob /tank exigem ZFS montado. Recrie o serviço coder após a alteração. Para provisionadores externos, configure a variável no provisionador.

O estado do Terraform fixa o destino na criação. Workspaces da v5 e v6 mantêm o caminho registrado durante a atualização no mesmo template. Os que utilizam o volume legado coder-workspaces continuam dependendo dele, inclusive durante a limpeza de volumes. A atualização não migra arquivos. Publicar com outro nome cria um template separado.

## Publicação

O checkout de desenvolvimento usa a imagem pública `ghcr.io/wilgnne/coder-devcontainer-runner:v11` para Linux AMD64. O template consulta o Docker do host e baixa o auxiliar quando necessário. Mantenha as imagens locais de versões anteriores enquanto houver workspaces que dependam delas.

Pela interface do Coder, baixe `coder-devcontainer-<versão>.zip` nos [arquivos da release](https://github.com/wilgnne/coder-devcontainer/releases/latest) e envie o ZIP sem extrair em **Templates → New template**. Evite o arquivo automático **Source code (zip)** do GitHub.

Em uma pasta vazia, baixe e confira o pacote com a CLI do GitHub.

```sh
repo=wilgnne/coder-devcontainer
version=$(gh release view --repo "$repo" --json tagName -q .tagName)
gh release download "$version" --repo "$repo" --pattern "coder-devcontainer-$version.zip*"
sha256sum -c "coder-devcontainer-$version.zip.sha256"
unzip -q "coder-devcontainer-$version.zip" -d template
```

O provisionador precisa de sh, sed e curl com acesso ao socket /var/run/docker.sock. O servidor do Coder deve ser alcançável pela URL configurada tanto no auxiliar quanto no contêiner final. Publique pelo CLI autenticado:

```sh
coder templates push docker-devcontainer-host --directory template
```

Para SSH, cadastre a chave pública do proprietário em **Coder → Settings → SSH Keys** no provedor Git. Use `git@github.com:org/repo.git` ou `ssh://git@servidor:2222/org/repo.git`. O runner usa `coder gitssh` no clone inicial. Execute apenas projetos confiáveis, pois o agente tem acesso à chave do usuário.

Em workspaces SSH, o Terraform termina antes do clone para que o Coder registre o agente. Aguarde a conexão do agente para confirmar que o ambiente está pronto. O runner espera até dois minutos pela autorização e envia o progresso aos logs do agente. Durante a inicialização, o administrador pode consultar `docker logs coder-<UUID>-bootstrap-runner`. Em caso de falha no clone ou na preparação do Dev Container, o diagnóstico filtrado fica em `<prefixo>/<UUID>/state/bootstrap.log`. Mantenha esse arquivo privado. Parar ou excluir o workspace cancela o runner pendente.

O runner usa `StrictHostKeyChecking=accept-new`. A primeira conexão confia na chave apresentada pelo servidor e pode sofrer interceptação. Cada workspace registra as chaves por servidor e porta em `<prefixo>/<UUID>/state/known_hosts`. Se a chave mudar, o SSH bloqueará a conexão. Confirme a nova impressão digital por um canal independente antes de remover a entrada antiga. A cada início via SSH, inclusive ao reutilizar o clone, o runner adiciona as chaves públicas de servidores ausentes ao `~/.ssh/known_hosts` do usuário remoto após os comandos de ciclo de vida. As entradas existentes têm prioridade. Em caso de rotação, confira os dois arquivos. Para `git pull` e `git push` pelo agente Coder, o container precisa de OpenSSH com `ssh-keygen` e permissão para gravar em `~/.ssh`. Outros servidores seguem a política SSH do container. Ao atualizar, remova a variável antiga `ssh_known_hosts` se estiver configurada.

Para repositórios privados do github.com via HTTPS, configure a integração GitHub no Coder e acrescente ao comando acima a opção --variable github_auth_id=ID_DA_INTEGRACAO. A autenticação destina-se ao clone inicial. As operações Git posteriores dentro do workspace precisam das credenciais do desenvolvedor.

## Funcionamento

Um auxiliar temporário roda a CLI Dev Containers 0.93 no Docker do host, usando a configuração .devcontainer/devcontainer.json ou .devcontainer.json. Aceita JSON com comentários e vírgulas finais. A CLI resolve imagem, Dockerfile, Features, serviços Compose e hooks de criação e inicialização. O agente inicia como remoteUser no diretório remoto do projeto. A sessão do Coder usa /tmp/coder-workspace como link para esse diretório. O evento postAttachCommand do editor fica fora desse fluxo.

O auxiliar é removido após cada operação. Ao parar, o Coder interrompe os contêineres do projeto. Ao iniciar, reutiliza os contêineres existentes quando possível. Para reconstruir após alterar o Dev Container, crie um workspace novo a partir da revisão publicada. Ao excluir, o template remove os contêineres e redes do projeto e conserva o clone e os volumes. Imagens, cache de build e volumes anônimos usam o armazenamento padrão do Docker do host.

## Nomes dos contêineres

A v9 usa o prefixo `coder-<usuário>-<workspace>` em minúsculas. O contêiner único recebe esse nome. No Compose, o auxiliar acrescenta o nome do serviço e o número da réplica, por exemplo `coder-pilot-projeto-db-1`. O auxiliar temporário usa o sufixo -runner.

Os nomes dos serviços são aplicados após devcontainer up, inclusive aos contêineres reutilizados. Ao renomear um workspace no Coder, pare e inicie para atualizar os nomes no Docker. O projeto Compose, as labels de identificação, os volumes e os diretórios continuam vinculados ao UUID. Se um nome já estiver ocupado, o Docker rejeita a operação e o build registra o conflito.

## Volumes dos serviços

Antes de iniciar o Dev Container ele resolve o Compose, gera `state/volumes.json` e prepara pastas em `<prefixo>/<UUID>/volumes/<nome>`. O driver local do Docker faz o bind automaticamente. Volumes compartilhados entre serviços do mesmo projeto usam a mesma pasta. Cada UUID tem armazenamento próprio.

A regra abrange volumes locais padrão do Compose e montagens nomeadas em mounts do devcontainer.json, em texto ou objeto. Use nomes literais para volumes. Volumes externos, drivers personalizados, driver_opts existentes, binds e tmpfs seguem a configuração do projeto. A fonte Volumes mostra os caminhos e as montagens verificadas.

Para um workspace antigo com dados em um volume local do Docker, faça a migração separadamente antes da troca. Se o nome esperado já estiver vinculado a outro armazenamento, a inicialização falha para evitar troca silenciosa de dados. Um novo UUID recebe novos diretórios. A exclusão do workspace conserva os dados e os volumes.

## Escopo e requisitos do repositório

Restrinja o template a usuários e repositórios confiáveis. A configuração do repositório pode executar comandos no auxiliar com o socket Docker do host. Bind mounts e portas publicadas no Compose usam o host real. Use nomes e portas exclusivos se rodar várias cópias. Para Compose, monte o projeto no workspaceFolder definido no JSON. O diretório pai do clone é exclusivo por workspace, compatível com ../..:/workspaces nos arquivos em .devcontainer.

Arquivos locais ignorados pelo Git, como o .devcontainer/.env, precisam ser fornecidos pelo projeto antes do Compose, por exemplo via initializeCommand usando um gerenciador de segredos. A imagem final precisa de shell, id, ln e /tmp executável. O agente é iniciado com docker exec e depende do ciclo de parada e início pelo Coder para voltar após uma reinicialização externa do contêiner.

## GPU e KVM opcionais

Cada projeto escolhe os dispositivos necessários. Para um Dev Container de imagem ou Dockerfile, inclua os argumentos desejados em devcontainer.json:

```json
{
  "runArgs": ["--gpus=all", "--device=/dev/kvm:/dev/kvm:rw"]
}
```

Para Compose, configure o serviço que usará os dispositivos:

```yaml
services:
  app:
    gpus: all
    devices:
      - /dev/kvm:/dev/kvm:rw
```

A GPU NVIDIA exige suporte no Docker do host. Para KVM, o usuário precisa de permissão no dispositivo. Aplique alterações de dispositivos ao criar ou recriar o contêiner. A CLI pode reutilizar contêineres antigos ao reiniciar.

Para conferir os dispositivos declarados no terminal do workspace:

```sh
pwd -P
nvidia-smi -L
sh -c 'exec 3<>/dev/kvm'
```

## Logs

O build do Coder acompanha a saída do Git, da CLI Dev Containers e do Docker durante o provisionamento. Se o clone ou a criação falhar antes da conexão do agente, procure o erro no histórico do build. Quando o agente se conecta, a aba Logs recebe o registro dessa inicialização nas fontes Git, Dev Containers, Docker e Volumes. A fonte Inicialização do Dev Container mostra o usuário, a pasta e os diagnósticos dos dispositivos disponíveis. Em reinicializações, o Git registra o reaproveitamento do clone.

O registro do agente mantém até 32 kB de Git, 160 kB de Dev Containers, 192 kB de Docker e 32 kB de Volumes, preservando o início e o fim. A coleta inclui o build, o estado dos contêineres e os hooks da CLI. A saída contínua das aplicações fica nos próprios serviços. O filtro mascara tokens conhecidos e padrões comuns de credenciais. Evite imprimir segredos em hooks e Dockerfiles.

## Orca Web e Codex

Ao criar um workspace, habilite **Orca Web + Codex** para instalar o runtime no Dev Container. O agente é `main`. No celular, use **Abrir Orca** para confirmar o pareamento no aplicativo. Use o botão privado **Parear Orca Desktop** para obter o link WSS. O gateway Web é público e usa autenticação do Orca. Faça o login da conta no próprio ambiente remoto. Consulte os [requisitos e ajustes de segurança](configuration.md#orca-web-and-codex).
