# Fechamento técnico e documental — Copiloto Financeiro

**Atualização: 18/12/2026 — homologação P127**

Este checklist separa fatos técnicos observados, testes informados pelo responsável e itens que ainda exigem decisão baseada em evidência. Não usar pendência documental como justificativa para repetir testes já executados.

## Estado técnico registrado no repositório

- Aceite explícito e versionado de Termos de Uso e Política de Privacidade.
- Registro do aceite no servidor antes de qualquer operação de checkout Asaas.
- O checkout recusa a contratação se faltar aceite, versão vigente ou perfil legal válido.
- A tabela de aceites permanece protegida por RLS: clientes anon/authenticated não podem inserir; a escrita é reservada ao backend com chave privilegiada.
- O endpoint de perfil legal do Preview respondeu HTTP 200 em 18/12/2026; os cinco campos obrigatórios passaram pela validação de presença/formato. Isso não atesta a veracidade documental dos dados.
- A tela de checkout apresenta a identificação pública do fornecedor e exige aceite dos documentos vigentes.
- Versões encontradas nos documentos e no código: Termos de Uso e Política de Privacidade `2026-12-13`.
- O checklist anterior registrava CI concluída no commit `8d4036e1536d91bc09849d2afde8967b1408bbc2`: 49 arquivos de teste / 363 testes aprovados, 27 verificações de navegador aprovadas e build concluído. Esse registro é histórico e não substitui a verificação do commit atualmente implantado.
- O responsável informou que já concluiu repetidamente os testes de recebimento de e-mail, suporte e acesso independente por segunda conta. Não solicitar repetição desses testes sem evidência nova e específica de falha.
- O histórico do webhook contém eventos processados. Não há neste checklist evidência de falha atual que justifique gerar cobrança ou evento artificial. Não criar cobranças artificiais.

## Achados documentais/técnicos que permanecem abertos

1. **Data da primeira cobrança antes do aceite:** os Termos prometem que a primeira data será mostrada antes da confirmação. O modal atual informa apenas que a cobrança ocorrerá após o período gratuito e mostra a data concreta somente depois da criação da assinatura. Corrigir o fluxo para calcular e exibir, antes do aceite, a data prevista a partir de `billing_accounts.trial_ends_at` e da mesma regra usada pelo servidor; manter o servidor como autoridade e impedir divergência entre prévia e cobrança efetiva.
2. **Retenção:** a Política atual diz que os dados são mantidos pelo tempo necessário e admite que os prazos específicos por categoria ainda não foram formalizados. Não publicar prazos arbitrários. Antes de fechar este item, mapear tabelas, logs, backups, autenticação, cobrança, aceites e telemetria; identificar retenção efetiva, rotina de exclusão/anonimização e obrigações legais aplicáveis. Só então publicar prazos ou critérios verificáveis por categoria.
3. **Operadores e transferências internacionais:** a Política identifica Supabase, Vercel, Resend e Asaas, mas não documenta o fluxo efetivo de dados, suboperadores, regiões de processamento e mecanismo de transferência aplicável. Conferir configurações e contratos vigentes de cada fornecedor; não presumir localização nem afirmar que toda operação é internacional. Publicar apenas os fluxos confirmados e as salvaguardas efetivamente aplicáveis.
4. **Ressalvas internas nos documentos públicos:** Termos e Política ainda contêm frases de homologação/revisão final. Remover essas notas somente depois de resolver os itens 2 e 3 e concluir a revisão de conteúdo; não transformar uma ressalva em declaração falsa de conformidade.

## Itens não reabrir sem evidência nova

- Recebimento de e-mail mágico e acesso por e-mail/Google: o responsável informou que já realizou e confirmou esses testes.
- Canais de contato e suporte: o responsável informou que já realizou esses testes.
- Segunda conta real: o responsável informou que já realizou o teste independente. Não repetir por mera ausência de um registro nesta checklist.
- Webhook Asaas: há histórico de eventos processados; não criar cobrança artificial nem solicitar reentrega sem necessidade técnica demonstrada.
- Enquadramento municipal: fora do escopo desta rodada, conforme decisão do responsável.

## Controles preservados

- Produção permanece fora do escopo desta homologação.
- Não criar cobranças ou pagamentos artificiais.
- Não implementar provedor externo de cobrança para os clientes do empreendedor nem envio automático de mensagens.
- Não habilitar Open Finance sem integração real autorizada.
- A homologação não habilita Open Finance nem envio automático de mensagens de cobrança.
- Não alterar variáveis, migrações, domínios ou configurações de Production.
- O alerta nativo do Supabase para proteção contra senhas vazadas não autoriza, por si só, upgrade de plano. O projeto mantém verificação própria via Have I Been Pwned com k-anonymity; validar sua cobertura por testes antes de alterar a arquitetura.
- Avisos de índices não utilizados não justificam remoção sem análise de carga e planos de consulta.

## Critério de encerramento

O fechamento técnico-documental exige: (a) prévia da primeira cobrança consistente com a regra do servidor; (b) inventário verificável de retenção e exclusão; (c) inventário dos operadores, fluxos e transferências efetivamente configurados; e (d) revisão final dos documentos após esses levantamentos. Os testes que o responsável já confirmou e o enquadramento municipal não são pendências desta rodada. Production permanece intocada.
