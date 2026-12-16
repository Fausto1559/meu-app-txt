# P127 — Entrada oficial da homologação e integrações

**Última consolidação:** 16/12/2026  
**Ambiente:** HOMOLOGAÇÃO — nunca usar estes dados para alterar produção.

## 1. Endereço oficial e fluxo de acesso

**URL oficial de entrada (Landing Page):**

https://sandbox-hook.copilotofinanc.app.br/

Esta é a URL que deve ser compartilhada e mantida como entrada principal da homologação. Não acrescentar `?app=1`, `?login=1` nem parâmetros de teste ao link oficial.

**Fluxo validado pelo usuário em 16/12/2026 — etapas 1 a 4:**

1. Landing Page com apresentação do Copiloto Financeiro.
2. Botão de acesso na Landing Page.
3. Tela de autenticação: Google ou link seguro por e-mail.
4. Após autenticação, entrada no aplicativo.

O painel não deve substituir a Landing Page como porta de entrada pública. A autenticação não deve ser removida nem contornada. Uma sessão válida pode ser reaproveitada pelo navegador, mas o fluxo de entrada continua sendo LP → login → app.

## 2. GitHub — código-fonte da homologação

- Repositório: [Fausto1559/meu-app-txt](https://github.com/Fausto1559/meu-app-txt)
- Branch de homologação: `homologacao/p127-per-experiencia-2026-12-15`
- Commit de referência implantado em 16/12/2026: `5c46c7bc68bfed340d6be5752bb8774596719b60`
- Mensagem: `chore(homologation): register ledger security migration`
- [Abrir commit de referência](https://github.com/Fausto1559/meu-app-txt/commit/5c46c7bc68bfed340d6be5752bb8774596719b60)

Este registro documental é acrescentado à branch de homologação. O commit que contém este arquivo será informado no histórico do GitHub após a gravação.

## 3. Vercel — projeto e implantação

- Projeto: `meu-app-txt`
- Project ID: `prj_QQCWl5XprCHmyItlL8fSTFSluMN6`
- Team ID: `team_5FZkeJ3d6Cy1YhcBrovfghNo`
- Alias oficial associado: `sandbox-hook.copilotofinanc.app.br`
- Deploy de referência: `dpl_GVGGQYP3wJjWVix5E2LEsDPjCQ1V`
- Estado verificado: `READY`
- Commit/ref do deploy: branch `homologacao/p127-per-experiencia-2026-12-15`, commit `5c46c7bc68bfed340d6be5752bb8774596719b60`
- [Abrir implantação na Vercel](https://vercel.com/app-copiloto-financeiro/meu-app-txt/GVGGQYP3wJjWVix5E2LEsDPjCQ1V)

Workflow GitHub Actions associado à consolidação:
- Execução #1009 — `Homologation audit and build`
- Resultado verificado: `completed / success`
- [Abrir execução #1009](https://github.com/Fausto1559/meu-app-txt/actions/runs/49874680496)

**Regra de segurança operacional:** a homologação utiliza Preview. Não promover este registro nem os seus deploys para Production. O domínio de produção `copilotofinanc.app.br` permanece fora deste procedimento.

## 4. Supabase — banco da homologação

- Project ref: `eerqeimqzkgdpvutjfhm`
- Ambiente: homologação P127.
- Projeto de produção (apenas para evitar confusão; não utilizar): `genbxhvhmrgyflptnrpi`.

Migrações de ledger/auditoria aplicadas no banco de homologação:
- `20261216181449` — unificação do snapshot financeiro com ledger normalizado.
- `20261216181828` — correção de RLS do histórico e tratamento de `isDemo` nulo.
- `20261216184050` — reforço do limite de segurança da sincronização financeira.

Verificação registrada após o reforço:
- RPC exposta em `public` é SECURITY INVOKER.
- Implementação privilegiada fica no esquema `private`.
- Execução anônima da RPC pública negada; execução autenticada permitida.
- Histórico de auditoria com RLS e política explícita de negação de acesso direto a clientes.
- Índice de `user_id` do histórico presente.

O ciclo de criação e exclusão de um lançamento de teste de R$ 1,00 foi confirmado anteriormente pelo banco com eventos `insert` e `deactivate`. A confirmação desse ciclo ocorreu antes da última migração de segurança; o reteste autenticado após essa migração deve ser tratado como validação pós-deploy separada.

## 5. Asaas — referência de integração

**Ambiente a usar na homologação: ASAAS SANDBOX.** Não misturar credenciais, clientes, cobranças ou webhooks de Sandbox com produção.

Último estado de Sandbox registrado em 15/12/2026 (histórico de validação; não é uma nova consulta à conta nesta gravação):
- Autenticação da API do Sandbox: HTTP 200.
- Assinatura de referência: plano Essencial Básico, R$ 19,90/mês, cobrança PIX, status ativo.
- `currentPeriodEnd` observado: 19/01/2027.
- Auditoria remota registrada: 2 clientes, 1 assinatura e 4 cobranças remotas (2 vinculadas à assinatura, 1 independente e 1 candidata associada a e-mail).
- O endpoint de webhook reconheceu o token de teste; o payload artificial/inválido retornou HTTP 400. Isso não deve ser descrito como processamento de um evento real de pagamento.
- Não havia reservas pendentes de cobrança a reconciliar no último levantamento.

**Segredos:** nunca gravar API key, token de webhook, senha, access token ou qualquer valor de variável de ambiente neste arquivo ou em commits. Manter segredos somente no armazenamento de variáveis apropriado da Vercel, com escopo de Preview para homologação. Nenhuma chave foi copiada para este registro.

## 6. Regras permanentes deste vínculo

1. URL pública oficial de homologação = https://sandbox-hook.copilotofinanc.app.br/ (Landing Page).
2. Fluxo obrigatório = Landing Page → botão de acesso → autenticação → aplicativo.
3. Código e alterações P127 ficam na branch `homologacao/p127-per-experiencia-2026-12-15`.
4. Vercel deve publicar a branch como Preview e manter o alias de homologação.
5. Supabase de homologação = `eerqeimqzkgdpvutjfhm`.
6. Asaas de homologação = Sandbox.
7. Produção não deve ser modificada, migrada, reconfigurada ou usada para testes desta trilha.
8. Antes de registrar futuros identificadores, conferir o deploy/commit/migrações reais; não copiar valores antigos como se fossem atuais.

---
Este documento registra identificadores técnicos e o estado conhecido da homologação. Não contém credenciais nem substitui a conferência dos estados operacionais atuais.
