# Fechamento técnico e documental — Copiloto Financeiro

**Atualização: 18/12/2026 — homologação P127**

Este checklist registra o estado técnico e documental comprovado. Não reabre testes que o responsável já confirmou e não transforma ausência de prova em falha presumida.

## 1. Checkout — primeira cobrança antes do aceite

**Implementado e validado por CI/deploy.**

- Regra compartilhada: `api/_lib/billingDate.ts`.
- Prévia autenticada e somente de leitura em `GET /api/billing/status?resource=checkout-preview`.
- O modal mostra a data prevista antes da confirmação e envia `expectedFirstChargeDate`.
- O servidor recalcula e compara a data antes de criar a assinatura; se mudou, responde conflito e exige nova conferência.
- Testes unitários da regra compartilhada adicionados.
- CI `Homologation audit and build` do commit `ac70632ea8ba748bed89689120001ee33682ffa0`: **success**.
- Deployment Vercel Preview `dpl_2RUweqBSprqDdqVV7unpZiMWjgNK`: **READY**, alias de homologação `sandbox-hook.copilotofinanc.app.br`.
- Não foi realizada compra real nem criada cobrança artificial.

## 2. Retenção — evidência encontrada e lacuna real

### Dados sob controle da aplicação

- Supabase homologação: 44 tabelas públicas, todas com RLS habilitado.
- Não há extensão `pg_cron` nem rotina de expurgo agendada identificada.
- Não foi localizado fluxo de exclusão de conta no frontend/API.
- A maioria das referências de dados por usuário usa `ON DELETE CASCADE` para `auth.users`, mas `financial_audit_events.actor_user_id` e `receivable_adjustments.approved_by` usam `NO ACTION`; essas referências precisam de regra explícita de preservação/anonimização antes de implementar exclusão.
- Não há política operacional implantada que garanta prazo de exclusão dos dados próprios do app. Por isso, não publicar prazo de 30/60/90 dias para o banco principal como se já fosse cumprido.

### Retenção declarada pelos fornecedores (planos e documentos consultados em 18/12/2026)

- **Supabase Free:** não oferece backups automáticos diários; a documentação orienta exportação manual. O Auth Audit Log do Free tem retenção de 24 horas. A região primária do projeto homologação é `sa-east-1` (São Paulo). O DPA informa que banco e backups da região selecionada ficam nessa região, mas logs, telemetria, suporte e dados operacionais podem ser processados em outros locais.
- **Vercel Hobby:** runtime logs retidos por 1 hora; build logs são retidos por deployment. Isso não é prazo de retenção dos registros financeiros no banco.
- **Resend Free:** e-mails e logs por 30 dias enquanto a conta está ativa; após término da conta, o DPA informa exclusão dos dados restantes em até 90 dias. Dados são armazenados nos EUA, incluindo conteúdo, metadados e logs.
- **Asaas:** o acordo público de processamento prevê eliminação quando a finalidade termina, ressalvadas obrigações legais/regulatórias; não publica prazo numérico geral. A política informa que alguns dados podem ser transferidos e tratados fora do Brasil, sem identificar todos os países no texto consultado.

**Conclusão:** os prazos de retenção de logs dos fornecedores estão identificados; a retenção e exclusão do banco principal do Copiloto ainda não estão operacionalizadas. Encerrar este item exige fluxo de solicitação, tratamento de referências de auditoria, política de retenção por categoria, testes e rotina comprovável. Uma migração/alteração de chaves estrangeiras no banco exige autorização explícita e deve ocorrer somente em homologação.

## 3. Operadores e transferências internacionais — evidência e incompatibilidades

- **Supabase:** região primária `sa-east-1` (São Paulo); DPA informa que logs de sistema, telemetria, suporte e suboperadores podem ser tratados em outros locais. Supabase Pte. Ltd. (Singapura) é indicado como principal processador contratual e Supabase, Inc. (EUA) presta suporte/operações quando necessário.
- **Vercel:** Functions do deployment consultado executam em `iad1` (Ashburn, EUA). O projeto está no plano Hobby. Os Termos do Hobby limitam o uso a fins pessoais/não comerciais; o DPA de processamento de dados da Vercel declara aplicação a clientes Pro e Enterprise, não ao Hobby. Como o Copiloto é um produto de assinatura comercial, este é um impedimento de contratação/uso a resolver antes do lançamento comercial: mudar para plano com contrato aplicável ou migrar a hospedagem. Nenhuma alteração de plano foi feita.
- **Resend:** dados armazenados nos EUA; inclui endereço de e-mail, conteúdo da mensagem e logs. DPA público tem cláusulas-padrão europeias, mas Resend informa que não assina cláusulas-padrão brasileiras da ANPD nem aditivos específicos do Brasil. Não presumir que cláusulas europeias, por si sós, resolvem o mecanismo exigido pela LGPD brasileira.
- **Asaas:** acordo público de processamento prevê que eventual transferência internacional deve observar a LGPD e regras vinculantes da ANPD; política admite tratamento fora do Brasil. O texto público consultado não informa a lista completa de países/suboperadores nem comprova, isoladamente, o mecanismo aplicável ao contrato específico da conta do Copiloto.
- **ANPD:** Resolução CD/ANPD nº 19/2024 aprovou cláusulas-padrão brasileiras e determinou prazo de 12 meses para incorporação quando esse mecanismo é usado. A ANPD informa que, até o material oficial consultado, não reconheceu cláusulas-padrão equivalentes de outros países.

**Conclusão:** destinos e retenções parciais estão documentados, mas não está comprovado mecanismo válido de transferência internacional para cada fluxo e cada contrato efetivamente aceito. Não declarar conformidade integral. Para encerrar: verificar/obter os DPAs efetivamente aceitos nas contas, identificar suboperadores/regiões atuais e assegurar mecanismo do art. 33 LGPD aplicável a cada fluxo; resolver a incompatibilidade do Vercel Hobby com uso comercial.

## 4. Documentos públicos

- Termos e Política ainda contêm avisos internos de homologação/revisão.
- Não retirar esses avisos nem declarar documentos finais enquanto a retenção do banco principal, o mecanismo de transferência e a adequação contratual da hospedagem não estiverem resolvidos.
- Depois de resolvidos os itens 2 e 3, publicar nova versão dos Termos/Política com inventário, bases legais, destinatários, países, mecanismos de transferência e critérios de retenção reais; registrar nova versão e solicitar novo aceite quando houver alteração material.

## 5. Itens não reabrir sem evidência nova

- Recebimento de e-mail mágico e acesso por e-mail/Google: o responsável informou que já realizou e confirmou esses testes.
- Canais de contato e suporte: o responsável informou que já realizou esses testes.
- Segunda conta real: o responsável informou que já realizou o teste independente. Não repetir por mera ausência de registro nesta checklist.
- Webhook Asaas: há histórico de eventos processados; não criar cobrança artificial nem solicitar reentrega sem necessidade técnica demonstrada.
- Enquadramento municipal: fora do escopo desta rodada, conforme decisão do responsável.

## 6. Controles preservados

- Produção permanece fora do escopo desta homologação.
- Não criar cobranças ou pagamentos artificiais.
- Não implementar provedor externo de cobrança para clientes dos empreendedores nem envio automático de mensagens.
- Não habilitar Open Finance sem integração real autorizada.
- Não alterar variáveis, migrações, domínios ou configurações de Production.
- Não fazer upgrade pago nem trocar fornecedor sem autorização.
- O alerta nativo do Supabase para proteção contra senhas vazadas não autoriza, por si só, upgrade de plano; o projeto mantém verificação própria via Have I Been Pwned com k-anonymity. Não confundir esse controle com retenção de dados.

## Critério de encerramento

1. Checkout: concluído por CI aprovada e deployment Preview READY.
2. Retenção do banco principal: fluxo de exclusão/anonimização e critérios implementados, testados e comprovados.
3. Transferências: mecanismos válidos da LGPD comprovados para Supabase, Vercel, Resend e Asaas, com contratos e suboperadores efetivos; hospedagem compatível com uso comercial.
4. Documentos: versões públicas revisadas e publicadas sem notas internas, com novo aceite quando materialmente necessário.

Não declarar o projeto legal/documentalmente encerrado antes de cumprir os itens 2 e 3. Production permanece intocada.
