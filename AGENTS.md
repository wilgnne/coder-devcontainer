# Instruções para agentes

Este repositório é um template Terraform do Coder. O workspace de desenvolvimento pode estar rodando o próprio template.

- Antes de editar, confira `git status -sb` e o diff dos arquivos envolvidos. Para retomar trabalho em andamento, leia [CONTEXT.md](CONTEXT.md) e confirme o estado no Git.
- Teste mudanças de provisionamento em um workspace descartável. Não pare, recrie nem atualize o ambiente onde está trabalhando para testar o próprio código. Editar o checkout não atualiza o template publicado, a imagem do runner ou os scripts já instalados.
- Preserve o clone e os dados persistentes nos ciclos de parada, atualização e exclusão. Use o UUID do workspace como identidade estável.
- Mantenha o pareamento do Orca restrito ao proprietário. Não exponha links de pareamento, tokens, perfis ou `server.log`. Não desative o sandbox para contornar falhas.

## Validação

Execute os testes pertinentes de [CONTRIBUTING.md](CONTRIBUTING.md). Para mudanças no Orca, rode também:

```bash
node --test orca/runtime/*.test.mjs
for f in orca/runtime/*.sh; do bash -n "$f" || exit 1; done
```

Se adicionar arquivos necessários ao template, confira se `scripts/package.sh` os inclui. Mudanças em `runner/` exigem testar uma imagem construída com a revisão alterada. Informe quais testes não conseguiu executar.

## Publicação

- Leia [CONTRIBUTING.md](CONTRIBUTING.md#releases). Use clone completo, rode `scripts/check.sh` e abra PR para a main. Não crie tags nem altere versões manualmente.
- Cada merge publica automaticamente. Faça merge apenas com autorização e CI verde. Acompanhe o workflow Template até o fim e informe tag, URL, SHA-256 do ZIP e digest da imagem. Em falhas, siga a recuperação documentada.
