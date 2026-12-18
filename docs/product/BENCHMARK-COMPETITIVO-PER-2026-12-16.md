# Benchmark competitivo — Copiloto Financeiro / P.E.R.

**Última conferência de fontes públicas:** 18/12/2026  
**Escopo:** MEIs, autônomos, prestadores de serviços e pequenos comércios que recebem por Pix e cartão. A auditoria compara capacidades públicas dos produtos, sem reproduzir código, marca ou interface proprietária.

## Critério de classificação

Uma capacidade é **incorporada** quando há componente acessível, fluxo de dados e operação correspondente no código e nos testes. **Parcial/manual** significa que existe uma etapa operacional, mas falta a integração/automação do concorrente. **Fora do escopo** significa decisão de produto, e não defeito pendente. Previsão, alerta, divergência e suspeita nunca são apresentados como dinheiro recebido ou recuperado.

## Matriz comparativa atualizada

| Capacidade observada no mercado | Referência oficial consultada | Situação no Copiloto Financeiro | Evidência / limite explícito |
|---|---|---|---|
| Contas a pagar e receber, alertas e visão do caixa | [Conta Azul — gestão financeira](https://contaazul.com/funcionalidades/gestao-financeira/) | **Incorporada** | FinancialRadarPanel, recebíveis, despesas, vencimentos, pagamentos parciais e projeção. A previsão considera lançamentos e vencimentos informados; não inventa saldo bancário. |
| Integração bancária diária e conciliação automática | [Conta Azul — conciliação](https://contaazul.com/funcionalidades/conciliacao-bancaria/); [Nibo — conciliação](https://ajuda.nibo.com.br/pt-BR/articles/6884846-conciliacao-bancaria) | **Parcial/manual — decisão de escopo** | Importação CSV/OFX, identificação por referência, sugestões, revisão e confirmação pelo usuário. Não há conexão bancária/Open Finance ativa nesta versão, nem baixa automática baseada em integração externa. |
| Relatórios de fluxo de caixa, DRE, posição e análise | [Conta Azul — relatórios](https://contaazul.com/funcionalidades/relatorios/); [Conta Azul — relatórios financeiros disponíveis](https://ajuda.contaazul.com/hc/pt-br/articles/44910700561933-Lan%C3%A7amentos-financeiros-quais-relat%C3%B3rios-existem); [Granatum — fluxo de caixa](https://www.granatum.com.br/financeiro/funcionalidades/relatorio-fluxo-de-caixa) | **Parcial/incorporada no núcleo** | Visões diária, semanal e mensal, filtros e exportação CSV/impressão/PDF. O produto mantém a distinção previsto × confirmado. Relatórios por regime de competência e DRE contábil não são anunciados como equivalentes ao ERP concorrente. |
| Lembretes e régua de cobrança multicanal | [Conta Azul — gestão financeira](https://contaazul.com/funcionalidades/gestao-financeira/); [Asaas — régua automatizada](https://www.asaas.com/regua-de-cobranca) | **Parcial/manual — decisão de escopo** | Promessas, agenda, prévia da mensagem e controle do próximo passo. Não dispara WhatsApp, e-mail, SMS, robô de voz ou Correios automaticamente. Agendamento não é contado como mensagem enviada nem como pagamento. |
| Fiado e limites por cliente/negócio | Gestão de recebíveis e limites de crédito em produtos financeiros | **Incorporada** | Limite individual e global, alertas percentuais, exceção justificada, parcelas e baixa parcial; testes de idempotência e de bloqueio por limite. |
| Auditoria de taxa de adquirente por operação | Gestão de recebíveis de cartão e conciliação financeira | **Incorporada no escopo definido** | CSV da adquirente + contrato e vigência por modalidade/parcelas; bruto − taxa efetiva = líquido; cálculo da taxa efetiva e diferença contratual. Sem contrato correspondente, o resultado é “contrato ausente”, não excesso presumido. |
| Detector de perdas e despesas suspeitas | Controles gerenciais e relatórios financeiros | **Incorporada com revisão humana** | Sete grupos de sinais: inadimplência, descontos, taxas, tarifas, juros, recorrências e possíveis duplicidades. Cada sinal pede revisão documental; não registra economia ou recuperação automaticamente. |
| Ações com responsável, prazo, próximo passo e evidência | Gestão de tarefas e trilha de auditoria | **Incorporada** | P.E.R. transforma ocorrência em ação acompanhável; rótulo de responsável não concede acesso. Resultados financeiros exigem comprovante vinculado. |
| Relatórios diários, semanais e mensais e exportação | [Conta Azul — relatórios financeiros](https://ajuda.contaazul.com/hc/pt-br/articles/28270437559437-Relat%C3%B3rios-financeiros-quais-s%C3%A3o-os-relat%C3%B3rios-de-fluxo-de-caixa); [Granatum — relatórios gerenciais](https://www.granatum.com.br/financeiro/relatorios) | **Incorporada no recorte P.E.R.** | ReportsSection e financeUtils: períodos, filtros, CSV e impressão/Salvar PDF. Não se apresenta como DRE/ERP completo. |

## Onde o Copiloto já compete — e onde não promete equivalência

**Capacidades incorporadas e testadas:** organização de contas e recebíveis; projeção com base nos dados cadastrados; fiado com limites e alertas; importação de extratos bancários e de adquirentes; conciliação assistida por referência; auditoria de taxa por transação; sete detectores; ações P.E.R. com trilha e evidências; relatórios e exportação.

**Diferenças deliberadas em relação aos concorrentes:**

1. **Sem Open Finance ou conexão bancária automática nesta versão.** Conta Azul e Nibo divulgam importação diária/conciliação automatizada quando a conta bancária está conectada. O Copiloto mantém CSV/OFX e confirmação do usuário, sem afirmar que uma integração inexistente está pronta.
2. **Sem envio automático multicanal.** Conta Azul e Asaas divulgam lembretes/réguas automatizados; o Copiloto mantém preparação, agenda e confirmação manual, sem custo por mensagem, provedor ou envio não autorizado.
3. **Sem ERP generalista.** Estoque, emissão fiscal, compras, DRE contábil e gestão completa por centro de custo não são o núcleo do P.E.R. A proposta é recuperar e acompanhar perdas financeiras verificáveis.
4. **Sem valor recuperado presumido.** Diferença de taxa, atraso, tarifa ou duplicidade é oportunidade de revisão. “Recuperado”, “economia confirmada” ou “perda evitada” só aparecem com resultado e evidência apropriada.

## Prioridades coerentes para evolução — não bloqueiam a homologação atual

| Prioridade | Evolução possível | Condição para implementação |
|---|---|---|
| 1 | Regras locais configuráveis para sugerir conciliações recorrentes | Continuar exigindo confirmação do usuário; não baixar pagamentos automaticamente. |
| 2 | Relatório gerencial por competência, além da visão de caixa | Só classificar competência quando o dado de competência for informado e testado. |
| 3 | Mais modelos de mensagens e lembretes manuais | Continuar sem envio automático ou provedor externo de mensagens. |
| 4 | Mais layouts de CSV/OFX e variações de adquirentes | Incorporar apenas layouts testados com fixtures adversariais e sem alterar os valores originais. |

## Decisões de produto

- **Diferencial mantido:** Monitorar → Recuperar → Agir Agora, com cada ação rastreável e evidência.
- **Sem Open Finance fictício:** CSV/OFX e conciliação manual não equivalem a integração bancária automática.
- **Sem cobrança ou mensagem fictícia:** agendamento não comprova envio; cobrança criada não comprova recebimento.
- **Sem recuperação presumida:** alerta/diferença não é dinheiro recuperado.
- **Fora do núcleo desta homologação:** estoque, ERP de vendas, emissão fiscal/tributária e automações bancárias/multicanais pagas.

## Evidência técnica no repositório

- Radar e sete detectores: `api/_lib/financialRadar.ts` e `api/_lib/financialRadar.test.ts`.
- Fiado e recuperação: `src/components/FiadoRecoveryPanel.tsx`, `api/_lib/financeRecovery.ts` e respectivos testes.
- Importação e conciliação bancária: `src/utils/bankStatementParser.ts`, `src/utils/bankCardReconciliation.ts`, `FinancialRadarPanel.tsx`.
- Auditoria de taxas de cartão: `src/utils/cardStatementParser.ts`, `card_machine_contract_rates`, `card_statement_operations`.
- Ações e resultados: `per_actions`, `per_occurrence_results`, evidência privada e testes de API.
- Pacote extremo: `docs/testing/stress/`, `src/utils/*stress.test.ts`.
- Jornada de navegador na homologação: `tests/e2e/homologation-browser-audit.mjs`.

## Como validar uma operação real mais adiante

- Importar CSV/OFX bancário anonimizado, revisar e conciliar uma linha real controlada.
- Importar CSV anonimizado da adquirente e comparar as operações com o contrato vigente, conferindo bruto − taxa retida = líquido.
- Cadastrar recebível/despesa de teste em conta de homologação e conferir pagamento parcial/reversão somente com evidência.
- Conferir que totais de recuperado/economia/perda evitada permanecem zerados enquanto não houver comprovante vinculado.
