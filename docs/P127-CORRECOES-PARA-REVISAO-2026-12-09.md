# P127 — correções aplicadas e situação de validação

**Base:** `ec8ad7185056bf20a20424c70d198333eeb7a742`  
**Branch:** `homologacao/p127-correcao-definitiva-2026-12-09`  
**Snapshot:** 09/12/2026  
**Ambiente:** somente Homologação P127. Produção permanece excluída.

## 1. Estado comprovado

- Branch HEAD consultado: `6734e0c1a95e1babf01b5fc38a6e042781cb31be`.
- Deployment Vercel associado ao HEAD: `dpl_7vL9bxrqMUVxnDZCqrSFVtzDVitH`, estado `READY`.
- Alias `sandbox-hook.copilotofinanc.app.br` associado ao deployment acima; o usuário confirmou visualmente que Planos substitui o Painel sem a tela anterior por trás.
- Workflow GitHub `48404174093`: sucesso. Typecheck, guardas de higiene/manifesto, 30 arquivos de teste (198 testes) e build Vite concluídos.
- Supabase Homologação `eerqeimqzkgdpvutjfhm`: `ACTIVE_HEALTHY`, Postgres 17.
- Asaas no Preview: Sandbox. Nenhuma cobrança ou assinatura foi criada ou cancelada nesta validação.

## 2. Correções presentes na branch

- Limpa estado financeiro em memória na troca de identidade e bloqueia calculadora, fechamento e contador até sincronização da conta autenticada.
- Exportação/restauração JSON só ocorre depois da sincronização; escopo descrito como lançamentos e configurações de simulação, não backup integral de autenticação/cobrança/consentimentos.
- Open Finance identificado como prévia indisponível; botões de conexão/sincronização desativados até existir integração real.
- Cliente Supabase expõe configuração inválida e bloqueia login quando URL/chave pública não são válidas.
- Aviso de privacidade descreve sincronização Supabase, cache local não criptografado em repouso, fornecedores e limites do JSON.
- Checkout inclui resumo de recorrência/trial e checkbox de ciência antes da contratação.
- Endpoint de cancelamento exige sessão e restringe assinatura à conta autenticada; lógica preserva acesso até o fim do período pago ou trial e mantém lançamentos.

## 3. Migração de cancelamento reconciliada

A migração consta no histórico remoto de Homologação sob a versão `20261209185050`. A coluna remota `statements` contém o mesmo SQL funcional do arquivo versionado; a função remota foi lida de volta.

ACL verificada por consulta somente leitura:
- `anon`: sem EXECUTE.
- `authenticated`: sem EXECUTE.
- `service_role`: EXECUTE permitido.
- Função `SECURITY DEFINER`, proprietária `postgres`, `search_path=public`.

O arquivo e o manifesto passam a usar a versão remota exata, evitando uma falsa migração pendente sob a versão antiga `20261209161000`. O guard do CI continua apenas conferindo arquivos; não aplica SQL.

## 4. Autenticação — limite explícito

A tela pública oferece Google, e-mail/senha e link mágico. O link mágico usa `shouldCreateUser:false`. Não há botão de auto-cadastro nem “esqueci minha senha” na tela pública. Existe tratamento do evento `PASSWORD_RECOVERY`, mas falta entrada visível para iniciar a recuperação. Cadastro público e recuperação iniciada pelo usuário permanecem pendentes de decisão e teste externo; não declarar concluídos.

## 5. Pendências abertas

1. **Isolamento real entre contas:** falta validar duas contas distintas com JWTs reais e chamadas cruzadas no navegador/API.
2. **Cancelamento/webhook Asaas ponta a ponta:** lógica e testes automatizados existem; não foi cancelada assinatura Sandbox nem enviado POST de evento após o último deployment. Exige assinatura de teste isolada, nunca a assinatura ativa do titular.
3. **E-mail externo:** confirmação, expiração e recuperação precisam de teste com endereço autorizado e fluxo público de recuperação definido.
4. **Proteção de senhas vazadas:** Advisor continua apontando recurso nativo desativado. A organização Supabase está no plano Free; documentação vigente informa que Pwned Passwords nativo está disponível no Pro ou superior. Não houve upgrade nem alteração de Auth.
5. **Segurança em runtime:** CSP ainda precisa de revisão; faltam testes dinâmicos BOLA/IDOR, concorrência, replay e restauração completa.
6. **Privacidade/contratação:** aviso corrigido no código, mas faltam controlador formal, mapa completo de dados/bases legais/retenção/transferências, canal de direitos testado, termos/contrato acessíveis e revisão jurídica.
7. **Firebase/Google Cloud:** possível referência histórica a `FIREBASE_PRIVATE_KEY`, projetos, IAM, service accounts, audit logs e Hosting releases dependem de acesso administrativo. Nenhum segredo foi exibido ou rotacionado.
8. **Proveniência F3:** hashes atuais do Windows, histórico Firebase integral e consultas históricas sem saída primária continuam não verificáveis. Não usar materiais 14.39.* descartados como baseline.
9. **Backups/continuidade:** JSON é exportação limitada; falta ensaio de restauração, backup remoto, RPO/RTO e verificação independente.
10. **Performance Advisor:** quatro índices ainda não utilizados; não foram removidos. Avaliar com telemetria suficiente antes de qualquer DDL.

## 6. Limites mantidos

- Nenhuma alteração em `main`, branch P127 original, Produção Vercel ou Supabase Produção.
- Nenhuma variável, segredo, DNS ou projeto alterado nesta reconciliação.
- Nenhuma cobrança, assinatura, cancelamento, reembolso ou conciliação financeira executada.
- Nenhum POST de webhook enviado.
- Nenhum acesso de cliente concedido à tabela server-only `public.api_user_rate_limits`.
- A migração aplicada pertence exclusivamente ao Supabase de Homologação; nenhum `db push` geral foi executado.

**Conclusão:** correção visual confirmada pelo usuário; CI completo passou; migração de acesso pós-cancelamento está aplicada e reconciliada. O SaaS ainda não pode ser declarado pronto para clientes ou Produção enquanto os gates externos F4/F5 permanecerem abertos.
