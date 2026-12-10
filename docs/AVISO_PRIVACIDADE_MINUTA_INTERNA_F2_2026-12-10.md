# AVISO DE PRIVACIDADE — MINUTA INTERNA

**Versão:** 2026-12-10-draft-1  
**Estado:** MINUTA INCOMPLETA — NÃO PUBLICAR / NÃO EXIGIR ACEITE COMO TEXTO FINAL  
**Projeto:** Copiloto Financeiro — Homologação F2

> Esta minuta consolida o que foi observado no código e nos documentos de auditoria. Não é parecer jurídico nem declaração de conformidade. Os pontos pendentes precisam ser validados com os responsáveis pelo negócio, privacidade e jurídico. Não preencher lacunas por inferência.

## 1. Controlador e canal de contato — PENDENTE

- Controlador (razão social): **[PREENCHER]**
- CNPJ: **[PREENCHER]**
- Endereço: **[PREENCHER]**
- Encarregado ou canal formal de privacidade: **[IDENTIFICAR]**
- E-mail atualmente indicado no código: `contato@copilotofinanc.app.br` — **[TESTAR recebimento, monitoramento, responsável e prazo de resposta]**

O fato de existir um endereço de e-mail no código não comprova que a caixa esteja ativa ou que exista um encarregado formalmente designado.

## 2. Dados observados e categorias

| Categoria | Dados identificados/documentados | Ponto de validação |
|---|---|---|
| Conta e autenticação | E-mail, identificador de usuário, dados de sessão/tokens tratados nos fluxos de autenticação | Confirmar campos efetivamente persistidos, logs e retenção |
| Dados financeiros | Vendas, contas a receber, contas a pagar, descrições, datas, valores, categorias e registros de simulação | Confirmar campos, necessidade, retenção e exportação/eliminação |
| Maquininhas | Dados e parâmetros de simulações informados pelo usuário; registros demo podem existir e precisam ser identificados | Confirmar esquema e separação dos registros de demonstração |
| Cobrança | Nome, CPF/CNPJ, e-mail, plano, valor, forma de pagamento, status e identificadores de cliente/assinatura | Confirmar dados armazenados pelo Copiloto e pelo Asaas |
| Administração e auditoria | Papéis de acesso, ações administrativas e eventos de auditoria | Confirmar conteúdo, acesso e prazo de guarda |
| Telemetria opcional | Eventos mínimos de sessão/uso, conforme consentimento opcional implementado | Confirmar que nenhum conteúdo financeiro ou transcrição é enviado |
| Voz | O app utiliza reconhecimento de voz do navegador/dispositivo e recebe transcrição para interpretar comandos | O fornecedor e o processamento do áudio variam; confirmar navegadores suportados e fluxos reais |

## 3. Finalidades e bases legais — REVISÃO NECESSÁRIA

Finalidades técnicas observadas: criar e manter contas; autenticar usuários; armazenar e sincronizar lançamentos; fornecer relatórios e cálculos; administrar planos e pagamentos; oferecer suporte; prevenir abuso e registrar auditoria; e, apenas quando autorizado, registrar eventos opcionais de telemetria.

As bases legais precisam ser definidas por finalidade pelo controlador e revisadas juridicamente. Como hipóteses a avaliar, sem constituir decisão final: execução de contrato e procedimentos preliminares solicitados pelo titular; cumprimento de obrigação legal/regulatória; exercício regular de direitos; legítimo interesse com avaliação aplicável; e consentimento específico para tratamento opcional de telemetria quando for a base escolhida. Não agrupar finalidades diferentes em um aceite genérico.

## 4. Armazenamento e fluxo de dados observados

- O aplicativo usa armazenamento local/cache no navegador.
- Lançamentos financeiros são sincronizados com o projeto Supabase da conta autenticada.
- Autenticação utiliza Supabase Auth.
- Hospedagem e execução de APIs utilizam Vercel.
- Envio de e-mail transacional usa Resend.
- Cobranças e assinaturas usam Asaas.
- O reconhecimento de voz é provido pelo navegador/dispositivo; seu fornecedor pode processar áudio sob termos próprios. O código do aplicativo recebe a transcrição e não grava/retém o áudio original, conforme implementação revisada.
- Não é correto afirmar que todos os dados ficam somente no dispositivo, que o cache local está criptografado em repouso ou que nenhum terceiro recebe dados.

## 5. Operadores e fornecedores conhecidos — CONTRATOS/LOCAIS PENDENTES

| Fornecedor observado | Papel técnico observado | Pendências |
|---|---|---|
| Supabase | Autenticação e persistência de dados | Região, contrato/DPA, subprocessadores, retenção, exclusão e transferências |
| Vercel | Hospedagem e execução das APIs | Região/transferências, logs, retenção, contrato/DPA |
| Resend | E-mail transacional | Dados enviados, região, retenção e contrato/DPA |
| Asaas | Cliente de cobrança, pagamentos recorrentes e eventos webhook | Dados transmitidos, retenção, responsabilidades e contrato |
| Fornecedor do navegador/voz | Reconhecimento de voz conforme navegador/dispositivo | Identificar comportamento por navegador e informação do fornecedor |

A lista acima é baseada na integração observada no projeto; não substitui inventário contratual de suboperadores. Não afirmar localização ou transferência internacional sem documentação dos fornecedores e configurações efetivamente utilizadas.

## 6. Compartilhamento e segurança

O compartilhamento deve limitar-se ao necessário para finalidades informadas e fornecedores envolvidos. A aplicação usa HTTPS/TLS em tráfego; o armazenamento local do navegador não deve ser descrito como criptografado em repouso pela aplicação. O uso de controles técnicos, RLS, autenticação e trilhas deve ser validado continuamente e não equivale a garantia absoluta.

## 7. Retenção e eliminação — PENDENTE

Não foi consolidada uma matriz única de retenção por categoria. Devem ser definidos:
- prazos para conta e registros financeiros;
- dados e registros de cobrança/documentos fiscais;
- logs de autenticação, auditoria e segurança;
- consentimentos e versões de avisos;
- mensagens e tickets de suporte;
- cópias de backup e dados mantidos por operadores;
- exceções por obrigação legal ou exercício regular de direitos.

A função de exportação JSON inclui lançamentos e configurações de simulação; não inclui autenticação, histórico de cobrança ou consentimentos. A existência de botões de limpeza local não comprova eliminação integral de cópias remotas, logs, cobrança ou dados de fornecedores.

## 8. Direitos do titular e atendimento

O titular deve possuir canal efetivo para solicitar confirmação de tratamento, acesso, correção, anonimização/bloqueio/eliminação quando cabíveis, portabilidade nos termos aplicáveis, informação de compartilhamento e revogação do consentimento quando essa for a base legal.

Canal atualmente exibido no código: `contato@copilotofinanc.app.br`. **Testar a caixa, designar responsável, criar fluxo de protocolo/identidade, prazos, resposta e registro.** O procedimento deverá contemplar a necessidade de preservar dados sujeitos a obrigações legais, sem prometer “eliminação total” indiscriminada.

## 9. Incidentes de segurança

Formalizar responsável, triagem, contenção, preservação de evidências, avaliação de risco/dano relevante, comunicação aos titulares e ANPD quando exigida, registro e lições aprendidas. A Resolução CD/ANPD nº 15/2024 estabelece prazo geral de três dias úteis para comunicação de incidente com risco ou dano relevante, observadas as regras específicas e a elegibilidade do agente de pequeno porte.

## 10. Itens necessários antes da publicação

- [ ] Identificação completa do controlador e contato.
- [ ] Responsável/encarregado e canal de privacidade.
- [ ] Mapa de dados por campo, finalidade, base legal, destinatário e ambiente.
- [ ] Contratos/DPA e subprocessadores dos fornecedores.
- [ ] Localização, transferências internacionais e mecanismos aplicáveis.
- [ ] Matriz de retenção e exclusão local/remota/backup.
- [ ] Exportação, retificação e eliminação testadas em dados locais e remotos.
- [ ] Consentimento opcional de telemetria granular, versionado e revogável.
- [ ] Fluxo de atendimento e resposta ao titular testado.
- [ ] Plano de resposta a incidentes e responsáveis.
- [ ] Revisão jurídica final e publicação de versão aprovada.

**Estado final desta minuta:** BLOQUEADA PARA PUBLICAÇÃO até todos os itens aplicáveis serem aprovados.
