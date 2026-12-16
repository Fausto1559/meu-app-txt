# Benchmark competitivo — Copiloto Financeiro / P.E.R.

**Data da conferência:** 16/12/2026  
**Escopo:** adaptação de capacidades úteis para MEIs, autônomos, prestadores de serviços e pequenos comércios que recebem por Pix e cartão. Não reproduzimos código, marca ou interface proprietária de concorrentes.

## Critério

Uma capacidade só é considerada incorporada quando existe componente acessível, fluxo de dados e operação correspondente no código. “Previsto”, alerta ou suspeita nunca é apresentado como recebimento, economia ou perda evitada comprovados.

## Matriz de capacidades

| Capacidade de mercado | Referência consultada | Situação no Copiloto Financeiro | Evidência no produto |
|---|---|---|---|
| Visão de caixa previsto versus realizado | [Conta Azul — previsto x realizado](https://ajuda.contaazul.com/hc/pt-br/articles/45430656970381-Relat%C3%B3rios-financeiros-como-os-valores-previstos-e-realizados-s%C3%A3o-calculados-no-Fluxo-de-caixa-mensal); [Nibo — gestão financeira](https://ajuda.nibo.com.br/pt-BR/articles/9819394-conhecendo-a-gestao-financeira) | **Incorporada com escopo transparente:** previsão móvel de 30 dias a partir de saldos em aberto e vencimentos cadastrados; realizado permanece baseado em pagamentos/recebimentos confirmados. Não calcula saldo bancário sem saldo inicial. | FinancialRadarPanel, cashFlowProjection.ts, ReportsSection.tsx |
| Contas a receber, contas a pagar e acompanhamento de vencidos | [Nibo — resumo e posições financeiras](https://ajuda.nibo.com.br/pt-BR/articles/7026258-como-usar-a-tela-resumo) | **Incorporada:** recebíveis, despesas, valores pendentes, vencimentos, pagamentos parciais e reversões auditadas. | FinancialRadarPanel.tsx, FiadoRecoveryPanel.tsx, api/_lib/financialRadar.ts, api/_lib/financeRecovery.ts |
| Importação e conciliação bancária | [Nibo — conciliação](https://ajuda.nibo.com.br/pt-BR/articles/6884846-conciliacao-bancaria) | **Parcial / manual:** importação CSV e OFX, revisão e conciliação assistida pelo usuário. Não há conexão automática/Open Finance ativa nesta trilha. | bankStatementParser.ts, FinancialRadarPanel.tsx, ação finance_reconcile_bank_statement_line |
| Regras e automação de conciliação bancária | [Nibo — regras de conciliação](https://ajuda.nibo.com.br/pt-BR/articles/17229923-como-usar-as-regras-de-conciliacao-no-nibo-gestao-financeira) | **Não incorporada nesta etapa:** requer regras configuráveis e validação com arquivos reais de diferentes bancos; importação manual não deve ser chamada de automação. | Pendência futura delimitada |
| Régua de cobrança multicanal | [Asaas — régua de cobrança](https://www.asaas.com/regua-de-cobranca) | **Parcial / manual:** lembretes podem ser preparados/agendados e o envio manual confirmado pelo usuário. Nenhum WhatsApp, SMS, e-mail ou ligação é disparado automaticamente pelo Copiloto nesta versão. | FinancialRadarPanel.tsx, payment_promises, collection_schedules |
| Controle de fiado e limites de crédito | Padrão de gestão de recebíveis/contatos e limites de clientes | **Incorporada:** limite global e individual, alerta percentual, política de exceção justificada, parcelas e baixa parcial. | FiadoRecoveryPanel.tsx, financeRecovery.ts |
| Auditoria de taxas de cartão por transação | Gestão de recebíveis de cartões e conciliação financeira | **Incorporada:** CSV da adquirente, taxa contratada com vigência e comparação por operação real. Sem contrato correspondente, não presume excesso; diferença não é classificada como recuperada sem restituição comprovada. | cardStatementParser.ts, FinancialRadarPanel.tsx, card_machine_contract_rates, card_statement_operations |
| Detector de perdas e despesas suspeitas | Controles de análise financeira/relatórios | **Incorporada com cautela:** sete grupos de sinais; recorrência, tarifas, juros e possível duplicidade exigem revisão documental e não são automaticamente chamados de desperdício. | detectFinancialLeaks() em api/_lib/financialRadar.ts |
| Ações com responsável, prazo e evidência | Gestão de tarefas e trilha de auditoria | **Incorporada:** cria ação a partir de sinais, registra responsável indicado sem conceder acesso, prazo, próximo passo e resultado com comprovante vinculado. | FinancialRadarPanel.tsx, per_actions, per_occurrence_results |
| Relatórios e exportação | [Conta Azul — relatórios financeiros](https://ajuda.contaazul.com/hc/pt-br/articles/28270437559437-Relat%C3%B3rios-financeiros-quais-s%C3%A3o-os-relat%C3%B3rios-de-fluxo-de-caixa) | **Incorporada:** visão diária, semanal e mensal, filtros, CSV e impressão/Salvar PDF. | ReportsSection.tsx, financeUtils.ts |

## Decisões de produto

1. **Diferencial mantido:** o P.E.R. reúne monitoramento, recuperação e ação com evidência em um fluxo único — em vez de tentar replicar um ERP generalista.
2. **Sem Open Finance fictício:** importar CSV/OFX e conciliar manualmente não equivale a uma integração bancária automática.
3. **Sem cobrança fictícia:** uma promessa ou agendamento não significa que a mensagem foi enviada nem que o cliente pagou. O envio automático multicanal exige integração real, autorização, custos e testes próprios.
4. **Sem recuperação presumida:** saldo vencido, diferença de taxa, tarifa, juros ou duplicidade são sinais para revisar. Só entra em “recuperado”, “economia confirmada” ou “perda evitada” quando o fluxo de resultado e a evidência forem validados.
5. **Fora do núcleo P.E.R. nesta etapa:** estoque, ERP de vendas, emissão fiscal/tributária e automações bancárias pagas. Podem ser avaliados separadamente sem comprometer o foco nem prometer integrações inexistentes.

## Como validar com dados reais

- Importar CSV/OFX bancário anonimizado, revisar as linhas e conciliar uma linha que corresponda a um lançamento real controlado.
- Importar CSV anonimizado de adquirente e comparar operações com o contrato vigente, conferindo bruto − taxa retida = líquido.
- Cadastrar recebível e despesa reais de teste no próprio ambiente de homologação, validar os 30 dias e conferir pagamento parcial/reversão apenas com autorização e evidência apropriada.
- Confirmar que as métricas de resultado comprovado continuam em zero enquanto não houver comprovante vinculado.

