# Homologação — arquitetura candidata R$ 0,00

**Branch:** `homologacao/zero-custo-netlify-supabase-edge-2026-12-20`  
**Base:** `c2a07593291659acad7a678c1aab0737193e86b8`  
**Status:** preparação de homologação; NÃO aprovada para produção.

## Objetivo

- Frontend estático servido por um plano gratuito que permita uso comercial.
- APIs financeiras executadas pelo Supabase Edge Functions no projeto de homologação `eerqeimqzkgdpvutjfhm`, região São Paulo (`sa-east-1`).
- Banco, autenticação e Storage permanecem no Supabase Free existente.
- E-mail transacional usa Brevo Free, sem automatizar cobranças ou mensagens comerciais.
- Nenhuma cobrança, upgrade, cartão, faturamento ou excedente pago pode ser habilitado.

## Implementação preparada

- `netlify.toml` publica apenas `dist`.
- `/api/*` é encaminhado para `/functions/v1/copiloto-api/api/*` no Supabase.
- O fallback SPA vem depois do proxy da API.
- A função Edge `copiloto-api` foi criada somente no projeto Supabase de homologação; não foi criada no projeto de produção.
- A função adapta as 12 rotas existentes sem reescrever as regras financeiras e administrativas.

## Bloqueios antes de considerar homologada

1. O titular deve confirmar que a conta Netlify Free pode ser criada e operada sem cartão, sem faturamento e sem auto-recharge. Não inserir cartão nem habilitar créditos pagos.
2. Confirmar por termos/contrato que o uso comercial do produto está permitido no plano gratuito e arquivar a evidência.
3. Configurar no Netlify apenas as variáveis públicas de build do projeto Supabase de homologação: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. Nunca colocar chaves secretas no build.
4. Configurar os segredos da função Supabase de homologação: `ASAAS_ENVIRONMENT=sandbox`, credenciais Sandbox e token de webhook. Não copiar segredos de produção.
5. Verificar se o runtime disponibiliza `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`; a função usa essas variáveis padrão para autenticação privilegiada. Não publicar credenciais no repositório.
6. Testar a função Edge por HTTP real: saúde, autenticação, aceites legais, leitura/gravação financeira, P.E.R., conciliação de CSV, exclusão, administração e webhook Sandbox.
7. Confirmar cabeçalhos, região de execução e comportamento do proxy para GET/POST, query strings, JSON e webhook.
8. Adicionar o domínio temporário de homologação às URLs permitidas no Supabase Auth e validar Google OAuth e magic link com Brevo.
9. Validar DPA, suboperadores, logs/IPs e transferência internacional do CDN Netlify. O conteúdo estático não deve incluir dados financeiros nem tokens.
10. Medir consumo real dos créditos gratuitos e configurar bloqueio preventivo operacional. O plano Netlify Free tem limite mensal compartilhado; quando atingido, a hospedagem pode ser suspensa. Isso não é SLA nem disponibilidade garantida.
11. Executar CI, E2E e testes de regressão sobre a branch e anexar evidências.

## Critério financeiro

Netlify Free tem franquia mensal de créditos compartilhada entre os sites; os créditos podem ser consumidos por deploy de produção, transferência e requisições. A franquia não é ilimitada. O plano gratuito não deve ser convertido em plano pago nem receber método de pagamento. Se a conta exigir cartão, faturamento, auto-recharge ou upgrade, eliminar Netlify e não implantar.

Supabase organização conectada está em `tier_free`. O Free não cobra excedentes, mas pode restringir serviço ao atingir limites e pode pausar projeto por inatividade. Portanto R$ 0,00 é uma condição de custo, não uma garantia de disponibilidade ininterrupta.

## Segurança e preservação

- Nenhum DNS foi alterado.
- Nenhum domínio de produção foi associado.
- Nenhuma variável de produção foi copiada.
- Nenhuma migração SQL foi aplicada por esta branch.
- Nenhuma cobrança Asaas foi criada.
- Não alterar Vercel Production, Supabase Production ou DNS sem autorização específica.
- A função Edge atual está em homologação e ainda não foi aprovada por teste HTTP end-to-end.
