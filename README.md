# Coder a partir de um repositório

O formulário pede a URL Git e a branch ou tag inicial opcional. Substitua o endereço de exemplo. Use HTTPS para repositórios externos. O clone fica em <prefixo>/<UUID>/workspaces/<nome>. O workspace reutiliza o clone e preserva edições locais. Atualize o código pelo Git no próprio ambiente.

## Prefixo no Arcane

Se WORKSPACE_STORAGE_ROOT estiver ausente ou vazia, o template cria ou reutiliza o volume local Docker coder-workspaces. O Docker informa o caminho ao auxiliar em cada operação. O clone, o estado e os volumes locais dos serviços ficam em subpastas por UUID. Esse modo usa o armazenamento do Docker e dispensa /tank.

Para usar ZFS, adicione a linha de environment de coder-storage.override.yaml em services.coder no Arcane e defina WORKSPACE_STORAGE_ROOT=/tank/docker/coder-workspaces no .env. Crie o diretório no host antes de iniciar. Recrie o serviço coder ao mudar a variável. Para provisionadores externos configure a variável no provisionador. Um prefixo informado exige uma pasta ZFS existente sob /tank. Erros nessa configuração interrompem a criação, evitando que o workspace apareça vazio em outro disco.

A partir da v5 o estado Terraform fixa o destino por workspace. Ao atualizar da v4 ou anterior, configure primeiro a raiz original no ambiente. Mudar o padrão afeta novos workspaces. A troca da variável não transfere arquivos.

O runner temporário é o consumidor direto do volume coder-workspaces. Como os contêineres finais montam subdiretórios por caminho, o Docker pode listar o volume pai como não utilizado ao terminar o runner. Exclua esse volume de rotinas de limpeza de volumes nomeados e inclua-o nos backups.

## Publicação

Neste host a imagem auxiliar já está construída e o diretório já existe. Para instalar em outro host ou reconstruir após alterar runner/, execute na raiz do pacote:

```sh
docker build -t local/coder-repo-runner:v6 runner
```

O provisionador precisa de sh, sed e curl com acesso ao socket /var/run/docker.sock. O servidor do Coder deve ser alcançável pela URL configurada tanto no auxiliar quanto no contêiner final. Use um Docker com NVIDIA Container Toolkit, GPU NVIDIA e /dev/kvm. Publique pelo CLI autenticado:

```sh
coder templates push coder-repositorio --directory .
```

Para repositórios privados do github.com, configure a integração GitHub no Coder e acrescente ao comando acima a opção --variable github_auth_id=ID_DA_INTEGRACAO. A autenticação destina-se ao clone inicial. As operações Git posteriores dentro do workspace precisam das credenciais do desenvolvedor.

## Funcionamento

Um auxiliar temporário roda a CLI Dev Containers 0.93 no Docker do host, usando a configuração .devcontainer/devcontainer.json ou .devcontainer.json. Aceita JSON com comentários e vírgulas finais. O auxiliar aplica uma configuração adicional para a GPU e o KVM no serviço principal ou no contêiner único. A CLI resolve imagem, Dockerfile, Features, serviços Compose e hooks de criação e inicialização. O agente inicia como remoteUser no diretório remoto do projeto. A sessão do Coder usa /tmp/coder-workspace como link para esse diretório. O evento postAttachCommand do editor fica fora desse fluxo.

O auxiliar é removido após cada operação. Ao parar, o Coder interrompe os contêineres do projeto. Ao iniciar, reutiliza os contêineres existentes quando possível. Para reconstruir após alterar o Dev Container, crie um workspace novo a partir da revisão publicada. Ao excluir, o template remove os contêineres e redes do projeto e conserva o clone e os volumes. Imagens, cache de build e volumes anônimos usam o armazenamento padrão do Docker do host.

## Volumes dos serviços

Antes de iniciar o Dev Container ele resolve o Compose, gera state/volumes.json e prepara pastas em <prefixo>/<UUID>/volumes/<nome>. O driver local do Docker faz o bind automaticamente. Volumes compartilhados entre serviços do mesmo projeto usam a mesma pasta. Cada UUID tem armazenamento próprio.

A regra abrange volumes locais padrão do Compose e montagens nomeadas em mounts do devcontainer.json, em texto ou objeto. Use nomes literais para volumes. Volumes externos, drivers personalizados, driver_opts existentes, binds e tmpfs seguem a configuração do projeto. A fonte Volumes mostra os caminhos e as montagens verificadas.

Para um workspace antigo com dados em um volume local do Docker, faça a migração separadamente antes da troca. Se o nome esperado já estiver vinculado a outro armazenamento, a inicialização falha para evitar troca silenciosa de dados. Um novo UUID recebe novos diretórios. A exclusão do workspace conserva os dados e os volumes.

## Escopo e requisitos do repositório

Restrinja o template a usuários e repositórios confiáveis. A configuração do repositório pode executar comandos no auxiliar com o socket Docker do host. Bind mounts e portas publicadas no Compose usam o host real. Use nomes e portas exclusivos se rodar várias cópias. Para Compose, monte o projeto no workspaceFolder definido no JSON. O diretório pai do clone é exclusivo por workspace, compatível com ../..:/workspaces nos arquivos em .devcontainer.

Arquivos locais ignorados pelo Git, como o .devcontainer/.env, precisam ser fornecidos pelo projeto antes do Compose, por exemplo via initializeCommand usando um gerenciador de segredos. A imagem final precisa de shell, id, ln e /tmp executável. O agente é iniciado com docker exec e depende do ciclo de parada e início pelo Coder para voltar após uma reinicialização externa do contêiner.

Para conferir no terminal do workspace:

```sh
pwd -P
nvidia-smi -L
sh -c 'exec 3<>/dev/kvm'
```

## Logs

O build do Coder acompanha a saída do Git, da CLI Dev Containers e do Docker durante o provisionamento. Se o clone ou a criação falhar antes da conexão do agente, procure o erro no histórico do build. Quando o agente se conecta, a aba Logs recebe o registro dessa inicialização nas fontes Git, Dev Containers, Docker e Volumes. A fonte Inicialização do Dev Container mostra o usuário, a pasta, a GPU e o KVM. Em reinicializações, o Git registra o reaproveitamento do clone.

O registro do agente mantém até 32 kB de Git, 160 kB de Dev Containers, 192 kB de Docker e 32 kB de Volumes, preservando o início e o fim. A coleta inclui o build, o estado dos contêineres e os hooks da CLI. A saída contínua das aplicações fica nos próprios serviços. O filtro mascara tokens conhecidos e padrões comuns de credenciais. Evite imprimir segredos em hooks e Dockerfiles.
