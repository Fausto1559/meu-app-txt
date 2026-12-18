# Cloudflare Workers — prova de compatibilidade paralela

**Status: adaptador, configuração, testes e empacotamento aprovados pelo CI 1146; ainda não implantado.** O comando wrangler@4.176.0 deploy --dry-run concluiu com sucesso; nenhum Worker foi publicado nem hostname/DNS alterado.

## Decisão

A migração não é necessária por limitação técnica imediata da Vercel. Ela é uma opção para substituir a restrição comercial do plano Hobby, que não deve ser usado para o Copiloto como SaaS comercial. Não foi feito upgrade para Vercel Pro nem troca de domínio.

O POC mantém todos os handlers de API atuais e os executa por uma camada compatível com os métodos usados de `@vercel/node` (`req.method`, `req.url`, `req.headers`, `req.body`, `req.query`, `res.status()`, `res.setHeader()`, `res.json()`). O código de produção da Vercel não foi reescrito.

## Escopo coberto pelo adaptador

- `/api/admin/asaas-readonly-audit`
- `/api/admin/asaas-webhooks`
- `/api/admin/audit-logs`
- `/api/admin/billing-health`
- `/api/admin/billing-reconciliation`
- `/api/admin/me`
- `/api/admin/saas-reports`
- `/api/admin/webhook-events`
- `/api/billing/checkout`
- `/api/billing/status`
- `/api/webhook`
- `/api/webhooks`

Arquivos estáticos e rotas SPA são servidos pelo binding `ASSETS`; `/api/*` passa primeiro pelo Worker. O ambiente habilita `nodejs_compat` e `nodejs_compat_populate_process_env`, necessários para revisar os usos existentes de `node:crypto`, `Buffer` e `process.env`.

## Limites gratuitos a considerar

A documentação atual do Workers Free informa 100.000 requests/dia, 10 ms de CPU por requisição, 128 MB de memória, até 50 subrequests por invocação e até 64 variáveis de ambiente por Worker. Esperas de rede não contam como CPU, mas as chamadas e redirects entram nas cotas de subrequests.

Isso não é ilimitado. O POC ainda precisa ser medido com carga real e payloads de CSV/JSON usados no Copiloto.

## Portas de saída antes de qualquer corte de tráfego

1. Criar/confirmar uma conta Cloudflare sob controle do titular e verificar termos comerciais e DPA aplicável.
2. Definir e configurar separadamente todos os segredos de Preview. Nunca copiar segredos de Production para este Worker.
3. Executar `npm run build` e `npx wrangler@4 deploy --dry-run` (a etapa já está no CI, mas ainda aguarda execução completa sem cancelamento); resolver qualquer incompatibilidade de bundle.
4. Implantar apenas num hostname de teste isolado, sem alterar `copilotofinanc.app.br` nem `sandbox-hook.copilotofinanc.app.br`.
5. Executar a auditoria completa de navegador, Google/e-mail, billing preview, checkout Sandbox, webhook, administração, rate limits, upload e exclusão.
6. Comparar CPU, subrequests, latência e erros com a Vercel Preview.
7. Só decidir migração após aprovação jurídica/contratual e validação técnica. A troca de hospedagem, por si só, não resolve transferência internacional de dados.

## Segredos necessários para um futuro Preview

Definir por segredo no ambiente Cloudflare (não versionar valores): `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ASAAS_ENVIRONMENT=sandbox`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` e os campos públicos do perfil do fornecedor. Variáveis `VITE_*` precisam estar disponíveis somente no build do frontend e devem apontar para o projeto de homologação. A chave pública Supabase pode ser pública; a chave secreta e credenciais Asaas não.

## Resultado da validação CI 1146

- 52 arquivos de teste e 392 testes passaram, junto com 27 verificações Playwright, TypeScript e build Vite.
- wrangler@4.176.0 deploy --dry-run empacotou os handlers atuais sem publicar o Worker.
- Isso prova compatibilidade do bundle e do adaptador testado; não prova autenticação real, callbacks Google/e-mail no domínio novo, webhook Asaas end-to-end, consumo de CPU ou comportamento com CSV real no Workers.

## Não executado

- Nenhum deploy real do Worker, conta, token ou domínio Cloudflare foi criado/alterado.
- Nenhum domínio ou DNS mudou.
- Nenhuma variável de Production foi copiada.
- Vercel Preview e Production permanecem fora de qualquer substituição.
