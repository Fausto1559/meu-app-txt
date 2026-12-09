# P127 — correções propostas para revisão

**Base:** `ec8ad7185056bf20a20424c70d198333eeb7a742`  
**Branch:** `homologacao/p127-correcao-definitiva-2026-12-09`  
**Tipo:** alteração de homologação via PR; sem merge e sem deploy.

## Alterações desta branch

- Limpa o estado financeiro em memória quando a identidade autenticada muda.
- Bloqueia Calculadora, Fechamento Diário e Central do Contador até a sincronização dos dados da conta atual.
- Impede exportação/restauração de backup antes da sincronização e descreve o JSON como exportação de lançamentos e simulações.
- Acrescenta cadastro por e-mail, recuperação de senha e redefinição, com a política de senha HIBP existente.
- Expõe a ausência de configuração Supabase no cliente e bloqueia login quando a URL/chave pública estiverem ausentes ou inválidas.
- Atualiza o texto de privacidade para refletir sincronização Supabase, cache local não criptografado em repouso e fornecedores efetivamente usados.
- Desativa os falsos botões de sincronização Open Finance até existir integração real.
- Inclui resumo contratual e confirmação antes de criar assinatura.
- Inclui cancelamento Asaas no endpoint de checkout, restrito à assinatura vinculada à conta autenticada, com idempotência, preservação do período pago/teste e retenção dos lançamentos.
- Acrescenta migração de homologação para fazer o webhook de cancelamento preservar o período pago/teste. O SQL está no PR e **não foi aplicado**.
- Atualiza a lista de migrações permitidas da homologação e adiciona testes de interface/API.

## Critérios de validação pendentes

1. CI desta branch: typecheck, suíte completa, build e guardas de função/migração.
2. Teste autenticado com duas contas no navegador (não somente simulação SQL).
3. Teste real do ciclo cancelamento no Asaas Sandbox, incluindo webhook posterior, sem usar cobrança nova.
4. Aplicação da migração no Supabase de homologação, somente após revisão e autorização separada.
5. Teste de cadastro, e-mail de confirmação, recuperação/redefinição de senha e sessão no Preview.
6. Revisão jurídica final do termo, checkout, retenção, fornecedores, direitos e informações do controlador.
7. Auditoria externa Firebase/IAM/chaves e registros históricos continuam dependendo de acesso à conta Google Cloud/Firebase.

## Limites mantidos

- Nenhuma mudança em `main` ou na branch P127 original.
- Nenhum merge ou deploy.
- Nenhuma variável, segredo, DNS, projeto Supabase, registro remoto ou dado de usuário foi alterado.
- Nenhum evento real foi enviado ao webhook; nenhuma cobrança foi criada/cancelada.
