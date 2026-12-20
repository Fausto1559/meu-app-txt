# Decisão de segurança da homologação P127 — 20/12/2026

## Proteção contra senhas vazadas

### Fato do provedor

A proteção nativa do Supabase Auth contra senhas vazadas usa a base Pwned Passwords do Have I Been Pwned e, conforme a documentação oficial consultada em 20/12/2026, exige o plano Pro ou superior:

https://supabase.com/docs/guides/auth/password-security

O projeto de homologação permanece no plano sem custo. Não será contratado o Pro apenas para ativar essa opção nativa.

### Modelo de autenticação atualmente publicado

A interface de autenticação da aplicação usa:
- link mágico por e-mail via `signInWithOtp`;
- OAuth do Google via `signInWithOAuth`.

Não foi identificado fluxo de autenticação por senha, `signInWithPassword`, cadastro com senha ou troca de senha na interface atual. Portanto, a opção nativa de verificação de senhas vazadas não participa do fluxo de autenticação atualmente publicado.

### Controle próprio existente

O repositório mantém um endpoint server-side de política de senha em `POST /api/webhooks`, com:
- consulta Pwned Passwords por k-anonymity;
- envio apenas dos cinco primeiros caracteres do SHA-1, nunca da senha ou do hash completo;
- comprimento mínimo de 12 e máximo de 256 caracteres e exigência de variedade de caracteres;
- falha fechada (HTTP 503) quando a consulta externa não pode ser confirmada;
- limite de corpo de 4 KiB e limite local best-effort de 10 consultas por minuto por instância;
- cabeçalhos de não cache e `no-referrer`.

O wrapper client-side está em `src/utils/passwordSecurity.ts`. A cobertura automatizada do servidor está em `tests/api/password-policy.test.ts`, incluindo senha comprometida, não comprometida, k-anonymity, indisponibilidade do HIBP, força da senha, tamanho da requisição e rate limit. Esses testes são executados pela suíte integral da CI.

**Importante:** esse endpoint é uma implementação de política pronta para uso em um futuro fluxo de senha, mas a interface atual de login por link mágico/Google não coleta senhas e não chama esse endpoint. Não se declara que a política HIBP esteja protegendo um fluxo de senha que ainda não existe.

### Regra de liberação futura

Antes de introduzir qualquer cadastro, login ou alteração de senha:
1. integrar `enforcePasswordPolicy` ao fluxo antes de enviar ou alterar a senha no Supabase Auth;
2. manter falha fechada quando HIBP estiver indisponível;
3. acrescentar teste de integração do fluxo real;
4. reavaliar a proteção nativa do Supabase somente se o plano e o orçamento mudarem.

## Disposição

- A limitação comercial da proteção nativa é registrada como decisão aceita para o modelo de autenticação passwordless atual, não como falha de CI.
- Nenhum upgrade pago é autorizado por esta decisão.
- Nenhum segredo, chave de API, senha ou token deve ser gravado neste documento ou em arquivos versionados.
- Esta decisão aplica-se somente à branch de homologação P127 e não altera produção.
