# Adendo de evidências — Fase 2 / correções de oferta e contratação

**Projeto:** Copiloto Financeiro  
**Plano governante:** Plano Mestre e Protocolo de Execução Unificados v1.0 — 19/11/2026  
**Data da consolidação:** 10/12/2026  
**Branch de trabalho:** `homologacao/f2-verdade-oferta-2026-12-10`  
**Commit de código validado pelo CI:** `6c03ba4998311c6df186aa4ecb5bb34bf2fe2047`  
**Workflow:** GitHub Actions `48543721662` — `Homologation audit and build` — **success**  
**Natureza:** registro de evidências e pendências. Não é certificação, gate final, parecer jurídico ou autorização de publicação.

## 1. Governança e limite de autorização

O usuário aprovou o Mapa de Negócio e Produto da Fase 2 como base de trabalho. Essa aprovação não equivale ao encerramento do gate da Fase 2 nem autoriza deployment, promoção, alteração de produção, alteração de variáveis de ambiente, mudança de banco, operação financeira ou alteração de DNS.

O trabalho de código ocorreu exclusivamente na branch de homologação acima. A produção permaneceu fora do escopo. Não foram realizadas chamadas de criação/cancelamento de cobrança, assinaturas, pagamentos, reembolsos ou POST de webhook. Não foram alteradas credenciais, variáveis Vercel, configurações Supabase, DNS, migrations ou dados.

A execução seguiu o princípio de fail-closed: novas contratações não devem prosseguir enquanto identidade empresarial, documentos públicos finais e aprovação do servidor não estiverem configurados.

## 2. Evidência técnica do commit

O workflow `48543721662` concluiu com sucesso no commit `6c03ba4998311c6df186aa4ecb5bb34bf2fe2047`. Jobs/etapas confirmados como `success`:

- instalação das dependências travadas;
- verificação da quantidade/higiene das rotas Vercel;
- verificação do conjunto de migrations exclusivo de homologação;
- TypeScript typecheck;
- suíte completa de testes automatizados;
- build da aplicação.

O CI confirma que o commit compila e passa pelos testes automatizados do repositório. Não comprova, isoladamente, funcionamento runtime em Preview, comportamento externo do Asaas, integração bancária, isolamento dinâmico entre duas contas reais, revisão jurídica ou prontidão para venda.

## 3. Correções implementadas na branch

### 3.1 Oferta e funcionalidades apresentadas

- Os nomes comerciais exibidos nos planos foram alinhados às chaves/nomes usados pelo backend: **Essencial Básico — R$ 19,90/mês; Copiloto Intermediário — R$ 29,90/mês; Copiloto PRO — R$ 39,90/mês**.
- A oferta pública deixou de afirmar que Open Finance está disponível ou que bancos já são conectados/sincronizados. A interface informa que a integração não está disponível nesta versão.
- As maquininhas são descritas como simulação/cálculo com parâmetros informados pelo usuário, sem alegar conexão às APIs das adquirentes ou importação automática.
- O reconhecimento de voz é descrito como recurso de fala do navegador/dispositivo, não como Gemini Live ou conversa de IA em tempo real.
- Os atalhos de WhatsApp são descritos como preparação de texto para revisão e envio pelo usuário; não há alegação de envio automático, leitura, pagamento ou recuperação garantida.
- Promessas não comprovadas de suporte VIP/prioritário, sigilo absoluto, proteção “100%”, conformidade legal garantida, lucro garantido, saldo bancário real e conciliação automática foram removidas ou qualificadas.
- A exportação JSON é descrita como exportação de dados financeiros e simulações, não backup integral de autenticação, cobrança ou conta remota.
- O aviso de privacidade foi renomeado e ajustado para deixar claro que há cache local e sincronização remota, que HTTPS/TLS protege o tráfego e que o cache local não é declarado criptografado em repouso. Foi acrescentada informação sobre o reconhecimento de voz do navegador/dispositivo e telemetria opcional.

### 3.2 P.E.R. — base do produto

O componente P.E.R. já existe no Painel e calcula indicadores usando lançamentos não demonstrativos. A leitura do código confirmou:

- **Monitorar:** vendas confirmadas, contas quitadas, recebíveis em aberto/vencidos e concentração/recorrência de despesas;
- **Recuperar:** identifica recebíveis em aberto e vencidos para revisão;
- **Agir Agora:** apresenta providências sugeridas e navegação para os módulos financeiros; a execução permanece sob controle humano;
- o cálculo de ponto de equilíbrio utiliza custos fixos mensais e contribuição por venda informados pelo usuário, além do ticket médio calculado a partir das vendas confirmadas não demonstrativas do mês;
- repetição/concentração de despesas é sinal para conferência, não prova automática de desperdício;
- registros demonstrativos são excluídos da análise.

**Limite confirmado:** os parâmetros de custos fixos e contribuição por venda são armazenados em `localStorage` por usuário. Não foi comprovada persistência desses parâmetros entre dispositivos. O P.E.R. atual é análise e orientação; não registra por si só o ciclo completo “ação executada → prova → valor efetivamente recuperado”. Nenhum valor é declarado recuperado sem confirmação.

### 3.3 Contratação, aceite e cancelamento

- A interface do checkout fica indisponível enquanto não houver aprovação explícita dos documentos, URLs públicas válidas e versões aprovadas não marcadas como minuta.
- O servidor repete a validação; portanto, a trava não depende apenas do botão/interface.
- A API exige aceite expresso, versão exata de Termos e Aviso de Privacidade, e persiste metadados de aceite (versões, data/hora, método, plano, valor e forma de pagamento) no registro da assinatura/reserva.
- A resolução das versões aprovadas é feita no momento de cada requisição. O padrão permanece a versão interna em minuta, o que mantém o bloqueio fechado.
- O caminho de cancelamento existente permanece antes da trava de novas contratações; ele exige sessão autenticada, vínculo da assinatura à conta e confirmação do Asaas para atualizar o estado local.

**Limite:** o cancelamento foi coberto por testes automatizados com mocks, mas não foi testado ponta a ponta com uma assinatura descartável real no Asaas Sandbox. Nenhuma assinatura do usuário foi cancelada.

### 3.4 Documentos internos criados

Foram versionadas na branch duas minutas internas:

- `docs/TERMOS_DE_USO_MINUTA_INTERNA_F2_2026-12-10.md`
- `docs/AVISO_PRIVACIDADE_MINUTA_INTERNA_F2_2026-12-10.md`

Ambas estão marcadas **MINUTA INCOMPLETA — NÃO PUBLICAR / NÃO USAR PARA CONTRATAÇÃO**. Elas não são contrato final, parecer jurídico nem declaração de conformidade. Contêm campos pendentes em vez de inventar identidade empresarial, endereço, CNPJ, encarregado, contratos, subprocessadores, retenção ou transferências.

## 4. Matriz da Fase 2 — estado factual

| Item do checklist | Estado | Evidência / lacuna |
|---|---|---|
| **2.1 Finalidade, público, proposta de valor e modelo comercial** | **[FATO PARCIAL]** | Finalidade e proposta centrada no P.E.R. estão documentadas. MEIs, autônomos e pequenos comércios aparecem como público pretendido. Pesquisa de público, personas, validação de disposição a pagar e posicionamento comercial ainda não foram comprovados por pesquisa com clientes. |
| **2.2 Usuários, perfis, jornadas e processos administrativos** | **[FATO PARCIAL]** | Há jornadas de login, Painel, Perfil, contratação e administração no código. Mapa integral de papéis, atendimento, reclamações, suporte e processos operacionais não está concluído. |
| **2.3 Módulos, telas, botões, relatórios e fluxos** | **[FATO PARCIAL]** | Inventário de código e correções da oferta realizados. Falta matriz de funcionamento observada em Preview para cada módulo. |
| **2.4 Separação entre real, parcial, simulado, planejado e inexistente** | **[FATO PARCIAL]** | Open Finance indisponível; maquininhas com simulação; voz por navegador; WhatsApp prepara mensagem; P.E.R. analítico baseado em lançamentos; contratação bloqueada até documentos aprovados. A matriz completa ainda depende de validação runtime de todas as telas/ações. |
| **2.5 Planos, preços, trial, cobrança, cancelamento** | **[FATO PARCIAL]** | Três valores/planos alinhados ao backend; período de até 30 dias e recorrência mensal documentados no fluxo. Resumo/aceite versionado e gate fail-closed foram implementados. Falta teste runtime de contratação e cancelamento em contas Sandbox descartáveis e revisão final das condições comerciais/contratuais. |
| **2.6 Suporte, administração, privacidade, consentimento e comunicação** | **[FATO PARCIAL]** | Aviso revisado e minutas criadas. O e-mail exibido no código precisa ter titularidade, recebimento, responsável, monitoramento e prazo de resposta confirmados. Não há SLA operacional aprovado. |
| **2.7 Regras financeiras, cálculos, entradas, saídas e efeitos** | **[FATO PARCIAL]** | Regras centrais do P.E.R. e do cálculo de ponto de equilíbrio foram inspecionadas; faltam validação com casos contábeis reais, persistência multidispositivo das premissas e fluxo verificável de confirmação de recuperação. |
| **2.8 Requisitos legais, operacionais e comerciais para lançamento** | **[FATO PARCIAL / BLOQUEADOR]** | Requisitos de LGPD, CDC e contratação eletrônica identificados para revisão. Não existe parecer jurídico final, identidade do fornecedor preenchida, inventário completo de dados/operadores, retenção e transferências aprovados. |

## 5. Pendências remanescentes e critérios de encerramento

### P0 — identidade empresarial e aprovação documental
**Dependência do responsável pelo negócio:** informar e confirmar razão social, CNPJ, endereço físico, titular do domínio/marca, representante responsável, canal de atendimento e canal de privacidade/encarregado. Esses dados não estão disponíveis de forma suficientemente comprovada no repositório e não podem ser inventados.

**Critério de encerramento:** campos preenchidos, titularidade e canais verificados; Termos e Aviso revistos por profissional habilitado; versões finais publicadas em URLs estáveis; aprovação formal registrada. Somente depois disso poderão ser configuradas as variáveis de aprovação do checkout.

### P0 — mapa de dados e direitos do titular
**Pendência:** completar mapa por campo/tabela/evento, finalidade, base legal, destinatário, sistema/ambiente, região, retenção e descarte; verificar contratos/DPA e subprocessadores de Supabase, Vercel, Resend, Asaas e fornecedor de reconhecimento de voz; confirmar transferências internacionais; testar acesso, correção, exportação e exclusão local/remota/backup.

**Critério de encerramento:** inventário aprovado, aviso fiel ao comportamento, fluxo de titular testado, retenção/contratos registrados e processo de incidente com responsáveis definidos.

### P1 — suporte e cancelamento
**Pendência:** testar recebimento real no canal de suporte/privacidade, definir horário e prazo de resposta, protocolo e escalonamento. Executar teste de cancelamento apenas com conta e assinatura descartáveis no Sandbox, após autorização operacional específica.

**Critério de encerramento:** canal monitorado e atendimento documentado; cancelamento de ponta a ponta comprovado sem afetar conta/assinatura de usuário real.

### P1 — P.E.R. como mecanismo operacional
**Pendência:** avaliar persistência remota e sincronização das premissas de ponto de equilíbrio; desenhar trilha de ações (alerta, revisão, ação escolhida, evidência, confirmação e valor recuperado), preservando validação humana e evitando declarar recuperação sem prova.

**Critério de encerramento:** testes de cálculos e casos-limite, isolamento por conta, persistência entre dispositivos e trilha de evidência por ação.

### P1/P2 — dependências das fases seguintes
- **Fase 3:** gate aprovado com ressalvas; continuam lacunas históricas de Firebase/Google Cloud, possível referência a chave histórica e histórico de Hosting. Dependem de acesso administrativo ao Google Cloud e Vercel; não foram encerradas neste trabalho.
- **Fase 4:** falta Preview conectado à nova branch, matriz completa de funcionamento, CRUD/sincronização multidispositivo e testes runtime pós-alteração. A nova branch não tem variáveis Vercel próprias; nenhuma credencial foi copiada ou configurada.
- **Fase 5:** faltam testes dinâmicos com dois JWTs reais para IDOR/BOLA, replay/concorrência em runtime, validação de CSP efetivo, backup/restauração e plano de incidentes. A correção de fallback do cliente Supabase também permanece pendente.
- **Open Finance:** continua indisponível. Uma futura integração depende de parceiro participante/habilitado, contrato, consentimento próprio, avaliação de segurança e homologação regulatória/técnica adequada. Não foi simulada como conexão real.

## 6. Benchmark competitivo e decisão de incorporação

A benchmarkagem documental preliminar permanece como base para avaliação seletiva de práticas de Conta Azul, Omie, Granatum, Nibo, Serasa Descomplica, Asaas e Bling. Não é uma cópia dos concorrentes nem validação prática de cada produto.

A incorporação deve continuar subordinada ao P.E.R., compatibilidade técnica, adequação ao público, equilíbrio de complexidade, segurança, transparência, custo de manutenção e prova de valor. Cada prática deve ser classificada como INCORPORAR, ADAPTAR, MANTER COMO REFERÊNCIA, POSTERGAR ou NÃO INCORPORAR, com justificativa e critério de aceite.

## 7. Decisão sobre o gate

**RESULTADO: FASE 2 AINDA ABERTA — NÃO APROVADA PARA ENCERRAMENTO.**

O Mapa de Negócio e Produto foi aprovado pelo usuário como base de trabalho. Foram corrigidas inconsistências de oferta e adicionados controles fail-closed de contratação, minutas internas e testes automatizados. Porém, permanecem pendências P0 que dependem de identificação empresarial real, aprovação jurídica, mapa de dados e canais de suporte/privacy confirmados. Não é tecnicamente nem documentalmente correto converter essas ausências em “resolvido”.

**Próxima sequência conforme o Plano Mestre:** concluir o gate da Fase 2; depois prosseguir com a Fase 3 e os gates subsequentes conforme a ordem oficial, carregando as ressalvas. Não pular fases.

## 8. Operações não realizadas

- Nenhum deployment Preview ou produção.
- Nenhum merge para `main`, PR, promoção ou publicação.
- Nenhuma alteração de variáveis Vercel, secrets, DNS ou aliases.
- Nenhuma alteração de projeto, configuração, banco, RLS ou migrations Supabase.
- Nenhuma chamada de cobrança, assinatura, cancelamento ou reembolso.
- Nenhum webhook POST.
- Nenhuma operação Firebase/Google Cloud.
- Produção permaneceu intocada.

**Conclusão:** a branch de homologação passou no CI e agora impede novas contratações enquanto documentos e identidade empresarial estiverem em minuta/sem aprovação. A correção melhora a segurança comercial e a veracidade da oferta, mas não elimina as dependências externas nem encerra formalmente a Fase 2.


## 10. Atualização de evidências — 10/12/2026, revisão final da rodada

**Head da branch:** `4425602dd1dc6a992387404325d59ef493b592ed`  
**GitHub Actions:** workflow `48553515903` — `success`.  
**Etapas:** instalação locked; verificação de rotas Vercel; verificação do manifesto de migrations; TypeScript; suíte automatizada completa; build.  
**Ambiente:** nenhuma implantação foi criada.

### 10.1 P.E.R. — persistência preparada, não ativada no banco remoto

- O componente lê as premissas de `per_user_settings` por `user_id`, mantém cache local por usuário e exibe estados de carregamento, sincronização e falha.
- Valores vazios são convertidos em SQL `NULL`; valores numéricos são gravados como numeric; valores negativos/inválidos não são enviados.
- Testes cobrem leitura numérica, fallback local, isolamento de cache por usuário, salvamento, valores vazios e rejeição de negativos.
- A migration `20261210130000_create_per_user_settings_with_rls.sql` cria a tabela, RLS com `auth.uid() = user_id` em `USING` e `WITH CHECK`, revoga `PUBLIC/anon` e concede apenas operações necessárias a `authenticated`.
- A migration está na branch e no manifesto, mas não está aplicada. A consulta read-only ao projeto Supabase homologação confirmou histórico remoto até `20261209185050`, sem `20261210130000`. Portanto, o estado de sincronização entre dispositivos ainda não foi comprovado em execução real.

### 10.2 Estado remoto Supabase — leitura somente

- Projeto `eerqeimqzkgdpvutjfhm`: `ACTIVE_HEALTHY`, região `sa-east-1`, PostgreSQL 17.11.
- Security Advisor: `auth_leaked_password_protection` permanece warning; proteção nativa contra senhas vazadas está desativada. A documentação Supabase indica disponibilidade desse recurso no plano Pro ou superior. A política local de senha/consulta HIBP do repositório não equivale a essa configuração nativa do Supabase Auth.
- Advisor `rls_enabled_no_policy` na tabela `api_user_rate_limits`: informação, não classificada como vulnerabilidade confirmada. A migration existente revoga privilégios de `PUBLIC/anon/authenticated` e concede acesso somente a `service_role`; a ausência de policy para clientes é intencional para essa tabela de servidor. Revalidar os grants após qualquer alteração futura.
- Não houve DDL, migration, policy, grant, mudança de Auth setting ou escrita no banco remoto nesta rodada.

### 10.3 Suporte e contato

O formulário agora esclarece que a referência gerada é local, não número de ticket; removeu o número virtual de WhatsApp configurável em localStorage e informa que o botão apenas abre o aplicativo de e-mail do usuário. Não há ticket criado no servidor, nem confirmação de entrega/recebimento, nem SLA. O endereço `contato@copilotofinanc.app.br` permanece não verificado por ausência de caixa postal conectada e teste real. Hostinger Mail e Gmail foram identificados como opções de conexão, mas nenhuma conta foi conectada ou mensagem enviada.

### 10.4 Vercel, Preview, Asaas e produção

- A consulta de variáveis Vercel filtrada pela branch retornou zero variáveis vinculadas a `homologacao/f2-verdade-oferta-2026-12-10`.
- Não foi criado Preview nem deployment; a integração runtime do P.E.R. e as telas atualizadas não foram verificadas em navegador/serviços conectados.
- Cancelamento Asaas foi revisado e possui testes automatizados com mocks, mas continua sem teste ponta a ponta em conta descartável Sandbox.
- Não foram criadas cobranças/assinaturas, não foi cancelada assinatura, não houve webhook POST, não houve chamada de Open Finance, não houve alteração de DNS/secrets/environment, nenhum merge/PR/promoção e produção permaneceu intocada.

### 10.5 Decisão do gate

**A Fase 2 permanece aberta.** A rodada mais recente passa no CI e melhora a precisão comercial, a proteção do checkout e a preparação da sincronização do P.E.R. Mas não substitui aplicação/teste da migration, confirmação de suporte, aprovação contábil/jurídica, teste real de cancelamento ou controle de convidados para piloto fechado. A Fase 3 também permanece sujeita às ressalvas históricas documentadas; não iniciar a validação ampla da Fase 4/5 como substituição dessas pendências.


### 10.6 Acesso de piloto — ressalva confirmada no frontend

- O fluxo de link mágico chama `signInWithOtp` com `shouldCreateUser: false`, portanto esse caminho não cria contas novas.
- O botão Google OAuth permanece habilitado no frontend. O estado global de `disable_signup`/provisionamento no Supabase Auth não foi consultado nesta rodada. Assim, não é possível afirmar que o login Google só permitirá contas previamente convidadas.
- Não foi implementada allowlist servidor/RLS para piloto. Não divulgar ou chamar a versão de “beta fechado por convite” antes de confirmar a configuração Auth e/ou implementar um gate de convite que cubra também OAuth e operações diretas do Data API.
- O botão Google não foi desativado para evitar quebra de acesso do administrador/usuário existente sem plano de migração e teste.
