-- Harden the P127 ledger sync boundary and make audit-table denial explicit.
-- The exposed RPC remains SECURITY INVOKER; its privileged implementation lives
-- in the non-exposed private schema and scopes all writes to auth.uid().

create or replace function private.sync_financial_records_snapshot(p_records jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_count integer;
  v_invalid boolean;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception 'RECORDS_MUST_BE_ARRAY' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) > 5000 then
    raise exception 'TOO_MANY_RECORDS' using errcode = '22023';
  end if;

  select exists (
    select 1 from jsonb_array_elements(p_records) as item(value)
    where jsonb_typeof(value) <> 'object'
       or nullif(btrim(value->>'id'),'') is null
  ) into v_invalid;
  if v_invalid then
    raise exception 'INVALID_RECORD_ID' using errcode = '22023';
  end if;
  if exists (
    select 1 from (
      select value->>'id' as id
      from jsonb_array_elements(p_records) as item(value)
      group by value->>'id' having count(*) > 1
    ) duplicates
  ) then
    raise exception 'DUPLICATE_RECORD_ID' using errcode = '23505';
  end if;

  insert into public.financial_record_entry_history
    (user_id, record_id, operation, previous_data, next_data)
  select e.user_id, e.record_id,
         case when incoming.value is null then 'deactivate' else 'update' end,
         e.record_data, incoming.value
  from public.financial_record_entries e
  left join lateral (
    select value from jsonb_array_elements(p_records) as item(value)
    where value->>'id' = e.record_id limit 1
  ) incoming on true
  where e.user_id = v_user_id and e.is_active
    and (incoming.value is null or e.record_data is distinct from incoming.value);

  update public.financial_record_entries e
     set is_active = false, updated_at = now()
   where e.user_id = v_user_id and e.is_active
     and not exists (
       select 1 from jsonb_array_elements(p_records) as item(value)
       where value->>'id' = e.record_id
     );

  insert into public.financial_record_entry_history
    (user_id, record_id, operation, previous_data, next_data)
  select v_user_id, value->>'id', 'insert', null, value
  from jsonb_array_elements(p_records) as item(value)
  where not exists (
    select 1 from public.financial_record_entries e
    where e.user_id = v_user_id and e.record_id = value->>'id'
  );

  insert into public.financial_record_entries
    (user_id, record_id, record_type, is_demo, is_active, record_data, updated_at)
  select v_user_id, value->>'id', coalesce(nullif(value->>'type',''),'unknown'),
         coalesce(value->'isDemo' = 'true'::jsonb, false), true, value, now()
  from jsonb_array_elements(p_records) as item(value)
  on conflict (user_id, record_id) do update
    set record_type = excluded.record_type,
        is_demo = excluded.is_demo,
        is_active = true,
        record_data = excluded.record_data,
        updated_at = now();

  insert into public.financial_records (user_id, records, updated_at)
  values (v_user_id, p_records, now())
  on conflict (user_id) do update
    set records = excluded.records, updated_at = excluded.updated_at;

  v_count := jsonb_array_length(p_records);
  return jsonb_build_object('ok', true, 'records', v_count);
end;
$$;

revoke all on function private.sync_financial_records_snapshot(jsonb) from public, anon;
grant execute on function private.sync_financial_records_snapshot(jsonb) to authenticated;

create or replace function public.sync_financial_records_snapshot(p_records jsonb)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private
as $$
  select private.sync_financial_records_snapshot(p_records);
$$;

revoke all on function public.sync_financial_records_snapshot(jsonb) from public, anon;
grant execute on function public.sync_financial_records_snapshot(jsonb) to authenticated;

drop policy if exists financial_record_entry_history_deny_clients
  on public.financial_record_entry_history;
create policy financial_record_entry_history_deny_clients
  on public.financial_record_entry_history
  for all
  to anon, authenticated
  using (false)
  with check (false);

create index if not exists financial_record_entry_history_user_id_idx
  on public.financial_record_entry_history (user_id);
