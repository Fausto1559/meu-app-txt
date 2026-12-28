# Evidência histórica — migration 20261124141421

**Classificação:** histórico de produção; não executar.

## Identificação da origem

- Projeto de origem: produção `genbxhvhmrgyflptnrpi`.
- Versão registrada: `20261124141421`.
- Nome registrado: `provision_confirmed_primary_owner_membership`.
- Fonte primária: `supabase_migrations.schema_migrations.statements`.
- Data/hora registrada: `2026-11-24 14:14:21.623477+00` (UTC).
- Tamanho UTF-8 do SQL original: **918 bytes**.
- SHA-256 do SQL original: `1801d072dab09540cf0c92228295fa0b1bd877a1c497871dec8a47a45b24493d`.

## Integridade verificada

Em 2026-12-28, uma consulta somente de leitura ao registro original de produção calculou o SHA-256 diretamente sobre `array_to_string(statements, '')`. O banco retornou 918 bytes e o hash acima.

A cópia integral foi preservada em pacote privado de evidência entregue separadamente. O SQL não foi publicado neste repositório público porque contém um critério de identificação da conta proprietária.

## Corroboração do efeito histórico

As consultas somente de leitura também confirmaram:

- Exatamente uma conta confirmada correspondia ao critério de seleção registrado na migration.
- Existia uma associação `owner` ativa vinculada a usuário existente.
- Existia evento `initial_owner_provisioned`, recurso `admin_memberships`, resultado `success` e `request_id = supabase-migration`, no mesmo instante do provisionamento.
- Homologação possui associação `owner` ativa por fluxo próprio de bootstrap e não registra a versão `20261124141421`.

## Regras de preservação

1. Esta evidência é arquivo histórico, não migration executável.
2. Não mover a cópia SQL para `supabase/migrations/`.
3. Não executar o SQL histórico em homologação nem em instalações novas.
4. Não substituir o arquivo de proteção/documentação existente.
5. Qualquer novo provisionamento deve usar procedimento administrativo separado, autorizado, idempotente e auditado.

## Limite da verificação

A verificação foi exclusivamente de leitura. Nenhuma migration, dado, privilégio, configuração de banco ou implantação foi alterada.
