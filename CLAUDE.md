# Instruções do projeto (Pousada Delplata)

## Pendências (lembrete obrigatório)
A cada pedido de atualização, correção ou nova funcionalidade, leia `PENDENCIAS.md` antes de começar e lembre o usuário, em poucas linhas no início da resposta, das pendências abertas (principalmente as que vencem ou bloqueiam algo). Se o trabalho resolver ou criar uma pendência, atualize o arquivo no mesmo commit. Não marque nada como concluído sem evidência.

## Branch por conversa
Cada conversa trabalha na própria branch, criada a partir da `main`. Nunca comece a editar na branch de outro assunto só porque ela é a do checkout: confira com `git rev-parse --abbrev-ref HEAD` antes da primeira edição. Se o checkout principal tiver alterações não commitadas de outro assunto, use um worktree para a branch nova em vez de trocar a branch do checkout.

## Testes: rode só o que a mudança afeta
Durante o trabalho use `npm run test:rapido` (`vitest run --changed`, só os testes que importam os arquivos alterados) ou passe os caminhos direto. A suíte completa (`npm test`) leva minutos e já roda no build da Vercel em todo PR — rode inteira só quando a mudança for em configuração, no setup de teste ou em algo que atravesse o projeto.
