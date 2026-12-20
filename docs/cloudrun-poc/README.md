# Prova de conceito do Google Cloud Run

**Status:** preparação isolada em homologação. Este documento não registra um deploy concluído.

## Escopo e isolamento

- Branch: `homologacao/cloud-run-poc-2026-12-18`.
- Serviço proposto: `copiloto-financeiro-poc`.
- Região: `southamerica-east1` (São Paulo).
- Sem domínio personalizado, alteração de DNS ou troca de destino de webhook.
- A Vercel, a produção e o projeto Supabase de produção permanecem intactos.
- O aplicativo continua usando o projeto Supabase de homologação; não há migração de banco.

O container reaproveita as rotas TypeScript existentes de `api/` por meio do adaptador `worker/index.ts`. O servidor Node HTTP serve a aplicação Vite, entrega `/runtime-config.js` sem cache e encaminha as rotas `/api/*` ao código existente.

## O que o runtime publica

O único conteúdo de configuração enviado ao navegador é a URL HTTPS do projeto Supabase e a chave pública Supabase `anon` ou `sb_publishable_`.

O servidor não inclui no arquivo público `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, credenciais Asaas ou tokens de webhook. O arquivo dinâmico é enviado com `Cache-Control: no-store`.

O servidor mantém cabeçalhos de segurança, fallback SPA para rotas sem extensão, respostas 404 para recursos estáticos ausentes, limite de corpo de API de 5 MiB e suporte a HTTP Range para mídia.

## Verificações

Com Node.js 24 e Docker:

```sh
npm ci
npm run build
npm run cloudrun:build-server
npm run cloudrun:test
docker build -t copiloto-financeiro-poc:local .
docker run --rm -p 8080:8080 copiloto-financeiro-poc:local
```

Verificações básicas:
- `http://localhost:8080/healthz`
- `http://localhost:8080/`
- `http://localhost:8080/runtime-config.js`

O workflow do GitHub executa os testes e constrói a imagem, mas não publica no Google Cloud.

## Requisitos antes do primeiro deploy

1. Criar ou selecionar um projeto Google Cloud dedicado à homologação e confirmar a conta de faturamento.
2. Habilitar Cloud Run, Cloud Build, Artifact Registry e Secret Manager.
3. Criar um repositório Docker regional em `southamerica-east1`.
4. Criar uma identidade de serviço exclusiva e conceder somente o acesso necessário aos segredos.
5. Cadastrar no Secret Manager, com versões identificadas, os segredos de homologação necessários:
   - `SUPABASE_SECRET_KEY` (ou chave legada de servidor, se ainda aplicável);
   - `ASAAS_API_KEY` de Sandbox;
   - `ASAAS_WEBHOOK_TOKEN`, caso o endpoint de webhook seja testado nessa implantação.
6. Configurar como variáveis não secretas `SUPABASE_URL`, `SUPABASE_ANON_KEY` pública e `ASAAS_ENVIRONMENT=sandbox`.
7. Conferir a lista de URLs de redirecionamento do Supabase Auth de homologação e acrescentar somente a URL exata usada pela implantação Cloud Run. Não alterar produção.
8. Executar testes de login, link mágico, Google OAuth, billing/status, checkout Sandbox controlado, API administrativa e exclusão de conta. Não gerar cobranças ou assinaturas reais.
9. Para testar eventos Asaas, criar um webhook Sandbox adicional e independente apontando para a URL Cloud Run, sem editar ou remover o webhook atualmente usado pela Vercel. Fazer isso somente após revisar token e eventos.
10. Conferir custo, logs, retenção, localização e termos contratuais antes de qualquer decisão de migração.

Não inserir segredos em Dockerfile, build arguments, GitHub Actions, commits, arquivos .env versionados ou comandos que os gravem no histórico do terminal. Usar Secret Manager e a identidade de serviço do Cloud Run.

## Comandos de implantação — somente após os requisitos acima

Os comandos abaixo são um roteiro, não um deploy já realizado nem uma autorização para criar recursos pagos. Substituir os marcadores pelos valores confirmados. Não executar até conferir o projeto selecionado no `gcloud`.

```sh
gcloud auth login
gcloud config set project <GCP_PROJECT_ID>

gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com

gcloud artifacts repositories create copiloto-poc \
  --repository-format=docker \
  --location=southamerica-east1

gcloud builds submit \
  --tag southamerica-east1-docker.pkg.dev/<GCP_PROJECT_ID>/copiloto-poc/copiloto-financeiro-poc:<COMMIT_SHA>

gcloud run deploy copiloto-financeiro-poc \
  --image southamerica-east1-docker.pkg.dev/<GCP_PROJECT_ID>/copiloto-poc/copiloto-financeiro-poc:<COMMIT_SHA> \
  --region southamerica-east1 \
  --platform managed \
  --port 8080 \
  --cpu 1 \
  --memory 512Mi \
  --min 0 \
  --max 2 \
  --concurrency 20 \
  --timeout 60 \
  --allow-unauthenticated \
  --set-env-vars NODE_ENV=production,ASAAS_ENVIRONMENT=sandbox,SUPABASE_URL=<URL_SUPABASE_HOMOLOGACAO>,SUPABASE_ANON_KEY=<CHAVE_PUBLICA_SUPABASE>
```

Depois de criar os segredos e conceder acesso à identidade exclusiva do serviço, associá-los ao serviço usando `--set-secrets`, por exemplo:

```sh
gcloud run services update copiloto-financeiro-poc \
  --region southamerica-east1 \
  --set-secrets SUPABASE_SECRET_KEY=<SECRET_SUPABASE>:<VERSAO>,ASAAS_API_KEY=<SECRET_ASAAS_SANDBOX>:<VERSAO>,ASAAS_WEBHOOK_TOKEN=<SECRET_TOKEN_WEBHOOK>:<VERSAO>
```

Não usar um token Asaas de produção. Não criar domínio personalizado nem alterar DNS. O endereço `run.app` público permite carregar o shell; dados de usuário continuam protegidos pela autenticação e autorização do aplicativo.

## Custos e limites

O nível gratuito do Cloud Run é uma franquia de consumo, compartilhada no faturamento e sujeita a limites; não significa hospedagem ilimitada nem conta garantidamente zerada. A transferência de dados de uma região brasileira pode gerar custo, assim como Artifact Registry, Cloud Build, Secret Manager, logs e outros serviços. Manter `min=0`, limitar instâncias e acompanhar o faturamento. Criar alertas de orçamento antes de uso externo.

## Critério para considerar a POC aprovada

Marcar como aprovada somente após evidências reproduzíveis de:
- build e testes verdes;
- serviço respondendo em São Paulo;
- login e callbacks do Supabase de homologação;
- APIs e webhooks de Sandbox autenticados;
- vídeo, imagens, rotas SPA, mídia com Range e cabeçalhos de segurança;
- custos observados e alertas de orçamento;
- inventário de dados, segredos, suboperadores, região e retenção revisados.

A aprovação da POC não autoriza migrar a produção. A decisão de migração exigirá outra revisão explícita, plano de reversão e janela de mudança.
