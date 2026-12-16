# Conciliação demonstrativa — Copiloto Financeiro

**ATENÇÃO: dados sintéticos/fictícios.** Nomes, datas, NSUs, valores e taxas foram criados exclusivamente para demonstrar os parsers existentes. Não são dados de clientes, não são extratos reais e não constituem prova de cobrança indevida ou valor recuperado.

## Arquivos

- `extrato_bancario_exemplo.csv`: cabeçalho alinhado ao parser bancário `parseBankStatementFile` (data, descrição, valor, tipo e referência).
- `operacoes_maquininha_exemplo.csv`: cabeçalho alinhado ao parser da adquirente `parseCardStatementCsv` (data, máquina, NSU, forma, parcelas, bruto, taxa retida em reais e líquido).
- `taxas_contratadas_exemplo.csv`: taxas ilustrativas para cruzar modalidade, quantidade de parcelas e vigência. Substituir pelos percentuais e tarifas do contrato real antes de auditar.
- `resultado_conciliacao_exemplo.csv`: conciliação calculada por operação/NSU.

## Método

1. Validar em cada venda: **valor bruto − taxa realmente retida = valor líquido**.
2. Calcular taxa esperada com a tabela contratual: **bruto × taxa contratada + tarifa fixa**, arredondado a centavos.
3. Calcular diferença de taxa: **taxa efetivamente retida − taxa esperada**. Resultado positivo é apenas indício para revisão, não valor recuperado.
4. Associar o líquido da adquirente ao crédito do banco pelo NSU/referência. Diferença bancária = crédito bancário − líquido da adquirente.
5. Não localizar crédito não significa que houve perda definitiva; investigar agenda, prazo de liquidação, antecipação, estorno ou lote.

## Resultado verificado da amostra

- 8 operações; total bruto de **R$ 5.000,00**.
- Taxas retidas: **R$ 153,80**. Taxas estimadas pela tabela fictícia: **R$ 146,50**.
- Excedente potencial de taxas: **R$ 7,30 em cinco operações**. Depende de confronto com contrato real, aditivos, plano, modalidade, prazo, antecipação e relatório de vendas.
- 6 créditos conciliados exatamente; 1 crédito com diferença de **R$ 1,00 a menor** (NSU-005); 1 crédito de **R$ 197,62 não localizado** (NSU-007).
- PIX de R$ 150,00 não tem NSU de cartão e tarifa de R$ 12,50 é débito bancário; ambos ficam fora da conciliação de vendas da maquininha.

## Limite sobre depósitos agrupados

Esta amostra tem créditos individuais por NSU para exercitar o fluxo. Quando a adquirente paga várias vendas em lote, **não** se deve equiparar um depósito a uma venda nem ratear por aproximação. É necessário relatório de liquidação com identificador do lote e a lista dos NSUs incluídos para reconciliar o lote bancário.

## Compatibilidade e limite de validação

O cabeçalho e exemplos foram alinhados aos parsers e testes já existentes em `src/utils/bankStatementParser.ts` e `src/utils/cardStatementParser.ts`. Isso valida a estrutura de exemplo; não equivale a teste de integração executado com arquivos reais de uma instituição bancária/adquirente.
