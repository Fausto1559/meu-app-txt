# Fechamento técnico e documental — Copiloto Financeiro

**Atualização: 18/12/2026 — homologação P127**

Este checklist separa fatos técnicos observados, testes informados pelo responsável e itens que ainda exigem decisão baseada em evidência. Não usar pendência documental como justificativa para repetir testes já executados.

## Estado técnico registrado no repositório

- Aceite explícito e versionado de Termos de Uso e Política de Privacidade.
- Registro do aceite no servidor antes de qualquer operação de checkout Asaas.
- O checkout recusa a contratação se faltar aceite, versão vigente ou perfil legal válido.
- A tabela de aceites permanece protegida por RLS: clientes anon/authenticated não podem inserir; a escrita é reservada ao backend com chave privilegiada.
- O endpoint de perfil legal do Preview respondeu HTTP 200 em 18/12/2026; os cinco campos obrigatórios passaram pela validação de presença/formato. Isso não atesta a veracidade documental dos dados.
- A tela de checkout apresenta a identificação pública do fornecedor e exige aceite dos documentos vigentes.
- Versões encontradas nos documentos e no código: Termos de Uso e Política de Privacidade `2026-12-13`.
- O checklist anterior registrava CI concluída no commit `8d4036e1536d91bc09849d2afde8967b1408bbc2`: 49 arquivos de teste / 363 testes aprovados, 27 verificações de navegador aprovadas e build concluído. Esse registro é histórico e não substitui a verificação do commit atualmente implantado.
- O responsável informou que já concluiu repetidamente os testes de recebimento de e-mail, suporte e acesso independente por segunda conta. Não solicitar repetição desses testes sem evidência nova e específica de falha.
- O histórico do webhook contém eventos processados. Não há neste checklist evidência de falha atual que justifique gerar cobrança ou evento artificial. Não criar cobranças artificiais.

## Achados documentais/técnicos que permanecem abertos

1. **Data da primeira cobrança antes do aceite — correção implementada, aguardando CI:** criada regra única `api/_lib/billingDate.ts`; a prévia autenticada e somente leitura foi incorporada a `GET /api/billing/status?resource=checkout-preview`, sem criar rota adicional; o modal mostra a data antes do aceite e envia `expectedFirstChargeDate`; o checkout compara a data com o valor recalculado no servidor e rejeita a confirmação se estiver desatualizada. Testes unitários da regra foram adicionados. O CI do commit atual ainda precisa concluir typecheck, suíte e build.
2. **Retenção — inventário técnico parcial, política operacional ainda não implementada:** no Supabase de homologação foram observadas 44 tabelas públicas, todas com RLS habilitado; não há extensão `pg_cron` nem catálogo `cron.job`, portanto não há evidência de rotina de expurgo agendado no banco. Não foi encontrado endpoint de autoexclusão de conta no frontend/API. A maioria dos dados por usuário usa `ON DELETE CASCADE` ligado a `auth.users`, mas `financial_audit_events.actor_user_id` e `receivable_adjustments.approved_by` usam `NO ACTION`, o que pode impedir a exclusão de contas referenciadas. Logs/backups e retenção do provedor exigem configuração/contrato. Não prometer prazo nem exclusão automática até implementar e testar fluxo de solicitação, exceções legais e eliminação/anonimização.
3. **Operadores e transferências internacionais — região parcial confirmada:** o projeto Supabase de homologação está na região `sa-east-1` (São Paulo); o deployment Vercel consultado executa Functions em `iad1` (Ashburn, Virgínia/EUA). Resend e Asaas não tiveram região/suboperadores/contrato de tratamento verificados nesta auditoria. A política não pode afirmar que todos os dados ficam no Brasil nem declarar mecanismo contratual de transferência internacional sem examinar os DPAs/termos e suboperadores vigentes. Fechamento exige confirmar esses documentos e os fluxos reais.
4. **Ressalvas internas nos documentos públicos:** Termos e Política ainda contêm frases de homologação/revisão final. Remover essas notas somente depois de resolver os itens 2 e 3 e concluir a revisão de conteúdo; não transformar uma ressalva em declaração falsa de conformidade.

## Itens não reabrir sem evidência nova

- Recebimento de e-mail mágico e acesso por e-mail/Google: o responsável informou que já realizou e confirmou esses testes.
- Canais de contato e suporte: o responsável informou que já realizou esses testes.
- Segunda conta real: o responsável informou que já realizou o teste independente. Não repetir por mera ausência de um registro nesta checklist.
- Webhook Asaas: há histórico de eventos processados; não criar cobrança artificial nem solicitar reentrega sem necessidade técnica demonstrada.
- Enquadramento municipal: fora do escopo desta rodada, conforme decisão do responsável.

## Controles preservados

- Produção permanece fora do escopo desta homologação.
- Não criar cobranças ou pagamentos artificiais.
- Não implementar provedor externo de cobrança para os clientes do empreendedor nem envio automático de mensagens.
- Não habilitar Open Finance sem integração real autorizada.
- A homologação não habilita Open Finance nem envio automático de mensagens de cobrança.
- Não alterar variáveis, migrações, domínios ou configurações de Production.
- O alerta nativo do Supabase para proteção contra senhas vazadas não autoriza, por si só, upgrade de plano. O projeto mantém verificação própria via Have I Been Pwned com k-anonymity; validar sua cobertura por testes antes de alterar a arquitetura.
- Avisos de índices não utilizados não justificam remoção sem análise de carga e planos de consulta.

## Critério de encerramento

O fechamento técnico-documental exige: (a) CI aprovada da correção da prévia da primeira cobrança; (b) implementação e teste de um fluxo de exclusão/anonimização compatível com obrigações e registros que devam ser preservados, com critérios de retenção reais; (c) DPAs, suboperadores, regiões e salvaguardas de transferência confirmados para Supabase, Vercel, Resend e Asaas; e (d) revisão/versionamento dos documentos públicos e novo aceite quando materialmente necessário. Os testes que o responsável já confirmou e o enquadramento municipal não são pendências desta rodada. Production permanece intocada. Os testes que o responsável já confirmou e o enquadramento municipal não são pendências desta rodada. Production permanece intocada.
