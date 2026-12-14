# Dicionário de migração financeira — Copiloto Financeiro

**Data da inspeção:** 12/12/2026  
**Ambiente examinado:** Supabase Homologação — `eerqeimqzkgdpvutjfhm`  
**Branch documental:** `homologacao/p127-correcao-definitiva-2026-12-09`  
**Estado:** proposta para revisão; nenhuma migração de dados executada.

## 1. Resultado que determina a estratégia

A inspeção somente leitura encontrou:

| Origem | Registros | Constatação |
|---|---:|---|
| financial_records | 3 linhas JSONB | 81 lançamentos |
| card_machines | 4 linhas JSONB | 24 configurações de maquininhas |
| per_user_settings | 2 linhas | campos de premissa atuais sem valores configurados |
| subscriptions | 3 | billing do SaaS |
| payments | 2 | pagamentos do billing do SaaS |
| billing_accounts | 4 | contas e períodos de acesso |
| billing_customers | 1 | cadastro de cobrança |
| webhook_events | 9 | eventos Asaas |
| admin_audit_logs | 446 | trilha administrativa |

**Todos os 81 lançamentos legados têm isDemo=true.** Não são comprovantes de operações comerciais reais. Não devem alimentar caixa, recebíveis, inadimplência, recuperação P.E.R. ou indicadores operacionais. A migração inicial deverá arquivá-los com o payload JSONB original e status `preserved_demo`, sem criar vendas, clientes, dívidas ou pagamentos reais.

Qualidade observada nos 81 lançamentos:
- 36 vendas, 21 registros a receber e 24 a pagar.
- 57 com status legado confirmado, 15 pendentes, 6 agendados e 3 atrasados.
- Todos têm id, título, entidade textual, data, hora, valor bruto, taxa, líquido e forma de pagamento.
- As datas estão no padrão ISO e os horários no padrão HH:mm.
- Nos 81 registros, bruto = taxa + líquido; nenhuma divergência de centavos foi encontrada.
- Há 26 nomes de entidade distintos. Nome não é chave de identidade: não criar clientes automaticamente nem deduplicar por nome.
- 33 referências a maquininhas foram encontradas e as 33 apontam para IDs presentes na lista da mesma conta.
- O campo installments aparece em 6 registros e é numérico. Não há dados suficientes para inventar parcelas individuais.

Nas 24 configurações de maquininhas, 8 têm connected=true e 16 connected=false. O booleano é apenas o estado armazenado na configuração; não comprova integração ativa, credenciais válidas, sincronização atual ou liquidação pelo adquirente.

## 2. Mapeamento de FinancialRecord

O JSONB de cada usuário contém registros com os campos abaixo. O payload integral deverá permanecer arquivado para comparação e reversão.

| Campo legado | Tipo legado | Destino conceitual | Regra de conversão |
|---|---|---|---|
| id | texto | legacy_record_id | Preservar literalmente; unicidade por usuário e tabela de origem. |
| type | vendas / receber / pagar | classificação de origem | Não equivale, sozinho, a venda liquidada, recebível ou despesa paga. |
| title | texto | descrição | Copiar sem reescrever; não inferir entidade. |
| entityName | texto | snapshot do pagador/fornecedor ou candidato a cliente | Não criar nem mesclar clientes apenas pelo nome. |
| grossAmount | número | valor comercial/valor devido/valor da despesa | Significado depende de type e exige análise de estado e origem. |
| feeAmount | número | taxa estimada ou observada | Não classificar como taxa efetivamente retida sem prova. |
| netAmount | número | líquido previsto ou recebido | Não classificar como caixa recebido sem confirmação independente. |
| date + time | texto | timestamp de origem | Interpretar como horário local de America/Sao_Paulo somente após validar a semântica original. |
| paymentMethod | enum textual | método de pagamento | Mapear os sete códigos conhecidos; preservar valor original em caso desconhecido. |
| status | confirmado / pendente / atrasado / agendado | estado legado | Não converter “confirmado” automaticamente em pagamento confirmado. |
| machineId | texto | payment_machines.legacy_machine_id | Vínculo só dentro do mesmo user_id; os 33 vínculos atuais têm correspondência. |
| installments | número opcional | installment_count candidato | Não gerar parcelas individuais sem cronograma e valores por parcela. |
| subcategory | texto | categoria/descrição auxiliar | Preservar como texto; taxonomia será revisada separadamente. |
| notes | texto opcional | observação | Preservar. |
| isDemo | booleano | marcador de demonstração | true deve permanecer fora da contabilidade operacional. |

### Regra obrigatória para o legado atual

Como os 81 lançamentos estão marcados como demonstração:
1. inserir cada payload original no arquivo de migração legado;
2. calcular SHA-256 sobre a representação canônica definida no processo de migração;
3. registrar origem, usuário, id legado, versão e estado `preserved_demo`;
4. não criar entidade operacional derivada;
5. manter financial_records sem alteração durante validação;
6. comparar contagens, hashes e payloads após qualquer teste;
7. somente um lote futuro de registros explicitamente classificados como reais poderá seguir para conversão — e isso exigirá nova regra de negócio, evidência e aprovação.

## 3. Mapeamento de CardMachine

| Campo legado | Destino proposto | Regra |
|---|---|---|
| id | legacy_machine_id | Preservar ID textual por usuário. |
| name | name | Copiar. |
| brand | brand | Copiar; não presumir integração oficial. |
| debitRate | debit_rate | Percentual; preservar escala original e documentar unidade. |
| creditSightRate | credit_sight_rate | Percentual; preservar escala original e documentar unidade. |
| creditInstallmentRate | credit_installment_rate | Percentual médio configurado; não tratar como taxa efetiva de uma venda. |
| pixRate | pix_rate | Percentual configurado. |
| settlementDays | settlement_days | Prazo previsto; não prova liquidação. |
| connected | legacy_connected_flag | Preservar como dado histórico, não como prova de conexão operacional. |
| lastSync | last_sync_raw | Preservar texto original até validar formato e semântica. |

As configurações poderão ser copiadas para a nova tabela relacional de máquinas depois de validar os campos e a escala das taxas. A tabela JSONB card_machines permanece preservada durante o período de compatibilidade.

## 4. Mapeamento de per_user_settings

A tabela já existe e tem RLS. Colunas encontradas:
- user_id
- fixed_monthly_costs
- contribution_per_sale
- created_at
- updated_at

Os dois registros existentes têm fixed_monthly_costs e contribution_per_sale nulos. A proposta é **adicionar** campos, sem recriar a tabela:
- fiado_global_limit NUMERIC(14,2) NULL;
- fiado_alert_threshold_percent NUMERIC(5,2) NULL;
- fiado_limit_policy: alert_only ou require_confirmation;
- business_timezone: America/Sao_Paulo por padrão;
- currency: BRL por padrão.

Nulo significa não configurado. Nunca preencher limite inexistente com zero. Limite individual fica no cadastro do cliente; limite global fica nas configurações do empreendedor.

## 5. Fronteira entre billing do SaaS e finanças do empreendedor

A tabela public.payments continua exclusiva do billing do Copiloto. Não renomear, reutilizar nem misturar com pagamentos dos recebíveis dos empreendedores.

| Conceito | Tabela de destino |
|---|---|
| Pagamento de assinatura do Copiloto | public.payments — existente |
| Pagamento recebido pelo negócio do usuário | receivable_payments — nova |
| Pagamento de despesa do negócio | expense_payments — nova |
| Assinatura | public.subscriptions — existente |
| Acesso/período grátis | public.billing_accounts — existente |
| Eventos Asaas | public.webhook_events — existente |

As estruturas de billing, os 30 dias de teste, os planos e a integração Asaas ficam fora da migração financeira e devem ser preservados.

## 6. Regras de conversão e reconciliação

- IDs UUID para entidades novas; IDs legados são preservados como texto.
- Chaves estrangeiras compostas por (user_id, id) para impedir relações entre usuários.
- Valores monetários NUMERIC(14,2), nunca ponto flutuante no banco.
- Não deduplicar clientes por nome.
- Não transformar promessa em pagamento.
- Não transformar agendamento em cobrança enviada.
- Abrir WhatsApp não significa envio ou entrega.
- Não transformar venda ou recebível em entrada de caixa.
- Pagamento parcial é uma linha própria; somente confirmado reduz saldo.
- Estorno reverte o efeito do pagamento sem apagá-lo.
- Baixa por incobrabilidade não é recuperação.
- Estimativa P.E.R. não é recuperação ou economia comprovada.
- Vendas e parcelas devem ser reconciliadas por soma transacional.
- Exposição do fiado considera recebíveis abertos, vencidos e parcialmente pagos.
- Limites individual e global são independentes e precisam de bloqueio transacional contra concorrência.
- Idempotência é obrigatória em importações e comandos críticos.
- Nenhum corte de fonte de verdade, escrita dupla ou desativação do JSONB durante a fase experimental.

## 7. Critérios de aceite antes de qualquer corte

1. Hashes e contagens da origem preservados.
2. Nenhum registro demonstrativo contado como operação real.
3. Zero vínculo cruzado entre usuários.
4. Soma de alocações de recebíveis = valor da venda.
5. Saldos reproduzíveis a partir de pagamentos e ajustes confirmados.
6. Estorno, baixa e renegociação sem dupla contagem.
7. Testes concorrentes para limites individual e global.
8. Reexecução idempotente sem duplicar registros.
9. Testes RLS com pelo menos dois usuários independentes.
10. Teste de restauração e plano de reversão aprovados.
11. Fluxo de assinatura/Asaas e período gratuito preservados.
12. Aprovação expressa antes de qualquer migration ou ativação.

## 8. Limitações ainda abertas

- A semântica de cada status legado precisa ser documentada no produto; os dados atuais não provam liquidação.
- Não há identidade confiável para transformar entityName em cadastro de cliente.
- Não há evidência de integração efetiva das maquininhas apenas pelo campo connected.
- O formato e a unidade exata dos percentuais de taxas precisam de confirmação com a interface/configuração.
- Não foi comprovado backup restaurável apenas com os checksums de leitura.
- Nenhum dado comercial real foi identificado nos 81 lançamentos examinados.

**Conclusão:** a migração atual é de preservação de dados demonstrativos e preparação da base relacional. Não há conversão de valores para o caixa real nesta etapa.
