# Homologação de e-mail transacional nacional — Madmail

**Data da revisão:** 2026-12-19  
**Escopo:** somente homologação; nenhuma alteração em produção, DNS, conta de fornecedor ou configuração SMTP foi executada por este commit.

## 1. Decisão técnica preliminar

Selecionar **Madmail Basic (N49 Tecnologia)** como primeira candidata nacional para substituir o Resend no fluxo de autenticação, condicionada aos critérios de segurança, transferência internacional e limite de custo deste documento.

A escolha substitui a preferência anterior pela Brevo para esta homologação porque o Madmail é operado por empresa brasileira e publica DPA e lista própria de suboperadores. A Brevo permanece alternativa de contingência europeia, não a primeira escolha.

### Oferta pública do plano Basic transacional

Na página oficial de preços consultada em 2026-12-19, Madmail anuncia:

- R$ 0 por mês;
- 3.000 e-mails transacionais por mês;
- envio via API e SMTP;
- 1 domínio e 1 usuário;
- logs e lista de supressão;
- infraestrutura AWS / Amazon SES;
- cartão não exigido para iniciar o Basic.

Fontes:
- https://www.madmail.com.br/precos/
- https://www.madmail.com.br/legal/termos-de-uso/

**A condição de custo zero ainda precisa de confirmação operacional:** o fornecedor deve confirmar por escrito que, ao atingir 3.000 envios, o Basic bloqueia/recusa os envios excedentes sem cobrança, sem upgrade automático, sem excedente tarifado e sem conversão automática para plano pago. Não cadastrar cartão nem método de pagamento enquanto isso não estiver confirmado.

## 2. Inventário do fluxo de autenticação no código

[FATO CONFIRMADO — branch-base `homologacao/p127-per-experiencia-2026-12-15`, commit `c56949b8e5e1cf0330510e45e6a66a2342811eb9`]

- O cliente é `@supabase/supabase-js`.
- O login por link mágico chama `supabase.auth.signInWithOtp()` em `src/App.tsx`.
- Os fluxos de e-mail são executados pelo Supabase Auth; não há necessidade de instalar SDK do Madmail no frontend para este fluxo.
- `package.json` não declara a dependência `resend`.
- A cópia de privacidade de `src/App.tsx` ainda cita Resend entre os fornecedores. Ela só deve ser atualizada depois que a configuração real de homologação for alterada e validada.

**Conclusão:** a troca de provedor de Auth é principalmente uma configuração SMTP no projeto Supabase de homologação, e não uma reconstrução do login.

## 3. Projetos Supabase — separação de ambientes

[FATO CONFIRMADO por leitura do conector Supabase em 2026-12-19]

| Ambiente | Projeto | Região | Situação |
|---|---|---|---|
| Homologação | `eerqeimqzkgdpvutjfhm` | `sa-east-1` — São Paulo | `ACTIVE_HEALTHY` |
| Produção | `genbxhvhmrgyflptnrpi` | `us-west-2` — Estados Unidos | `ACTIVE_HEALTHY` |

A configuração Madmail será aplicada somente ao projeto de homologação. Produção e seu provedor atual permanecem inalterados até aprovação separada, após teste completo.

## 4. Localização e transferência internacional — Madmail

### O que os documentos públicos declaram

A N49 Tecnologia, CNPJ 10.911.509/0001-40, informa ser a operadora do Madmail. O DPA vigente desde 13/08/2026 separa:
- Dados do Cliente (destinatários, endereços de e-mail, nomes, variáveis, corpo das mensagens, eventos de entrega, IPs e user agents), para os quais a N49 declara atuar como operadora;
- Dados de Conta e Uso do próprio cliente, para os quais a N49 declara atuar como controladora independente.

A lista pública de suboperadores, atualizada em 15/08/2026, informa:
- AWS / Amazon SES: envio/recebimento de e-mails e infraestrutura em nuvem; localização indicada: Brasil e Estados Unidos;
- EVEO S.A.: hospedagem da plataforma; Brasil;
- Cloudflare: DNS, proxy e WAF; Estados Unidos / rede global.

A N49 declara na seção 13.2 do DPA que só realizará transferências internacionais apoiadas em mecanismo válido do art. 33 da LGPD e Resolução CD/ANPD 19/2024, incluindo cláusulas-padrão brasileiras celebradas com os suboperadores envolvidos. A seção 13.4 declara compromissos de proteção compatíveis com a LGPD para suboperadores estrangeiros.

Fontes oficiais do fornecedor:
- https://www.madmail.com.br/legal/dpa/
- https://www.madmail.com.br/legal/suboperadores/
- https://www.madmail.com.br/legal/termos-de-uso/

### O que ainda deve ser exigido antes de liberar e-mails reais

A declaração no DPA é positiva, mas o dossiê do Copiloto deve conter resposta escrita da N49 e, quando disponível, evidência contratual de que as cláusulas-padrão da ANPD foram incorporadas aos contratos com os suboperadores estrangeiros relevantes.

Solicitar confirmação específica de:
1. Região AWS SES que atenderá a conta do Copiloto. A AWS publica endpoint SMTP em São Paulo (`email-smtp.sa-east-1.amazonaws.com`); solicitar uso de `sa-east-1` para o projeto e confirmação de que mensagens e registros não serão roteados para SES nos EUA, salvo mecanismo e justificativa documentados.
2. Quais campos (endereço do destinatário, corpo, link mágico/token, IP, user agent e eventos de entrega) são transmitidos ou acessíveis a AWS, Cloudflare e outros suboperadores.
3. Que mecanismos jurídicos válidos cobrem cada transferência posterior aos EUA, com confirmação expressa da incorporação das cláusulas-padrão brasileiras aplicáveis, não apenas uma declaração genérica de conformidade.
4. Se Cloudflare recebe apenas metadados de conexão ou também conteúdo de requisição SMTP/API no caminho efetivamente usado.
5. Onde ficam os logs, por quanto tempo, quem pode acessá-los e quais dados são retidos em backup.
6. Se há failover internacional e como impedir que conteúdo de mensagens do Copiloto seja encaminhado para região estrangeira sem mecanismo válido.
7. Confirmação formal de que o plano Basic para em 3.000 mensagens/mês sem cobranças excedentes nem upgrade automático.
8. Endpoint SMTP, porta, tipo de TLS, usuário e formato da credencial SMTP aplicáveis à conta.

Não enviar extratos, saldos, CPF ou dados financeiros de clientes por e-mail de autenticação. O fluxo deve conter apenas o endereço necessário e a mensagem mínima de acesso, lembrando que o link mágico contém um token temporário de autenticação.

## 5. Configuração proposta — ainda não aplicada

Remetente sugerido, sujeito à disponibilidade e à autenticação do domínio:

- Subdomínio exclusivo proposto: `transacional.copilotofinanc.app.br`
- Remetente proposto: `nao-responda@transacional.copilotofinanc.app.br`
- Projeto Supabase alvo: `eerqeimqzkgdpvutjfhm` (homologação)

O subdomínio foi escolhido para não sobrescrever MX, SPF, DKIM ou registros atuais da raiz e para não substituir registros históricos do Resend. Não criar nem alterar DNS até receber a lista exata de registros gerados pelo Madmail e comparar com a zona atual.

Credenciais SMTP devem ser guardadas somente no painel Supabase Auth ou no mecanismo seguro suportado pelo fornecedor. Não gravar chaves ou senhas no GitHub, frontend, arquivos de projeto ou conversa.

### Ordem de configuração

1. Abrir conta Madmail Basic sem cartão e salvar os termos/DPA aceitos.
2. Confirmar por escrito limite rígido e as questões de localização/transferência acima.
3. Adicionar o subdomínio na conta Madmail e obter os registros DNS exatos (SPF/DKIM e demais registros que o fornecedor exigir).
4. Comparar cada registro com a zona DNS existente; adicionar apenas os registros específicos do subdomínio, sem substituir registros raiz ou do Resend.
5. Verificar a autenticação do domínio no painel Madmail.
6. Configurar SMTP personalizado exclusivamente no projeto Supabase `eerqeimqzkgdpvutjfhm`, em Authentication → SMTP Settings.
7. Usar porta, host, TLS e credenciais fornecidos oficialmente pela Madmail; não presumir host nem senha.
8. Ajustar o limite de e-mail do Supabase Auth conscientemente. Na documentação atual do Supabase, o SMTP interno tem limite de 2 mensagens/hora; o SMTP personalizado via painel permite configurar o limite. Não elevar limite sem necessidade, proteção antispam e confirmação do volume contratado.
9. Manter Resend e configurações de produção intactos durante a homologação.

## 6. Testes de aceitação obrigatórios

- E-mail enviado para endereço externo que não seja membro da organização Supabase.
- Link mágico recebido na caixa principal, não apenas aceito pelo SMTP.
- Link abre o domínio correto e autentica a conta correta.
- Link expirado e link já usado não concedem nova sessão.
- Reenvio respeita o cooldown e não dispara duplicatas.
- Erro SMTP, bounce, quota atingida e indisponibilidade são tratados sem declarar entrega não comprovada.
- O teste não revela token, segredo, corpo de e-mail ou dado de outro usuário em logs.
- Os 30 dias de trial, acesso, checkout e Asaas permanecem inalterados.
- Nenhuma configuração de SMTP é aplicada à produção.

Só considerar a etapa aprovada quando houver evidência de entrega real e login concluído em homologação, além da confirmação contratual/regional.

## 7. Pendências externas que não podem ser encerradas apenas pelo GitHub

| Pendência | Responsável / condição de encerramento |
|---|---|
| Criar conta Madmail Basic | Titular da conta do Copiloto; cadastro sem cartão |
| Receber resposta sobre SES `sa-east-1`, rotas EUA, Cloudflare e retenção | N49 / Madmail |
| Comprovar cláusulas-padrão brasileiras assinadas com suboperadores no exterior | N49 / Madmail |
| Confirmar limite rígido de 3.000 e ausência de cobrança | N49 / Madmail |
| Gerar e validar SPF/DKIM | Madmail e administrador do DNS |
| Gravar SMTP no Supabase Auth de homologação | Administrador autenticado do Supabase |
| Enviar e receber teste real | Homologação com destinatário externo |
| Atualizar aviso de privacidade para refletir fornecedores efetivamente ativos | Só após validação da configuração |
| Migrar produção / retirar Resend da produção | Não autorizado nesta etapa; exige evidência de homologação e autorização específica |

## 8. Regra de encerramento

A homologação nacional do e-mail não equivale à conformidade integral do Copiloto. Ela fecha apenas o fluxo de e-mail quando localização, transferências, contrato, limite de custo, DNS, SMTP e testes forem comprovados. O projeto Supabase de produção permanece em `us-west-2` e a hospedagem e demais subprocessadores continuam no inventário geral de transferências internacionais.
