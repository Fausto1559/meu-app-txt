# Integração isolada — Supabase Free + HIBP

**Estado:** branch de homologação isolada. Não promovido para produção.

## Política aprovada
- Supabase Free e HIBP Pwned Passwords gratuito.
- A senha é validada antes de ser enviada ao Supabase nos fluxos oficiais do aplicativo.
- O servidor calcula SHA-1 e envia à HIBP somente os cinco primeiros caracteres do hash (k-anonymity). Senha e hash completo não são enviados à HIBP nem registrados em logs pela função.
- Se a HIBP falhar ou exceder o timeout, a validação falha fechada: cadastro/troca não deve continuar.

## Limitação estrutural do Supabase Free
A verificação no fluxo do aplicativo não é uma regra aplicada universalmente pelo serviço Supabase Auth. Uma chamada direta à API pública de Auth pode contornar a checagem. O hook Before User Created não recebe a senha em seu payload e não pode verificar a senha com HIBP. Esta limitação é aceita e deve permanecer visível na documentação.

## Proteção de abuso
A rota aplica limite de 10 solicitações por minuto por IP, limite de corpo de 4 KiB, método POST, timeout de 8 segundos e respostas sem cache. O limitador em memória é apenas best-effort: instâncias serverless podem não compartilhar memória, reiniciar ou escalar horizontalmente. Portanto não equivale a um rate limit global/distribuído. Para garantia distribuída é necessário um armazenamento/serviço externo com credencial própria ou uma regra de firewall/rate limit gerenciada na plataforma. Nenhuma credencial adicional foi criada ou solicitada nesta etapa.

## Integração de interface
Importar `enforcePasswordPolicy` de `src/utils/passwordSecurity.ts` e executá-la imediatamente antes de:
- `supabase.auth.signUp({ email, password })`
- `supabase.auth.updateUser({ password })`

Não executar no login normal. Na recuperação, somente executar após o fluxo de recuperação legítimo do Supabase e antes de atualizar a senha.

## Homologação exigida
- Senha fraca: HTTP 400; Auth não chamado.
- Senha comprometida: HTTP 409; Auth não chamado.
- HIBP indisponível/timeout: HTTP 503; Auth não chamado.
- Senha não comprometida: HTTP 200 e Auth pode prosseguir.
- Limite excedido na mesma instância: HTTP 429.
- Corpo acima de 4 KiB: HTTP 413.
- Método diferente de POST: HTTP 405.
- Login e sessão existentes permanecem inalterados.
- Testes, TypeScript e build aprovados em CI/Preview.

## Segurança operacional
Esta branch não autoriza alterações em produção, banco, variáveis, DNS, credenciais ou domínio. Não armazenar senha, hash completo, prefixo HIBP ou corpo de requisição em logs. O endpoint de política não autentica o solicitante; a política é defesa no fluxo do aplicativo, não uma barreira universal à API Auth.
