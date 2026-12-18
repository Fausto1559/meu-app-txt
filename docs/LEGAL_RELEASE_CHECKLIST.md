# Fechamento técnico e documental — Copiloto Financeiro

**Atualização: 18/12/2026 — homologação P127; complemento técnico após implementação da exclusão**

Este checklist registra o estado técnico e documental comprovado. Não reabre testes que o responsável já confirmou e não transforma ausência de prova em falha presumida.

## 1. Checkout — primeira cobrança antes do aceite

**Implementado e validado por CI/deploy.**

- Regra compartilhada: `api/_lib/billingDate.ts`.
- Prévia autenticada e somente de leitura em `GET /api/billing/status?resource=checkout-preview`.
- O modal mostra a data prevista antes da confirmação e envia `expectedFirstChargeDate`.
- O servidor recalcula e compara a data antes de criar a assinatura; se mudou, responde conflito e exige nova conferência.
- Testes unitários da regra compartilhada adicionados.
- CI `Homologation audit and build`, run **1146** (ID `50397641765`), commit `1c7fb9fd58ce74d45344fba72ae168c19775eba9`: **success**; 52 arquivos de teste e 392 testes aprovados, 27 verificações Playwright, validação PostgreSQL 17, TypeScript, build e `wrangler deploy --dry-run` concluídos.
- Deployment Vercel Preview `dpl_22Lszzf4132aLjJGGBF1xXJUgGQo`, associado ao mesmo commit: **READY**, alias de homologação `sandbox-hook.copilotofinanc.app.br`.
- Não foi realizada compra real nem criada cobrança artificial.

## 2. Retenção — evidência encontrada e lacuna real

### Dados sob controle da aplicação — atualização técnica de 18/12/2026

- Supabase homologação: 44 tabelas públicas, todas com RLS habilitado na auditoria anterior.
- Não há extensão `pg_cron` nem rotina de expurgo agendada identificada. A exclusão de conta é iniciada pelo titular e executada sob demanda; isso não equivale a uma política de expurgo automático por categoria.
- O fluxo de exclusão foi implementado em `POST /api/billing/status` e integrado à área Perfil.
- As referências de auditoria/cobrança que precisam sobreviver à exclusão foram alteradas para `ON DELETE SET NULL`: `financial_audit_events.actor_user_id`, `receivable_adjustments.approved_by`, `subscriptions.user_id`, `payments.user_id` e `contract_acceptances.user_id`. Dados operacionais associados à conta continuam sujeitos às regras de cascata próprias.
- **Limite identificado:** `SET NULL` remove apenas o `user_id` dessas linhas. `payments` ainda mantém `provider_payment_id`, `provider_customer_id`, `external_reference`, `invoice_url` e `metadata`; `subscriptions` mantém `provider_subscription_id`, `provider_customer_id` e `metadata`, e os pagamentos podem continuar ligados à assinatura por `subscription_id`. Esses campos podem permitir associação indireta ao cliente no Asaas. O estado atual é pseudonimização parcial, não anonimização completa. Não os apaguei porque isso poderia prejudicar conciliação/obrigações financeiras e não há base legal/categoria de retenção validada para cada campo.
- A política do bucket privado copiloto-evidencias exige que o UUID ainda exista em auth.users para leitura/inserção/remoção, bloqueando Storage a um JWT antigo após exclusão. Em 18/12/2026: 4 usuários Auth preservados, 1 assinatura ativa, 1 pagamento pendente, 0 objetos no bucket e 0 solicitações de exclusão registradas. Nenhuma exclusão real foi executada.
- A matriz por categoria está em docs/PRIVACY_RETENTION_MATRIX.md; prazos e bases legais específicos permanecem em validação.
- A tabela privacy_deletion_requests existe com RLS ativo. A policy nega todas as operações para `anon` e `authenticated`; esses papéis não têm privilégios SQL. `service_role` ficou limitado a SELECT, INSERT e UPDATE, sem DELETE, TRUNCATE, REFERENCES ou TRIGGER.
- Cinco migrações de privacidade/exclusão estão aplicadas na homologação. A migração `20261218213035_grant_admin_audit_resource_id_scrub` concede ao `service_role` UPDATE apenas na coluna `admin_audit_logs.resource_id`; não concede atualização geral da tabela nem de `action`, `result`, `admin_user_id` ou `created_at`. O arquivo SQL e o manifesto de homologação foram versionados para reproduzir a configuração no CI.
- A migração `20261218214729_require_active_auth_user_for_private_evidence_storage` adiciona `public.is_active_auth_user()` e exige que o UUID ainda exista em `auth.users` nas políticas de leitura, inserção e remoção do bucket privado `copiloto-evidencias`. Isso impede que um JWT de acesso já emitido e ainda não expirado mantenha acesso ao Storage após a exclusão do usuário. Uma validação PostgreSQL 17 descartável foi adicionada ao CI para testar leitura permitida antes da exclusão e leitura/upload negados depois da exclusão com a mesma claim JWT.
- O endpoint verifica assinaturas recorrentes e pagamentos avulsos antes de excluir. Se a consulta falhar, houver assinatura ativa/em processamento, cobrança pendente/vencida ou a revogação global de sessões falhar, a operação é bloqueada sem excluir a conta.
- Antes de excluir o usuário, o backend tenta revogar globalmente as sessões de atualização. Conforme a documentação do Supabase, JWTs de acesso já emitidos podem permanecer válidos até o vencimento; não declarar revogação instantânea de todos os access tokens.
- Testes automatizados específicos de exclusão: **22 cenários**, incluindo Storage privado, falha de limpeza, atualização restrita de admin_audit_logs.resource_id e remoção seletiva de subscriptions.metadata.externalReference preservando os demais metadados. A execução final disponível, run **1123** (ID `50381806617`), terminou com `success` no commit `ae61f4c68994ad1057e776be0d2037c9c0844379`. A suíte integral (51 arquivos/380 testes), typecheck, validação PostgreSQL descartável, contagem de Functions, migration guard, auditoria Playwright (27 verificações) e build passaram. Isso comprova testes automatizados, mas não substitui um teste destrutivo real com conta descartável.
- A varredura agregada encontrou 812 referências admin_audit_logs.resource_id e 811 referências admin_audit_logs.admin_user_id coincidentes com UUIDs de contas Auth existentes. admin_user_id tem FK ON DELETE SET NULL; resource_id é removido seletivamente pelo fluxo da conta excluída, preservando cada evento de auditoria. service_role só pode atualizar resource_id. Também foram encontrados 3 UUIDs em subscriptions.metadata.externalReference; o endpoint agora remove exclusivamente essa chave para a conta excluída e preserva as demais informações de conciliação. A varredura não encontrou correspondência UUID em payments.external_reference ou payments.metadata. Não houve anonimização em massa nem teste destrutivo real: os quatro usuários existentes foram preservados. A consulta agregada mostrou uma assinatura ativa e um pagamento pendente no projeto; não se criou cobrança nem se apagou conta. O inventário de `storage.objects` não retornou objetos.
- A exclusão ainda não deve ser descrita como anonimização completa dos dados de cobrança: identificadores e metadados do Asaas permanecem no banco para conciliação até que a matriz de retenção, necessidade e base legal seja formalmente aprovada.
- Não há rotina operacional implantada que garanta prazo de eliminação do banco principal, logs, backups ou dados mantidos em fornecedores externos. Por isso, não publicar prazo de 30/60/90 dias para esses dados como se já fosse cumprido.

### E-mail de autenticação — Supabase Auth e Resend

- O aplicativo aciona `supabase.auth.signInWithOtp`; ele não envia o magic link diretamente por uma biblioteca Resend. A integração esperada é Resend como SMTP personalizado em Supabase Authentication.
- As credenciais SMTP são configuradas no painel do projeto Supabase, fora do código e do repositório. As ferramentas de gestão disponíveis não expõem esse segredo nem confirmam o servidor SMTP atualmente salvo. Portanto, Resend **não foi removido do código**, mas a configuração SMTP ativa no painel ainda precisa de conferência visual para ser declarada confirmada hoje.
- A configuração Resend/Supabase usa host `smtp.resend.com`, porta 465 (ou 587 com TLS, conforme configuração suportada), usuário `resend` e a API key como senha SMTP. Não registrar nem compartilhar essa chave.
- O plano gratuito Resend informa 3.000 mensagens/mês, limite de 100/dia e retenção de dados por 30 dias; não é ilimitado. O serviço armazena dados nos EUA e informa que não assina cláusulas contratuais padrão específicas do Brasil/ANPD. A entrega de e-mail e a adequação da transferência internacional são questões distintas.
- Decisão operacional: manter Resend como provedor pretendido, sem migração ou contratação nova. Não substituir por SMTP próprio. A confirmação de SMTP efetivo e do mecanismo jurídico de transferência segue pendente.

### Retenção declarada pelos fornecedores (planos e documentos consultados em 18/12/2026)

- **Supabase Free:** não oferece backups automáticos diários; a documentação orienta exportação manual. O Auth Audit Log do Free tem retenção de 24 horas. A região primária do projeto homologação é `sa-east-1` (São Paulo). O DPA informa que banco e backups da região selecionada ficam nessa região, mas logs, telemetria, suporte e dados operacionais podem ser processados em outros locais.
- **Vercel Hobby:** runtime logs retidos por 1 hora; build logs são retidos por deployment. Isso não é prazo de retenção dos registros financeiros no banco.
- **Resend Free:** e-mails e logs por 30 dias enquanto a conta está ativa; após término da conta, o DPA informa exclusão dos dados restantes em até 90 dias. Dados são armazenados nos EUA, incluindo conteúdo, metadados e logs.
- **Asaas:** o acordo público de processamento prevê eliminação quando a finalidade termina, ressalvadas obrigações legais/regulatórias; não publica prazo numérico geral. A política informa que alguns dados podem ser transferidos e tratados fora do Brasil, sem identificar todos os países no texto consultado.

**Conclusão atualizada:** o fluxo técnico de exclusão sob demanda, o registro restrito da solicitação e as regras de preservação/anonimização das referências indicadas estão implementados na homologação. Permanecem pendentes o teste destrutivo controlado com conta descartável, o inventário de retenção por categoria, o processo para dados de terceiros e backups, e a definição jurídica dos prazos. Uma exclusão no Supabase não apaga automaticamente dados no Asaas, Resend, Vercel ou cópias externas.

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
- Enquadramento municipal: Valparaíso/SP identificado. A LC municipal nº 12/1999 prevê contribuinte do ISS como pessoa física ou jurídica (art. 64), define profissional autônomo (art. 67, II), exige inscrição antes do início (art. 103) e lista item 1.03 (hospedagem/processamento de dados e aplicativos) e 1.05 (licenciamento de software), ambos com regra geral de 3%. A isenção residencial do art. 98, III é restrita ao autônomo que trabalhe pessoalmente em casa sem anúncios/letreiros ou empregados, excluídos profissionais de nível universitário/técnico; o regime do art. 73 depende de trabalho pessoal. O DEM instituído pela Lei nº 2.562/2026 presume ciência no 10º dia corrido. A classificação SaaS/CPF, NFS-e e taxa do art. 116 aguardam resposta formal. Consulta preparada, ainda não protocolada. Não iniciar cobranças antes de confirmar o procedimento.

## 6. Controles preservados

- Produção permanece fora do escopo desta homologação.
- Não criar cobranças ou pagamentos artificiais.
- Não implementar provedor externo de cobrança para clientes dos empreendedores nem envio automático de mensagens.
- Não habilitar Open Finance sem integração real autorizada.
- Não alterar variáveis, migrações, domínios ou configurações de Production.
- Não fazer upgrade pago nem trocar fornecedor sem autorização.
- POC Cloudflare Workers versionado na homologação; wrangler@4.176.0 deploy --dry-run passou no CI 1146, mas nenhum Worker foi implantado. A Vercel continua sendo a plataforma ativa de Preview. O Hobby é contratualmente apenas pessoal/não comercial; Cloudflare Workers Free tem cotas (100 mil requests/dia, 10 ms CPU, 128 MB e 50 subrequests) e não resolve, por si só, transferências internacionais nem tratamento regional. A migração comercial ainda depende de DPA/termos e de teste isolado com hostname próprio.
- O alerta nativo do Supabase para proteção contra senhas vazadas não autoriza, por si só, upgrade de plano; o projeto mantém verificação própria via Have I Been Pwned com k-anonymity. Não confundir esse controle com retenção de dados.

## Critério de encerramento

1. Checkout: concluído por CI aprovada e deployment Preview READY.
2. Retenção do banco principal: fluxo técnico de exclusão sob demanda e testes automatizados concluídos; ainda exige teste destrutivo controlado com conta descartável, matriz de retenção aprovada, regras para backups/logs/fornecedores e validação jurídica. Não chamar o resultado atual de anonimização completa.
3. Transferências: mecanismos válidos da LGPD comprovados para Supabase, Vercel, Resend e Asaas, com contratos e suboperadores efetivos; hospedagem compatível com uso comercial.
4. Documentos: versões públicas revisadas e publicadas sem notas internas, com novo aceite quando materialmente necessário.
5. Valparaíso/SP: resposta protocolada sobre CPF, inscrição fiscal, item/alíquota ISS, regime, NFS-e, DEM e taxa de fiscalização.

Não declarar o projeto legal/documentalmente encerrado antes de cumprir os itens 2 e 3. Production permanece intocada.
