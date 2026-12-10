# Adendo F2 — piloto inicial como pessoa física, inventário de dados e critérios de lançamento

**Data:** 10/12/2026  
**Projeto:** Copiloto Financeiro  
**Branch:** `homologacao/f2-verdade-oferta-2026-12-10`  
**Escopo:** orientação de modelo inicial, inventário técnico de dados, requisitos nacionais/internacionais e estado real das correções.  
**Status:** documento de trabalho — não é parecer jurídico, contábil ou certificação.

## 1. Decisão recomendada sobre começar sem constituir empresa

### 1.1 Recomendação

**É razoável começar com um piloto pequeno, fechado e gratuito, sem abrir imediatamente uma pessoa jurídica**, desde que o piloto seja realmente limitado, sem cobrança, sem campanha pública de venda, sem compromisso de recorrência, sem prometer integrações inexistentes e com tratamento de dados pessoais transparente e seguro.

Esse caminho reduz o custo inicial de validar o produto e a proposta de valor. Não elimina, porém, a LGPD, os deveres de segurança, a transparência perante participantes, nem eventuais obrigações fiscais/municipais decorrentes da atividade.

O piloto deve ser usado para responder a perguntas concretas:
- O empreendedor consegue cadastrar corretamente vendas, contas a receber e contas a pagar?
- O P.E.R. encontra situações úteis sem confundir estimativa com dinheiro efetivamente recuperado?
- As pessoas entendem o ponto de equilíbrio e conseguem manter as premissas atualizadas?
- Os relatórios e exportações são confiáveis?
- A experiência é simples o bastante para uso recorrente?

### 1.2 Condições mínimas do piloto

1. **Convite individual e cohort pequeno:** não anunciar “contrate agora”, não aceitar pagamentos e não publicar o checkout comercial. A autenticação atual ainda não foi comprovada como tecnicamente restrita a convidados por allowlist. Antes de chamar o piloto de “fechado”, deve ser implementado ou configurado um gate de acesso por convite no ambiente de homologação.
2. **Dados fictícios como padrão:** priorizar dados demonstrativos ou sintéticos. Quando um participante utilizar dados reais, fornecer aviso de privacidade adequado, finalidade, canal de direitos e medidas de segurança; não coletar senhas bancárias, dados de cartão completos ou credenciais de terceiros.
3. **Sem operação financeira pelo aplicativo:** não iniciar cobranças, pagamentos, transferências, conciliações bancárias ou cancelamentos reais. O piloto testa organização e análise de lançamentos, não execução bancária.
4. **Sem Open Finance e sem adquirentes:** deixar explícito que essas integrações não estão disponíveis.
5. **Sem dados de clientes de terceiros desnecessários:** orientar os participantes a evitar CPF, dados sensíveis, dados de empregados ou informações identificáveis de clientes em campos livres.
6. **Termo/aviso do piloto:** publicar um aviso específico de piloto, com identidade e contato do responsável, dados tratados, fornecedores, finalidade, prazo do piloto, riscos conhecidos, canal de direitos e processo de saída/eliminação. Não reutilizar as minutas comerciais como se fossem documentos finais.
7. **Saída e exclusão:** criar procedimento controlado para remover a conta e dados do participante, ressalvadas retenções legais e cópias técnicas/backup que não possam ser apagadas instantaneamente.

**Limitação técnica atual:** ainda não há uma lista de convidados aplicada no aplicativo. Portanto, não compartilhar um link público como se a versão já fosse um beta fechado. O gate de acesso por convite precisa ser implementado ou configurado e testado antes de distribuir convites.

### 1.3 Pessoa física, CNPJ cadastral e pessoa jurídica são conceitos distintos

A Receita Federal disponibilizou, a partir de 30/11/2026, o serviço de inscrição/atualização de CNPJ para determinadas pessoas físicas com atividade econômica. A inscrição tem finalidade cadastral/tributária e **não transforma a pessoa física em pessoa jurídica**. A obrigatoriedade de inscrição de pessoas físicas contribuintes ou responsáveis pela CBS/IBS começa em 01/01/2027 nas hipóteses legais específicas, não para toda pessoa física indistintamente. Fontes: [Serviço PFAE da Receita Federal](https://www.gov.br/pt-br/servicos/inscrever-ou-atualizar-cnpj-de-pessoa-fisica-com-atividade-economica) e [orientação da Receita Federal sobre CNPJ da pessoa física](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/cnpj-da-pessoa-fisica).

Isso significa:
- Não é necessário abrir uma sociedade apenas para testar gratuitamente o produto.
- Não se deve presumir que faturar pouco, cobrar pouco ou usar pessoa física elimina obrigações fiscais.
- Uma atividade habitual de licenciamento/fornecimento de SaaS pode exigir enquadramento fiscal específico; a natureza do serviço, o município, o modo de remuneração e o regime tributário precisam ser analisados antes da primeira cobrança.
- Não selecionar MEI ou CNAE por semelhança de nome. A atividade precisa ser compatível com as ocupações expressamente permitidas e com a operação real.

### 1.4 NFS-e e ISS dependem do município e do enquadramento do serviço

O Portal Nacional da NFS-e esclarece que a emissão por pessoa física autônoma pode depender de cadastro municipal no CNC e habilitação local. A própria FAQ nacional informa que, para emissão por CPF, profissionais autônomos precisam estar cadastrados no CNC pelo município, quando esse mecanismo é utilizado. Fonte: [Perguntas frequentes oficiais da NFS-e](https://www.gov.br/nfse/pt-br/perguntas-frequentes/teste-do-perguntas).

**Se a atividade estiver estabelecida/domiciliada em Penápolis/SP:** o Decreto Municipal nº 8.380, de 14/11/2025, adotou o padrão nacional e tornou obrigatória, a partir de 01/01/2026, a emissão de NFS-e nacional para prestadores de serviços estabelecidos no município, incluindo a definição de prestador como pessoa física ou jurídica responsável por serviço tributável pelo ISSQN. A lei municipal de ISS também lista diferentes serviços de informática, incluindo análise/desenvolvimento, programação, elaboração e licenciamento de software. Fontes: [Decreto Municipal nº 8.380/2025](https://www.penapolis.sp.gov.br/portal/leis_decretos/23068/) e [Lei Municipal nº 2.638/2022 — quadro de ISSQN](https://www.penapolis.sp.gov.br/portal/leis_decretos/8594/).

Não se conclui aqui qual item, alíquota, regime fixo ou obrigação específica se aplica ao Copiloto. Isso exige classificar o modelo concreto (licença de uso, assinatura SaaS, hospedagem, suporte e outros serviços) com contador e Secretaria Municipal de Finanças. Não usar uma alíquota geral nem tratar a regra de Penápolis como aplicável caso a atividade esteja estabelecida em outro município.

### 1.5 Gatilho para começar a cobrar

**Não liberar checkout ao público antes de uma confirmação escrita do contador sobre:**
- natureza da receita e classificação do serviço;
- possibilidade de atuar inicialmente como pessoa física/autônomo;
- inscrição municipal e CNC, quando aplicáveis;
- emissão de NFS-e e ISS;
- regras de CBS/IBS aplicáveis a partir de 01/01/2027;
- eventual necessidade de CNPJ cadastral de pessoa física;
- regime apropriado para crescimento da atividade.

A decisão de abrir pessoa jurídica deve ser tomada por custo, risco, responsabilidade, tributação, contratos e plano de expansão — não apenas pelo desejo de obter um CNPJ.

## 2. Inventário de dados observado no código e nas migrations

O inventário abaixo descreve o que foi encontrado no repositório de homologação. Ele não substitui uma verificação completa de logs, configurações dos projetos, contratos com fornecedores ou cópias de segurança.

| Domínio | Dados observados | Sistema/fornecedor | Finalidade operacional observada | Retenção/localização |
|---|---|---|---|---|
| Identidade e autenticação | UUID do usuário, e-mail, data de criação da conta, estado de autenticação/sessão | Supabase Auth | Login, identificação da conta, autorização e associação dos dados | Prazo e política de eliminação do Auth ainda precisam ser confirmados; tokens são usados em chamadas autenticadas e não devem ser copiados para logs de negócio |
| Lançamentos financeiros | Array JSON por usuário: id, tipo (venda/receber/pagar), título, entidade, valor bruto, taxas, valor líquido, data, hora, meio de pagamento, status, máquina, parcelas, subcategoria, notas e marcador de demonstração | Supabase Database; cache local no navegador | Controle financeiro, relatórios, P.E.R., exportação | Cache local não tem TTL central comprovado; política de retenção/backup remoto ainda não consolidada |
| Maquininhas e simulações | Array JSON por usuário: id, nome, marca, taxas de débito/crédito/Pix, prazo de liquidação, indicador de conexão e última sincronização | Supabase Database; navegador | Simular taxas e prazos e apoiar comparações manuais | Não há prova de conexão às APIs dos adquirentes; retenção e backup por fornecedor ainda precisam ser documentados |
| P.E.R. | Custos fixos mensais e contribuição por venda, vinculados ao UUID do usuário | localStorage por usuário e, após aplicação da nova migration, tabela `per_user_settings` no Supabase | Calcular ponto de equilíbrio e sincronizar premissas entre dispositivos | A migration de `per_user_settings` está apenas no repositório; ainda não foi aplicada ao Supabase de homologação |
| Conta de cobrança | UUID, início/fim de teste gratuito, status de acesso, plano atual, identificador da assinatura | Supabase; Asaas como gateway | Determinar trial, acesso e vínculo comercial | Retenção e política de eliminação ainda precisam ser definidas |
| Cliente no gateway | Nome, e-mail, identificador de cliente Asaas, fornecedor | Supabase `billing_customers` e Asaas | Criar/vincular cadastro de cobrança | CPF/CNPJ informado no checkout é enviado ao Asaas; não aparece como coluna própria na migration local de `billing_customers`. Confirmar campos retidos no Asaas e prazos contratuais |
| Assinaturas | Plano, status, valor, meio de cobrança, vencimento, períodos, cancelamento, identificadores Asaas e metadados; metadados de aceite versionado quando o checkout for aprovado | Supabase e Asaas | Criar, reconciliar, consultar e cancelar recorrência | Retenção fiscal/contratual ainda não está parametrizada no inventário |
| Pagamentos | Identificadores de pagamento/assinatura/cliente, status, valor bruto/líquido, meio de pagamento, vencimento, pagamento, URL de fatura e metadados | Supabase e Asaas | Conciliar eventos, exibir cobrança e ativar acesso após confirmação | Retenção e exportação dos registros fiscais/financeiros precisam de política aprovada |
| Webhooks | Provedor, id de evento, tipo, id de pagamento/assinatura, payload recebido, status do processamento, tentativas, erro, datas de recebimento/processamento e lease | Vercel Functions e Supabase | Receber, persistir, deduplicar, processar e reconciliar eventos Asaas | Payload pode conter dados do evento enviados pelo Asaas. Não foi encontrada política de expurgo/TTL; retenção deve ser definida sem destruir evidência fiscal ou antifraude |
| Telemetria opcional | UUID do usuário, UUID de sessão, nome de evento, metadata permitida (campo financeiro ou UTM source/medium/campaign), data/hora; consentimento/versão/aceite/revogação | Cliente, Vercel Functions e Supabase | Métricas de uso e administração SaaS | Opt-in é separado do aviso geral. Não registrar conteúdo dos lançamentos nem transcrição de voz. Prazo de guarda ainda precisa de definição |
| Administração e auditoria | UUID de administrador, papel (owner/admin/support/analyst), ação, recurso, id do recurso, resultado, request id e data/hora | Supabase; funções administrativas Vercel | Controle de privilégios, rastreabilidade e investigação de incidentes | Logs de auditoria não possuem política formal de retenção aprovada |
| Voz | Áudio capturado pelo recurso do navegador/dispositivo e transcrição recebida pelo aplicativo para interpretar comando | Navegador e eventual serviço do fornecedor do navegador; aplicativo | Ditar campos compatíveis de lançamento | Código do app não grava nem retém áudio original. Processamento do áudio e eventual transmissão dependem do navegador/dispositivo e precisam ser descritos por navegador testado |

### 2.1 Fornecedores e transferências

| Fornecedor | Papel observado | Confirmações pendentes |
|---|---|---|
| Supabase | Autenticação, banco e APIs de sessão | DPA/contrato, subprocessadores, regiões de cada projeto, backups, retenção e transferências |
| Vercel | Hospedagem, APIs serverless e logs operacionais | DPA, região efetiva de execução/logs, retenção, transferências e acesso de suporte |
| Asaas | Cliente, assinatura, cobrança e webhook | DPA/contrato, dados efetivamente recebidos, retenção, subprocessadores e direitos dos titulares |
| Resend | E-mail transacional observado no fluxo anterior de autenticação | Confirmar se permanece como fornecedor ativo, região, retenção, subprocessadores e contrato |
| Navegador/fornecedor de reconhecimento de voz | Processamento de áudio para transcrição conforme ambiente do usuário | Matriz por navegador/sistema operacional e respectivo aviso/contrato; não é uma integração de IA do Copiloto |
| WhatsApp | Destino de mensagens preparadas pelo usuário, caso ele abra o serviço | Nenhuma integração de pagamento, envio automático ou suporte oficial está comprovada nesta versão |

**Transferência internacional:** não foi possível confirmar, por evidência contratual/configuração de cada operador, se todos os fluxos e backups permanecem no Brasil. O projeto de homologação Supabase foi identificado em sa-east-1, mas isso não prova a localização de logs, suporte, backups e subprocessadores de todos os fornecedores nem a região do projeto de produção. Não anunciar “dados sempre no Brasil” até obter DPA, subprocessadores e região por serviço.

### 2.2 Retenção, descarte e backup

**[FATO CONFIRMADO]** O código mantém dados financeiros no Supabase e cache local; a exportação JSON inclui lançamentos e simulações, não autenticação, histórico de cobrança, consentimentos ou registros de auditoria.

**[DESCONHECIDO]** Não foi encontrada uma tabela ou política única com prazo de expurgo para cada categoria. Também não foi verificada a política real de backups e logs de cada fornecedor.

**Critério de encerramento:** aprovar uma matriz que defina, por categoria, finalidade, base legal, sistema, prazo operacional, obrigação fiscal/legal, processo de bloqueio/eliminação e prazo residual em backup. Até lá, não prometer “eliminação total imediata”.

## 3. Bases legais e transparência

Não atribuir uma única base legal a todo o tratamento. O responsável pelo negócio e o jurídico devem documentar a base por finalidade, por exemplo:
- criação/autenticação da conta e fornecimento de funcionalidades solicitadas;
- execução de contratação, cobrança, gestão de assinatura e defesa de direitos;
- cumprimento de obrigações fiscais/contábeis e antifraude, quando aplicáveis;
- telemetria opcional, separada, revogável e efetivamente desativada quando não autorizada;
- atendimento de direitos dos titulares e incidentes.

A Resolução CD/ANPD nº 2/2022 permite tratamento regulatório diferenciado para agentes de pequeno porte, inclusive pessoas naturais e entes privados despersonalizados que atuem como controladores/operadores. Essa resolução não dispensa o cumprimento das bases legais, princípios, direitos e medidas essenciais de segurança. O agente de pequeno porte que não indicar encarregado deve disponibilizar canal de comunicação ao titular. A caracterização de alto risco deve ser examinada com os critérios cumulativos previstos no próprio regulamento. Fonte: [Resolução CD/ANPD nº 2/2022, texto atualizado](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-2-de-27-de-janeiro-de-2022).

A Resolução CD/ANPD nº 15/2024 estabelece, como regra geral, três dias úteis para comunicação de incidente relevante à ANPD e aos titulares; o tratamento específico de prazos para agente de pequeno porte deve ser aplicado conforme a redação vigente da Resolução nº 2/2022 e a nº 15/2024. Fonte: [Resolução nº 15/2024 — texto oficial](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-15-de-24-de-abril-de-2024).

## 4. Critérios nacionais para contratação online

O Decreto nº 7.962/2013 exige informações claras sobre fornecedor, serviço, preço, condições da oferta e contato; o art. 2º, I, exige nome e inscrição no CPF ou CNPJ **quando houver**, e o art. 2º, II, exige endereço físico e eletrônico. Também exige sumário contratual prévio, confirmação da aceitação, contrato conservável, atendimento eletrônico adequado e meios de arrependimento. Fonte: [Decreto nº 7.962/2013](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm).

O CDC define fornecedor como pessoa física ou jurídica que presta serviço no mercado mediante remuneração e prevê, no art. 49, direito de arrependimento nas condições legais para contratação fora do estabelecimento. A caracterização concreta do serviço digital e do piloto deve ser revisada por jurídico. Fonte: [Código de Defesa do Consumidor](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm).

**Implicação para a decisão sem empresa:** o Decreto de comércio eletrônico não estabelece que toda pessoa física deva abrir uma pessoa jurídica; admite a identificação pelo CPF quando houver. Mas também não elimina exigências tributárias, municipais, de emissão fiscal, de atendimento, de transparência e de privacidade.

## 5. Referenciais técnicos nacionais e internacionais

Aplicar os seguintes referenciais como critérios de projeto e evidência — **não declarar certificação ou conformidade total sem auditoria independente**:

- **LGPD (Lei nº 13.709/2018)** e Resoluções CD/ANPD nº 2/2022 e nº 15/2024: governança, transparência, direitos, segurança, registro e incidentes.
- **OWASP ASVS 5.0.0:** requisitos verificáveis de segurança de aplicações e APIs, com testes rastreáveis por requisito.
- **ISO/IEC 27001:2022:** sistema de gestão da segurança da informação e governança de risco.
- **ISO/IEC 27701:2025:** sistema de gestão de informações de privacidade para controladores e operadores.

Referências oficiais: [OWASP ASVS 5.0.0](https://asvs.owasp.org/), [ISO/IEC 27701:2025](https://www.iso.org/standard/27701), [ISO/IEC 27001](https://www.iso.org/standard/27001).

### Controles a demonstrar antes do piloto com dados reais
- inventário de ativos e dados, classificação e acesso mínimo;
- RLS e teste dinâmico entre contas com JWTs independentes;
- gestão de sessão, MFA para administração e segregação de papéis;
- segredos apenas em servidor, rotação e evidência de não exposição;
- logs sem tokens, senhas, CPF completo, payload financeiro desnecessário ou conteúdo sensível;
- política de backup, restauração, retenção e descarte;
- gestão de vulnerabilidade, dependências e atualizações;
- plano de resposta a incidentes com responsável e canal de comunicação;
- testes de disponibilidade, limites de API, replay, concorrência, rate limiting e recuperação;
- acessibilidade, exportação e atendimento a solicitações dos titulares.

## 6. Estado real das correções técnicas de 10/12/2026

**[FATO CONFIRMADO]** Branch `homologacao/f2-verdade-oferta-2026-12-10`, último commit de código desta rodada: `62a658ce8c21534dbc4fac8aee1f64731f1c9989`.

**[FATO CONFIRMADO]** GitHub Actions `48551152814` terminou em `success`, com auditoria de rotas Vercel, guard de migrations, TypeScript, suíte automatizada e build.

**[FATO CONFIRMADO]** Correções realizadas:
- oferta e nomes de planos alinhados ao que o backend reconhece;
- Open Finance/maquininhas/voz/WhatsApp descritos sem promessas inexistentes;
- checkout fechado por padrão até aprovação de documentos finais e versões oficiais;
- aceite versionado exigido no servidor;
- cancelamento continua disponível no código antes da trava de novas contratações;
- suporte deixou de fingir uma central de chamados ou número oficial configurado por navegador;
- premissas de ponto de equilíbrio receberam persistência por usuário no código e testes de sincronização/fallback.

**[FATO PARCIAL]** Migration `20261210130000_create_per_user_settings_with_rls.sql` e atualização do manifest estão no repositório, mas **não foram aplicadas ao projeto Supabase**. Até a aplicação e validação da migration, o componente P.E.R. deve exibir fallback local/erro e não alegar sincronização confirmada entre dispositivos.

**[FATO CONFIRMADO]** A nova branch não possui variáveis de ambiente Vercel vinculadas (consulta devolveu zero itens para o filtro dessa branch). Nenhum Preview conectado foi criado.

**[FATO CONFIRMADO]** Nenhuma migration foi executada, nenhum ambiente/segredo/DNS foi alterado, nenhum deploy foi criado, nenhum PR/merge para main foi feito, nenhuma operação financeira foi executada e a produção permaneceu intocada.

## 7. Pendências de encerramento — critérios verificáveis

| Pendência | Situação atual | Evidência exigida para encerrar |
|---|---|---|
| Escolha PF / CNPJ / PJ e enquadramento fiscal | **[DECISÃO PENDENTE]** | Parecer contábil escrito sobre PFAE, ISS/NFS-e, cadastro municipal, CBS/IBS 2027, classificação do SaaS e regime adequado |
| Identificação do responsável pelo piloto | **[DESCONHECIDO]** | Nome/CPF do responsável pessoa física, domicílio/endereço profissional e canal eletrônico que serão divulgados no aviso, conforme revisão legal |
| Pilot access gate | **[NÃO VERIFICADO]** | Allowlist/convite implementado ou política de Auth restrita em homologação; testar login de convidado e não convidado |
| Aviso do piloto e Termos comerciais | **[PENDENTE]** | Versões próprias de piloto e versão comercial revisadas; fornecedor/contato preenchidos; URLs publicadas e aceite comprovado |
| Data map, retenção e suboperadores | **[FATO PARCIAL]** | DPAs, locais, subprocessadores, política de retenção/backup e descarte aprovados |
| Canal de suporte e privacidade | **[NÃO VERIFICADO]** | Conectar caixa real, testar envio e recebimento, designar responsável, protocolo e prazo de resposta |
| Cancelamento Asaas ponta a ponta | **[NÃO VERIFICADO]** | Conta e assinatura descartáveis Sandbox; criar/cancelar e conferir gateway + banco + acesso sem tocar assinatura real |
| Isolamento real entre dois usuários | **[PENDENTE — Fase 5]** | Testes com dois JWTs independentes em ambiente de homologação para IDOR/BOLA, leitura/escrita, caches e arquivos |
| Migration P.E.R. | **[PENDENTE DE HOMOLOGAÇÃO]** | Revisão SQL, autorização para aplicar migration em Supabase homologação, aplicação registrada, teste RLS usuário A/B e leitura/gravação runtime |
| Open Finance | **[INEXISTENTE NA VERSÃO]** | Contrato com participante/parceiro habilitado, arquitetura, consentimento, testes e aprovação técnica/regulatória antes de prometer conexão |
| Ambiente Preview da branch | **[BLOQUEADO POR CONFIGURAÇÃO]** | Variáveis de homologação específicas da branch, autorizadas e verificadas sem copiar secrets de production; novo deployment Preview e health check |

## 8. Decisão de produto e lançamento

**Proposta:** trabalhar primeiro com um piloto gratuito, realmente fechado e sem cobrança, se a equipe responsável conseguir controlar convites e participantes. Dados sintéticos são o padrão; dados reais só após aviso, canal e controles mínimos. Não apresentar planos pagos como uma oferta disponível durante o piloto.

**Não iniciar cobrança pública** até:
- confirmação fiscal/municipal;
- identificação do fornecedor;
- Termos e Aviso finais;
- atendimento eletrônico funcional;
- cancelamento e arrependimento testados;
- retenção/eliminação e direitos testados;
- gate técnico de acesso e segurança aprovado.

A existência do Asaas e do checkout não é autorização para cobrar. As travas existentes devem permanecer fechadas enquanto os documentos estiverem em minuta.

## 9. Decisão sobre a Fase 2

**FASE 2 PERMANECE ABERTA.**

O Mapa de Negócio e Produto foi aprovado como base de trabalho, e o código passou no CI. Porém, identidade empresarial/responsável, enquadramento fiscal, documentação final, suporte e testes reais ainda não possuem as evidências necessárias para um gate formal de encerramento.

**Próxima sequência conforme o Plano Mestre:** completar os itens de Fase 2, depois submeter/encerrar formalmente Fase 3 e só então executar a validação ampla de Fase 4 e o gate de segurança da Fase 5. Não pular etapas.


## 10. Atualização de evidências — 10/12/2026

- **Branch/commit:** `homologacao/f2-verdade-oferta-2026-12-10` / `4425602dd1dc6a992387404325d59ef493b592ed`.
- **CI:** workflow `48553515903` concluído `success`, incluindo verificação de rotas, migrations allowlisted, TypeScript, suíte automatizada completa e build.
- **P.E.R.:** sincronização por usuário preparada na aplicação; migration `20261210130000_create_per_user_settings_with_rls.sql` presente no repositório e manifesto, mas **não aplicada** ao Supabase remoto. O histórico remoto continua na migration `20261209185050`; persistência cross-device ainda não foi runtime-testada.
- **Supabase homologação:** `ACTIVE_HEALTHY`, sa-east-1, PostgreSQL 17.11. O Security Advisor ainda sinaliza proteção nativa contra senhas vazadas desativada. A tabela `api_user_rate_limits` aparece como RLS enabled/no policy; a migration revoga grants aos papéis clientes e concede operações somente a service_role, portanto o alerta é informativo e deve ser revisitado junto aos grants após alterações.
- **Suporte:** o app informa que o contato abre o programa de e-mail do próprio usuário; referência local não é ticket, não existe confirmação de recebimento nem SLA. O mailbox `contato@copilotofinanc.app.br` continua sem verificação real porque não foi conectado a Hostinger Mail/Gmail nesta sessão.
- **Vercel:** zero env vars vinculadas à branch; Preview não criado. Asaas cancellation apenas coberto por mocks, sem teste Sandbox com conta descartável.
- **Segurança operacional:** produção intocada; nenhum deploy, merge, PR, DNS, environment, segredo, banco remoto, migration aplicada, cobrança, cancelamento, reembolso ou webhook POST nesta rodada.

**Decisão:** CI aprovado não equivale a aprovação do gate Fase 2, nem autoriza lançamento comercial ou convite de usuários para um piloto “fechado” sem controle de allowlist. O gate segue aberto.


### 10.1.1 Autenticação e controle de convidados — ressalva

No código desta branch, o login por link mágico usa `shouldCreateUser: false`, mas Google OAuth permanece disponível. A configuração global do Supabase Auth que impediria novos cadastros não foi verificada. Não há allowlist server-side/RLS implementada. Portanto, a expressão “piloto fechado por convite” ainda não é comprovada: antes de convidar participantes, confirmar o bloqueio global de novos usuários ou implementar allowlist que cubra OAuth e acesso direto a dados. O botão Google não foi removido nesta rodada para não prejudicar o acesso do administrador existente.
