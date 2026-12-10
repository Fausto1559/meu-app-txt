# TERMOS DE USO E CONDIÇÕES DA ASSINATURA — MINUTA INTERNA

**Versão:** 2026-12-10-draft-1  
**Estado:** MINUTA INCOMPLETA — NÃO PUBLICAR / NÃO USAR PARA CONTRATAÇÃO  
**Projeto:** Copiloto Financeiro — Homologação F2

> Este arquivo é uma base de trabalho. Não é contrato final nem parecer jurídico. Os campos identificados como pendentes devem ser preenchidos e revisados por responsável jurídico antes de qualquer oferta pública. O checkout deve permanecer bloqueado enquanto a variável de servidor `COPILOTO_PUBLIC_CONTRACTS_APPROVED` não estiver explicitamente definida como `true` após aprovação documental.

## 1. Identificação do fornecedor — PENDENTE

- Razão social: **[PREENCHER]**
- Nome fantasia: Copiloto Financeiro **[CONFIRMAR titularidade/uso]**
- CNPJ: **[PREENCHER]**
- Endereço físico completo: **[PREENCHER]**
- E-mail de atendimento e notificações: **[PREENCHER E TESTAR]**
- Canal de privacidade/encarregado: **[IDENTIFICAR RESPONSÁVEL E CONFIRMAR CANAL]**
- Foro e regras de solução de conflitos: **[REVISÃO JURÍDICA]**

## 2. Objeto e escopo do serviço

O Copiloto Financeiro é um software de organização e análise gerencial de lançamentos financeiros informados pelo usuário. A oferta efetiva de cada plano deve coincidir com a matriz de funcionalidades disponível no próprio aplicativo no momento da contratação.

A aplicação organiza vendas, contas a receber e contas a pagar, calcula indicadores a partir dos registros inseridos e disponibiliza ferramentas de simulação. O P.E.R. — Ponto de Equilíbrio e Recuperação — organiza a análise em Monitorar, Recuperar e Agir Agora. Suas estimativas dependem da qualidade, classificação e atualização dos dados fornecidos pelo usuário.

O serviço não deve ser descrito como instituição financeira, contador, consultor jurídico ou fornecedor de Open Finance. A contratação do gateway Asaas não equivale a autorização bancária para o Copiloto.

## 3. Planos e preços comerciais atuais

| Plano | Preço mensal |
|---|---:|
| Essencial Básico | R$ 19,90 |
| Copiloto Intermediário | R$ 29,90 |
| Copiloto PRO | R$ 39,90 |

Os nomes e valores acima correspondem às chaves de plano e valores encontrados no backend de homologação em 10/12/2026. Antes da publicação, confirmar se a oferta, a matriz de benefícios e os valores permanecem idênticos em todas as telas e no Asaas.

## 4. Período gratuito, cobrança e renovação

- O aplicativo e o backend atuais estabelecem período gratuito de até 30 dias contado da criação da conta, conforme a data registrada pelo serviço.
- A assinatura contratada é recorrente mensal.
- A primeira cobrança é programada para depois do período gratuito, se ainda estiver vigente, conforme a data de vencimento exibida no checkout.
- As formas de pagamento atualmente previstas no backend são Pix e boleto.
- A ativação do plano pago depende da confirmação do pagamento pelo Asaas.
- Valor, periodicidade, forma de pagamento, data prevista e plano escolhido precisam aparecer no resumo imediatamente anterior à confirmação.
- Qualquer alteração futura de preço ou condição deve ser comunicada e validada antes da renovação, conforme revisão jurídica.

**PENDENTE:** revisar com o jurídico a redação exata sobre a data do primeiro vencimento, renovação, reajuste, inadimplência, suspensão, tributos, nota fiscal e eventuais consequências de falha no pagamento.

## 5. Cancelamento e arrependimento

A interface prevê solicitação de cancelamento na área Perfil. A rota de backend consulta a assinatura vinculada à conta autenticada e solicita ao Asaas a interrupção da recorrência. O estado local é atualizado após confirmação do gateway. A existência de código não substitui teste de ponta a ponta no Sandbox nem comprova que o caminho de atendimento está acessível ao consumidor.

O cancelamento da recorrência não apaga lançamentos financeiros do usuário. O acesso pode permanecer até o fim do período pago ou do período gratuito, conforme o estado e as datas registradas.

O direito de arrependimento e demais direitos previstos na legislação de consumo devem ser respeitados quando aplicáveis. **PENDENTE:** aprovar o fluxo, o canal, o prazo de confirmação, o tratamento de valores já pagos e a redação jurídica correspondente.

## 6. Funcionalidades, limites e dependências

- O reconhecimento de voz utiliza o recurso disponibilizado pelo navegador/dispositivo; não é uma conversa de IA em tempo real. Disponibilidade e processamento dependem do navegador e do fornecedor respectivo.
- Open Finance não está disponível nesta versão. Não ocorre conexão bancária, importação ou conciliação automática.
- A área de maquininhas inclui simulações e cálculos a partir de dados informados pelo usuário; não há conexão automática às APIs das adquirentes listadas.
- Atalhos de WhatsApp preparam texto para revisão e envio pelo usuário; o aplicativo não garante entrega, leitura, pagamento ou recuperação de recebíveis.
- O P.E.R. fornece indicadores e orientações a partir dos lançamentos informados; não garante resultado, lucro ou recuperação de valores.
- Exportação JSON cobre lançamentos e configurações de simulação, não constituindo cópia integral de autenticação, cobrança ou histórico do fornecedor.

## 7. Responsabilidades do usuário

O usuário é responsável por manter seus dados corretos e atualizados, proteger seus meios de acesso, revisar sugestões e mensagens antes de agir e confirmar operações financeiras em seus canais próprios. Nenhum pagamento, cobrança, exclusão ou alteração financeira deve ser realizado sem sua confirmação.

## 8. Suporte, atendimento e disponibilidade — PENDENTE

- Canal atualmente indicado no código: `contato@copilotofinanc.app.br`.
- Confirmar titularidade, funcionamento, monitoramento e responsável pelo atendimento.
- Definir horário, prazo de resposta, canal para reclamações, protocolo e escalonamento.
- Não anunciar atendimento prioritário, suporte VIP ou SLA enquanto não houver capacidade operacional e regra contratual aprovada.

## 9. Privacidade e proteção de dados

O tratamento de dados pessoais é descrito em Aviso de Privacidade próprio, que deve ser apresentado de modo acessível antes da contratação. A versão final precisa identificar o controlador, os operadores, as finalidades, bases legais, categorias, retenção, transferências, direitos e canal efetivo do titular.

## 10. Aceite, versão e comprovante — PENDENTE DE IMPLEMENTAÇÃO/HOMOLOGAÇÃO

O sistema deverá registrar, em cada contratação:
- versão exata dos Termos de Uso e do Aviso de Privacidade apresentados;
- plano, preço mensal e forma de pagamento;
- data/hora do aceite e do envio da contratação;
- identificador local da assinatura e identificador retornado pelo gateway;
- evidência de que o resumo foi exibido e o aceite expresso foi realizado;
- confirmação reproduzível enviada ao usuário e cópia conservável do contrato.

A versão aceita deve ser preservada no registro da assinatura. Não se deve substituir silenciosamente o texto de uma versão já aceita.

## 11. Checklist obrigatório antes de liberar contratação

- [ ] Razão social, CNPJ, endereço e canais de contato preenchidos e verificados.
- [ ] Termos e Aviso de Privacidade revisados por profissional habilitado.
- [ ] Oferta, preços, trial, ciclo, vencimento, renovação, cancelamento e arrependimento aprovados.
- [ ] Resumo pré-contratual e links funcionais disponíveis antes do aceite.
- [ ] Registro de aceite versionado no backend e comprovante conservável.
- [ ] Cancelamento testado no Sandbox com conta descartável, sem afetar assinatura de usuário real.
- [ ] Canal de suporte e privacidade testado e monitorado.
- [ ] CI e homologação aprovados; nenhuma pendência P0 de contratação/privacidade aberta.
- [ ] Aprovação expressa do responsável pelo negócio e autorização específica para publicar.

**Estado final desta minuta:** BLOQUEADA PARA USO CONTRATUAL até todos os itens acima serem aprovados.
