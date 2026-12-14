# Fechamento jurídico e comercial — Copiloto Financeiro

Status: implementação em homologação; fornecedor ainda não identificado.

## Bloqueios técnicos preparados
- Aceite explícito e versionado de Termos e Política de Privacidade.
- Registro do aceite no servidor antes de qualquer operação Asaas.
- Recusa do checkout se faltar aceite, versão vigente ou perfil legal do fornecedor.
- Perfil público exige nome civil/razão social, CPF/CNPJ válido, endereço físico completo, e-mail de contato e e-mail de suporte.
- A tabela de aceites é server-only: RLS nega anon/authenticated e apenas service_role recebe INSERT.

## Variáveis obrigatórias no Preview/P127
- LEGAL_SUPPLIER_NAME
- LEGAL_SUPPLIER_DOCUMENT
- LEGAL_SUPPLIER_ADDRESS
- LEGAL_CONTACT_EMAIL
- LEGAL_SUPPORT_EMAIL

Não inventar ou preencher CPF, endereço ou caixa de e-mail sem confirmação. Não replicar automaticamente essas variáveis na Production.

## Antes de ativar vendas
1. Confirmar a identidade e endereço reais do fornecedor.
2. Testar recebimento e monitoramento dos canais oficiais.
3. Obter resposta protocolada da Secretaria de Finanças de Valparaíso-SP sobre ISS, cadastro municipal, NFS-e e taxa de licença, inclusive em períodos sem faturamento.
4. Revisão final dos documentos por profissional habilitado.
5. Testar duas contas reais e um evento webhook legítimo em homologação.

## Consulta municipal
Solicitar por escrito: enquadramento de SaaS remoto no item 1.05; possibilidade de inscrição municipal em CPF; incidência de licença sobre atividade residencial sem atendimento presencial; taxa anual e fato gerador sem receita; ISS fixo ou sobre preço; emissão NFS-e; procedimento de IBS/CBS em 2027.
