# Fechamento jurídico e comercial — Copiloto Financeiro

**Atualização: 18/12/2026 — homologação P127**

Status: implementação técnica em homologação. O perfil público do fornecedor está configurado e validado pelo endpoint de homologação; isso confirma presença e formato dos campos, mas não substitui validação documental, fiscal ou jurídica externa.

## Estado técnico confirmado

- Aceite explícito e versionado de Termos de Uso e Política de Privacidade.
- Registro do aceite no servidor antes de qualquer operação de checkout Asaas.
- O checkout recusa a contratação se faltar aceite, versão vigente ou perfil legal válido.
- A tabela de aceites permanece protegida por RLS: clientes anon/authenticated não podem inserir; a escrita é reservada ao backend com chave privilegiada.
- Em 18/12/2026, `GET /api/billing/status?public=legal-profile` respondeu HTTP 200 no Preview da homologação. Os cinco campos obrigatórios passaram pela validação de presença/formato implementada no servidor. Nenhum dado pessoal do fornecedor é reproduzido neste checklist.
- A tela de checkout apresenta os dados públicos do fornecedor e exige aceite dos documentos vigentes.
- A versão vigente no código é Termos de Uso `2026-12-13` e Política de Privacidade `2026-12-13`.
- CI da homologação, commit `8d4036e1536d91bc09849d2afde8967b1408bbc2`, concluída com sucesso: 49 arquivos de teste / 363 testes aprovados; 27 verificações de navegador aprovadas; build concluído. O fluxo real de link por e-mail também foi concluído pelo usuário, com entrada no aplicativo sem loop.
- A configuração do webhook Asaas Sandbox passou pelos gates automatizados: autenticação da API Sandbox, URL esperada, webhook habilitado, fila ativa, API v3, entrega sequencial, eventos necessários e token distinto. Isso confirma configuração, não comprova um novo evento entregue após o deploy.

## Variáveis obrigatórias — Preview/P127

Os nomes efetivamente lidos por `api/_lib/legalProfile.ts` são:

- `COPILOT_LEGAL_ENTITY_NAME`
- `COPILOT_LEGAL_ENTITY_TAX_ID`
- `COPILOT_LEGAL_ENTITY_ADDRESS`
- `COPILOT_LEGAL_CONTACT_EMAIL`
- `COPILOT_LEGAL_SUPPORT_CONTACT`

Não usar nomes de variáveis antigos ou genéricos. Não inventar ou preencher CPF/CNPJ, endereço ou canais de contato. As variáveis são específicas do Preview da branch homologada; não replicar automaticamente na Production.

## Pendências externas antes de ativar vendas reais

1. **Enquadramento municipal:** obter resposta oficial protocolada da Secretaria de Finanças de Valparaíso-SP sobre atividade remota, eventual inscrição municipal em CPF, ISS, NFS-e, licença/taxa municipal e obrigações em períodos sem faturamento.
2. **Revisão jurídica e contábil:** profissional habilitado deve revisar Termos de Uso, Política de Privacidade, enquadramento da atividade e tratamento fiscal antes de ativar vendas reais.
3. **Canais oficiais:** testar recebimento e monitoramento contínuo dos endereços de contato e suporte publicados.
4. **Validação independente de conta:** concluir teste controlado com uma segunda conta real, sem compartilhar dados entre usuários, para complementar os testes automatizados de isolamento/RLS.
5. **Evento legítimo de webhook:** obter confirmação de um evento originado pelo Asaas Sandbox e recebido/processado pelo endpoint após a implantação atual. Não criar cobrança artificial para produzir esse evento; usar somente evento legítimo disponível ou reentrega autorizada de evento já existente.

## Controles que permanecem intocados

- Nenhuma cobrança artificial foi criada.
- Nenhum dado financeiro fictício foi inserido nas tabelas de produção ou homologação; arquivos de exemplo são explicitamente sintéticos e servem apenas para testar os parsers e cálculos.
- A homologação não habilita Open Finance nem envio automático de mensagens de cobrança.
- Nenhuma variável, migração, domínio ou configuração de Production foi alterada nesta atualização.
- O alerta nativo do Supabase para proteção contra senhas vazadas é recurso de plano Pro ou superior. O aplicativo mantém verificação própria via Have I Been Pwned com k-anonymity (envia apenas o prefixo de cinco caracteres do hash), coberta por testes. Não fazer upgrade de plano sem decisão expressa.
- Avisos de índices não utilizados são informativos; não remover índices sem análise de carga real e plano de consulta.

## Consulta municipal

Solicitar por escrito: enquadramento da atividade remota; possibilidade e requisitos de inscrição municipal em CPF; incidência de licença/taxa em atividade residencial sem atendimento presencial; taxa anual e fato gerador sem receita; ISS fixo ou sobre preço; emissão de NFS-e; e procedimentos aplicáveis a IBS/CBS em 2027.

**Critério de encerramento:** os itens técnicos acima estão confirmados no escopo de homologação. A liberação comercial não deve ser declarada concluída até que as pendências externas dos itens 1 a 5 sejam documentadas. Production permanece fora do escopo desta homologação.
