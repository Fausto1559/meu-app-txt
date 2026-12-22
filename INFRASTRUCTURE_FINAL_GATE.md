# Homologação P127 — Gate final de infraestrutura

Atualizado em 21/12/2026.

**Branch:** `homologacao/p127-per-experiencia-2026-12-15`
**Último estado comprovado:** CI 1229 aprovada no commit `72b9468082c4b55ab0f89b3e4071461a0a997fc5`.

## 1. Evidências concluídas

- CI 1229 (`50778736890`) terminou com `success`: PostgreSQL 17 descartável, higiene das rotas Vercel, guard Firebase Hosting-only, manifesto de migrações, TypeScript, suíte completa, Playwright (LP/login/webhook), health HTTP, fonte Edge versionada, smoke HTTP das 12 rotas/CORS, build Vite e Cloudflare Workers dry-run.
- Preview Vercel do commit `72b9468` está `READY`: deployment `dpl_8oyHZk6iLt95rbKPgZgfXZERuzN3`, alias `sandbox-hook.copilotofinanc.app.br`, região do deploy `iad1`.
- Supabase Homologação `eerqeimqzkgdpvutjfhm` está `ACTIVE_HEALTHY`, PostgreSQL 17, região do banco `sa-east-1`.
- Edge Function `copiloto-api` foi atualizada para a versão 4 e está `ACTIVE`, com `verify_jwt=false`; a autenticação é validada pelos handlers individuais.
- O código da Edge v4 e o import map estão sincronizados em `supabase/functions/copiloto-api/`, com `supabase/config.toml` apontando para o projeto de homologação.
- O gateway contém exatamente 12 rotas de negócio versionadas e importadas de forma imutável do commit de handlers revisado `c2a07593291659acad7a678c1aab0737193e86b8`.

## 2. Auditoria HTTP das 12 rotas — CI 1229

| Chamada sem sessão/token | Resposta observada | Região |
|---|---:|---|
| 8 rotas administrativas | HTTP 401 | `sa-east-1` |
| `/api/billing/status` | HTTP 401 | `sa-east-1` |
| `/api/billing/checkout` | HTTP 401 | `sa-east-1` |
| `/api/webhook` sem token configurado no ambiente Edge | HTTP 503 | `sa-east-1` |
| `/api/webhooks` legado GET | HTTP 410 | `sa-east-1` |
| CORS preflight OPTIONS | HTTP 204 | `sa-east-1` |
| Health | HTTP 200 | `sa-east-1` |

O 503 do webhook é fail-closed; não constitui aprovação do processamento Asaas. O teste não criou pagamento nem gravou registro financeiro.

## 3. Asaas Sandbox — pendência externa atual

A Edge v4 está hard-pinned ao Sandbox: `ASAAS_ENVIRONMENT` só é aceito quando exatamente igual a `sandbox`; qualquer outro valor resulta em configuração vazia. Portanto, a função de homologação não seleciona Asaas Produção.

O health endpoint informa apenas booleanos, nunca valores de segredo:
- `asaasConfigured`: exige ambiente `sandbox` e `ASAAS_API_KEY` presente.
- `asaasWebhookConfigured`: exige `ASAAS_WEBHOOK_TOKEN` presente e com pelo menos 32 caracteres.

Os três segredos customizados ainda precisam ser cadastrados no projeto Supabase de homologação em **Dashboard → Edge Functions → Secrets**:

1. `ASAAS_ENVIRONMENT=sandbox`
2. `ASAAS_API_KEY` — chave do ambiente Sandbox.
3. `ASAAS_WEBHOOK_TOKEN` — token do webhook Sandbox com pelo menos 32 caracteres.

Não cole os valores em chat, GitHub ou logs. As variáveis criptografadas do Vercel Preview não são transferidas automaticamente ao Supabase Edge. O conector Supabase disponível nesta sessão permite inspecionar e implantar funções, mas não oferece operação de escrita de Function Secrets. Supabase injeta suas próprias variáveis de plataforma (`SUPABASE_URL` e mapa de chaves suportado); não copie service-role keys para código ou documento.

O procedimento local está versionado em `scripts/set-supabase-homologation-asaas-secrets.ps1`. O caminho oficial no Windows está embutido no próprio script: `C:\\Users\\USER\\Desktop\\MEU APP.TXT`. Após a primeira atualização do checkout local para receber esta versão, execute de qualquer diretório:

```powershell
& "C:\\Users\\USER\\Desktop\\MEU APP.TXT\\scripts\\set-supabase-homologation-asaas-secrets.ps1"
```

O próprio script agora faz a preparação que antes precisava ser digitada separadamente: valida a raiz, remote e branch; executa `git fetch origin`; troca para a branch P127 (ou cria tracking local se necessário); executa `git pull --ff-only origin <branch>`; verifica novamente a branch e a existência do script; e reinicia a versão recém-atualizada antes de qualquer configuração de segredo. Se houver alterações locais incompatíveis, a troca/pull falha sem forçar descarte. A primeira sincronização da cópia antiga do computador ainda precisa ser feita uma única vez; depois, a atualização é interna ao script.

O script tenta primeiro importar os dois valores do deployment Preview P127 fixado (`dpl_98uno4X3QmgaWpVeh9hxReCPvknC`) com `vercel env pull --deployment`, somente quando o checkout local confirma o project ID Vercel esperado. A documentação Vercel confirma esse formato de comando; segredos write-only podem retornar placeholders e, nesse caso, o script solicita apenas os valores ausentes em prompts mascarados. Ele exige token de pelo menos 32 caracteres; fixa o destino Supabase em `eerqeimqzkgdpvutjfhm` por `--remote=<project-ref>`; usa `--yes` da CLI atual; cria arquivos temporários com ACL limitada ao usuário atual e os remove ao terminar; e imprime somente indicadores booleanos, nunca valores.

Execute em terminal Windows autenticado com `supabase login` e CLI atualizada. Use somente os valores do ambiente Asaas Sandbox do Preview P127. Não use credenciais de Produção. Após `supabase secrets set`, a Supabase disponibiliza as variáveis às Edge Functions imediatamente; não é necessário redeploy da função.

CI 1236 (`50786574895`) terminou com `SUCCESS` após validar a versão atual do código, o gateway Edge, as 12 rotas/CORS, Playwright, build e Cloudflare dry-run. A CI confirmou que os dois segredos Asaas ainda estão `MISSING` no Supabase Edge. A próxima CI consulta os dois booleanos e registra somente `configured/MISSING`. A rota webhook espera HTTP 503 se o token não existir/for curto; quando o token estiver configurado, usa um token CI deliberadamente inválido e exige HTTP 401. Não há cobrança real.

Depois do cadastro dos três segredos ainda serão necessários testes autenticados com usuário e admin, operações financeiras em homologação, webhook Sandbox com token correto, duplicidade/idempotência e reconciliação. Só então `VITE_API_BACKEND=supabase-edge` poderá ser ativado num Preview isolado. Atualmente o padrão continua Vercel.

## 4. Firebase Hosting Spark

O repositório tem `firebase.hosting-only.json` e `check:firebase-hosting-only`; a validação impede Firestore/Functions e publica somente `dist` com fallback SPA. O `firebase.json` raiz não deve ser utilizado no Spark porque também declara Firestore e Functions.

O usuário confirmou a conexão pelo aplicativo desktop e o diretório de conectores lista Firebase como instalado/ativado. Porém, a consulta de permissões nesta sessão ainda retorna `not_installed` e não há ferramentas Firebase expostas; assim, propriedade do projeto `meu-app-txt`, plano Spark, quotas reais e publicação Hosting continuam sem comprovação. Nenhum faturamento foi ativado.

Firebase Hosting Spark oferece 10 GB de armazenamento e 10 GB/mês de transferência; ultrapassar o limite mensal pode desativar o site até o próximo ciclo. O vídeo da LP tem 17.354.675 bytes (~16,55 MiB), então aproximadamente 590 reproduções integrais consomem 10 GB, antes dos demais assets. Fontes: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans e https://firebase.google.com/docs/hosting/usage-quotas-pricing.

## 5. Cloudflare Pages Free — candidato estático

Cloudflare Pages Free documenta 500 builds/mês, 1 build concorrente, 20.000 arquivos/site e limite de 25 MiB por asset; assets estáticos têm requests/bandwidth sem cobrança no produto Pages. O vídeo de 17,35 MB cabe no limite individual. Fontes: https://developers.cloudflare.com/pages/platform/limits/ e https://developers.cloudflare.com/pages/functions/pricing/.

É somente candidato de frontend estático. A rede entrega assets globalmente e isso não comprova processamento exclusivo no Brasil. APIs e dados poderiam continuar no Supabase São Paulo, mas DPA/transferência de dados ainda precisam de revisão. Não há conta/token Cloudflare conectados nesta sessão e nenhum deploy Pages foi feito.

## 6. Vercel Hobby

O time Vercel conectado está no Hobby, que não é base adequada para o SaaS comercial pago. A Vercel restringe esse plano a uso pessoal/não comercial nos termos vigentes: https://vercel.com/legal/terms. O Preview segue disponível para homologação, não como hospedagem comercial definitiva.

## 7. HIBP e autenticação

O sign-in atual é passwordless (email link/OTP e Google OAuth). A rota POST `/api/webhooks` mantém política HIBP k-anonymity para eventual fluxo com senha; GET/uso legado retorna 410. A política não é chamada pelo sign-in passwordless atual. O advisory Supabase `auth_leaked_password_protection` continua WARN/desabilitado no plano atual; nenhum upgrade Pro foi contratado.

## 8. Gatilhos obrigatórios para fechamento

1. Configurar os três segredos Asaas Sandbox no Supabase Edge e confirmar os dois booleanos de health.
2. Reexecutar CI com as credenciais presentes: exigir HTTP 401 para token inválido, e depois realizar um webhook Sandbox válido com controle de idempotência, sem gerar cobrança artificial.
3. Passar testes autenticados nas 12 rotas, Auth, LGPD, início do trial, leituras/escritas financeiras, Fiado, Radar e importações CSV bancárias/maquininha.
4. Confirmar projeto Firebase e plano Spark, ou estabelecer acesso Cloudflare Pages e completar avaliação contratual/DPA; publicar somente Preview estático sem DNS.
5. Habilitar Edge transport só em Preview isolado depois de todos os testes autenticados.

## 9. Proteções preservadas

- Nenhum deploy ou alias de produção.
- Nenhuma alteração DNS.
- Nenhuma cobrança Asaas real ou artificial.
- Nenhuma ativação de faturamento Google/Firebase Blaze.
- Nenhuma nova migração de banco.
- Nenhum deploy Cloudflare.
- Edge transport continua opt-in e desligado; tráfego atual permanece no Vercel Preview.

## Estado de encerramento

**NÃO ENCERRADO.** CI 1229, CI 1232 e CI 1234 estão aprovadas; a CI 1234 (`50785396662`) também validou a revisão do script de configuração CLI v4. A auditoria HTTP das 12 rotas está aprovada; Edge v4 foi implantada com bloqueio explícito a Asaas Sandbox. As pendências externas restantes são os três segredos Asaas no Supabase Edge, testes autenticados de negócio/webhook, acesso real a Firebase/Cloudflare e avaliação contratual do host estático. CI verde de rotas sem credenciais não equivale a migração de backend nem autorização para cortar tráfego.
