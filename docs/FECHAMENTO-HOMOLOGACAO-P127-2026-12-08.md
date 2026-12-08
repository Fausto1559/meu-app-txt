# Fechamento da homologação P127 — 08/12/2026

## Escopo e produção
- Branch: `homologacao/relatorio-contratacoes-2026-12-01-p127`
- Deployment Preview: `dpl_EfEHxpUQfcRvL1mw7qhMRP2iurPq`
- Commit de aplicação validado: `f9105cabafc929c9ba189896005c24b5537578b6`
- Alias de webhook: `sandbox-hook.copilotofinanc.app.br`, verificado e ligado à branch P127.
- Produção permanece separada no deployment `dpl_HJLafnE5UrBJQkW1FQz8fYBFfnHK`, branch `main`, commit `700f337e40a9c1f5508ed3e96c7210982a88fc64`.
- Nenhuma promoção para produção, cobrança adicional, alteração de DNS ou alteração de credenciais foi feita nesta etapa.

## Gate de qualidade confirmado
Execução GitHub Actions `48034547091` — concluída com sucesso:
- 30 arquivos de teste aprovados.
- 189 testes aprovados.
- TypeScript typecheck aprovado.
- Verificação de contagem/higiene de funções Vercel aprovada.
- Allowlist de migrações de homologação aprovada.
- Build de produção aprovado.
- Auditoria npm no build Vercel: zero vulnerabilidades reportadas.

## P.E.R. — Ponto de Equilíbrio e Recuperação
O painel P.E.R. foi integrado ao Painel financeiro com os fluxos Monitorar, Recuperar e Agir Agora, identificação de despesas recorrentes para revisão e cálculo de ponto de equilíbrio com parâmetros informados pelo usuário.
- Registros marcados como demonstração são excluídos dos cálculos.
- O sistema não presume custos fixos, margem ou contribuição por venda.
- Despesas recorrentes são alertas para análise, não prova automática de desperdício.
- Os parâmetros de custos fixos e contribuição por venda são armazenados no navegador, sob chave separada por usuário. Eles ainda não sincronizam entre dispositivos; sincronização em nuvem exige decisão e implementação adicional no banco, não executada nesta homologação.

## HIBP / senhas comprometidas
O endpoint de política HIBP permanece em `POST /api/webhooks` para preservar o limite atual de funções serverless e o contrato legado:
- SHA-1 k-anonymity: somente o prefixo de cinco caracteres do hash é enviado à HIBP.
- Timeout de 8 segundos e respostas sem cache.
- Corpo limitado a 4 KiB, inclusive quando o cabeçalho Content-Length não é enviado.
- Limite best-effort de 10 solicitações por IP por minuto na mesma instância.
- Senha fraca: HTTP 400; senha encontrada: HTTP 409; HIBP indisponível: HTTP 503; excesso de chamadas: HTTP 429.
- A senha, o hash completo e o prefixo HIBP não são registrados em logs pela função.

### Limite deliberado da autenticação atual
O aplicativo mantém login Google, magic link com `shouldCreateUser: false` e login por senha para contas já existentes. Não há telas/fluxos do aplicativo para cadastro, recuperação ou alteração de senha.
A consulta HIBP não é executada durante um login por senha existente: login autentica uma senha já cadastrada; HIBP deve ser consultado antes de criar ou substituir uma senha, não em cada autenticação. Não se deve enviar a senha de login do usuário à política HIBP.
A proteção nativa de senhas vazadas do Supabase Auth continua desativada no projeto Free. Uma chamada direta à API pública do Supabase Auth não é universalmente interceptada pelo endpoint do aplicativo. Caso cadastro/alteração de senha sejam reintroduzidos, a integração deve ser ligada antes de `signUp`/`updateUser` e a limitação de chamadas por instância deve ser substituída ou complementada por rate limit distribuído/gerenciado. Esta homologação não afirma que a checagem própria seja uma barreira universal à Auth API.

## Aviso npm/Vercel
A configuração de instalação remove `npm_config_cache_dir` durante o comando de instalação e preserva o cache. O aviso `Unknown env config "cache-dir"` deixou de aparecer no `npm ci` configurado, mas ainda aparece em uma instalação interna posterior executada pela Vercel após o build do projeto. Trata-se de configuração injetada pelo ambiente da plataforma; não foi desativado o cache e o aviso não bloqueia o deployment.

## Banco Supabase
- A migração `20261203213617_add_per_user_api_rate_limit` está aplicada.
- `api_user_rate_limits` tem RLS ativo, privilégios negados a `anon` e `authenticated`, e somente `service_role` recebe acesso à função `consume_user_api_rate_limit(uuid)`. A ausência de políticas RLS é intencional nesse desenho fechado, não uma lacuna permissiva.
- Quatro índices permanecem sem scans desde o reset de estatísticas de 10/11/2026 e ocupam 8 KiB cada. Foram mantidos para evitar remover antecipadamente índices potencialmente úteis; não representam falha de segurança ou de execução.

## Pull request HIBP antigo
O PR #2, baseado diretamente em `main`, foi encerrado sem merge por ter sido superado pela implementação e validação isoladas em P127. Seu conteúdo também propunha reabrir cadastro/recuperação e redirecionar OAuth para um alias antigo, incompatíveis com o fluxo atualmente homologado.

## Estado final
P127 está publicada e passou pelo gate automatizado. Produção permanece intocada. As limitações descritas acima são explícitas e não são declaradas como correções concluídas.
