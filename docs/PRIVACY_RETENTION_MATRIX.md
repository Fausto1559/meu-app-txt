# Matriz de retenção e exclusão — Copiloto Financeiro

**Versão de trabalho: 18/12/2026 — homologação P127.**  
**Status: inventário técnico preenchido; bases legais, prazos e contratos externos ainda exigem aprovação jurídica/contábil.**

Esta matriz descreve o comportamento observado no código e no Supabase de homologação. Ela não constitui parecer jurídico e não cria prazos presumidos. A LGPD admite conservação nas hipóteses do art. 16, mas a hipótese aplicável, a finalidade, o conjunto mínimo de campos e o prazo precisam ser definidos por categoria e pelo controlador.

## 1. Dados no Supabase — decisão técnica por categoria

| Categoria | Dados / local | Ao excluir a conta | Situação / decisão de retenção |
|---|---|---|---|
| Identidade e acesso | auth.users, sessões e perfil Auth | Revoga sessões de refresh globalmente e exclui o usuário Auth | Exclusão implementada. JWT de acesso já emitido pode permanecer válido até expirar; o bucket privado valida também a existência atual do Auth user. |
| Dados financeiros operacionais | Tabelas com FK user_id ON DELETE CASCADE (clientes, vendas, despesas, recebíveis, extratos e operações do P.E.R.) | Removidos pela cascata do banco | Exclusão implementada para a conta titular. Exportação antes da exclusão é recomendável quando o titular precisar de cópia. |
| Comprovantes privados | evidence_files e bucket copiloto-evidencias | Inventaria linhas e objetos na pasta UUID, remove em lotes e confirma pasta vazia | Remoção implementada; qualquer erro mantém/coloca a solicitação em revisão. Bucket é privado. |
| Pagamentos | payments.user_id ON DELETE SET NULL; IDs do provedor, provider_customer_id, external_reference, invoice_url, valor, datas e metadados | Mantém o registro para conciliação; remove apenas o vínculo user_id | Pseudonimização parcial. A necessidade e prazo de cada campo, inclusive os dados que ainda permitam associação via Asaas, precisam de validação formal. |
| Assinaturas | subscriptions.user_id ON DELETE SET NULL; provider_subscription_id, provider_customer_id e metadados | Mantém evidência mínima. Remove metadata.externalReference somente quando igual ao UUID Auth excluído | Pseudonimização parcial. Demais metadados de evento/conciliação são preservados; avaliar risco de associação indireta e prazo. |
| Aceites de contrato | contract_acceptances.user_id ON DELETE SET NULL | Preserva evidência de versão/aceite sem user_id | Retenção contratual a validar: conteúdo mínimo, finalidade, base legal, acesso e prazo. |
| Auditoria administrativa | admin_audit_logs.admin_user_id ON DELETE SET NULL; resource_id textual | admin_user_id é nulificado pela FK; o fluxo zera resource_id quando corresponde exatamente ao UUID excluído | Evento é preservado. action, result, request_id e data podem continuar permitindo associação contextual; não declarar anonimização completa. |
| Auditoria financeira | financial_audit_events.actor_user_id ON DELETE SET NULL; user_id ON DELETE CASCADE | Eventos próprios vinculados à conta podem ser removidos em cascata; referências do ator em eventos mantidos de terceiros ficam sem UUID | Avaliar finalidade de cada evento sobrevivente e a retenção necessária para integridade/auditoria. |
| Ajustes/autorizações | receivable_adjustments.approved_by ON DELETE SET NULL; user_id ON DELETE CASCADE | Remove dados operacionais próprios; remove referência de aprovador nos registros sobreviventes | Retenção e responsabilidade precisam ser definidas por finalidade. |
| Solicitação de exclusão | privacy_deletion_requests.user_id ON DELETE SET NULL | Mantém o protocolo e seu estado sem vínculo Auth direto | Preservar evidência mínima da execução/pendência; prazo de retenção ainda não aprovado. |

## 2. Registros do provedor e dados fora do Supabase

| Ambiente | Dados potencialmente mantidos | O que o fluxo da aplicação faz | Ação ainda necessária |
|---|---|---|---|
| Asaas | Cliente, cobrança, assinatura, IDs externos, documentos e registros regulatórios | Não cancela nem apaga dados no Asaas por consequência da exclusão local | Obter DPA/termos efetivamente aceitos, lista de suboperadores/regiões e processo contratual de atendimento de eliminação/retificação; decidir retenção por obrigação. |
| Resend / Supabase Auth | Destinatário do e-mail, conteúdo do magic link e logs | O app solicita OTP via Supabase Auth; não executa uma exclusão remota no Resend | Confirmar SMTP ativo, DPA aplicável, retenção e processo de exclusão com os fornecedores. |
| Vercel | Logs de execução/build e metadados de deployments | Exclusão de usuário não apaga logs e artefatos do provedor | Verificar retenção efetiva por plano/contrato, direitos de acesso e solicitação de eliminação quando aplicável. |
| Backups, logs e telemetria | Cópias e registros técnicos dos operadores | Não há rotina própria que apague backups/telemetria de todos os fornecedores | Identificar ciclos reais de backup/log por contrato e documentar exceções e expiração. |

## 3. Estado técnico observado em homologação em 18/12/2026

- 4 usuários Auth preservados; nenhuma conta foi excluída em teste real.
- 1 assinatura active e 1 pagamento pending; o endpoint bloqueia exclusão quando identifica assinatura/cobrança ainda aberta.
- Bucket copiloto-evidencias: privado e com 0 objetos no momento da consulta.
- admin_audit_logs: 821 eventos; 812 resource_id e 811 admin_user_id coincidem com UUIDs Auth existentes. admin_user_id tem FK ON DELETE SET NULL; resource_id é removido seletivamente na exclusão da conta.
- subscriptions.metadata.externalReference: 3 valores coincidem com UUIDs Auth existentes. O fluxo elimina apenas esse campo quando igual ao titular que solicitou exclusão, preservando outros metadados.
- Não foi identificada correspondência de UUID Auth em payments.external_reference nem em payments.metadata.
- 0 solicitações de exclusão registradas na tabela no momento da consulta.
- Migração Storage protege leitura/inserção/remoção contra token de acesso antigo após a exclusão do usuário, consultando se o Auth user ainda existe.

## 4. Prazos e encerramento

**Não atribuir prazo numérico universal a todas as categorias.** Antes de publicar a Política de Privacidade definitiva, a revisão jurídica/contábil deve aprovar, para cada categoria:

1. Finalidade e hipótese legal de conservação.
2. Campos estritamente necessários — eliminando identificadores desnecessários.
3. Prazo inicial e evento que inicia a contagem (pagamento, fim de contrato, encerramento de disputa, fim da obrigação).
4. Acesso restrito, registro de consultas e eventual bloqueio/anonimização.
5. Expurgo no banco principal e procedimento documentado para backups, logs e fornecedores externos.
6. Fluxo de atendimento de pedidos de titulares em Asaas, Resend, Supabase e Vercel.

**Critério de conclusão:** exclusão Auth, dados operacionais e Storage confirmados; referências diretas removidas; dados preservados listados por campo, com base legal e prazo aprovados; subprocessadores/transferências e procedimentos de backups documentados; teste destrutivo isolado com conta descartável aprovado.

Até cumprir todos os pontos, comunicar o resultado como **exclusão técnica da conta com retenções específicas sob revisão**, nunca como anonimização ou conformidade integral já concluída.
