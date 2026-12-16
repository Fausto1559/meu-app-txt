-- P127 homologation only: atomically keep the legacy snapshot and a normalized,
-- user-scoped ledger projection in sync. Historical JSON remains available for audit.
create table if not exists public.financial_record_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  record_id text not null,
  record_type text not null,
  is_demo boolean not null default false,
  is_active boolean not null default true,
  record_data jsonb not null check (jsonb_typeof(record_data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, record_id)
);

create index if not exists financial_record_entries_user_active_type_idx
  on public.financial_record_entries (user_id, is_active, record_type);

create table if not exists public.financial_record_entry_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  record_id text not null,
  operation text not null check (operation in ('insert','update','deactivate')),
  previous_data jsonb,
  next_data jsonb,
  changed_at timestamptz not null default now()
);

alter table public.financial_record_entries enable row level security;
drop policy if exists financial_record_entries_select_own on public.financial_record_entries;
create policy financial_record_entries_select_own
  on public.financial_record_entries for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.financial_record_entries from anon, public;
grant select on public.financial_record_entries to authenticated;
alter table public.financial_record_entry_history enable row level security;
alter table public.financial_record_entry_history force row level security;
revoke all on public.financial_record_entry_history from anon, authenticated, public;

-- Backfill is a faithful projection only. Demo flags remain demo; no financial
-- payment, receivable or expense rows are fabricated by this migration.
insert into public.financial_record_entries
  (user_id, record_id, record_type, is_demo, is_active, record_data, created_at, updated_at)
select distinct on (f.user_id, e.value->>'id')
  f.user_id,
  e.value->>'id',
  coalesce(nullif(e.value->>'type',''), 'unknown'),
  e.value->'isDemo' = 'true'::jsonb,
  true,
  e.value,
  coalesce(f.updated_at, now()),
  coalesce(f.updated_at, now())
from public.financial_records f
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(f.records) = 'array' then f.records else '[]'::jsonb end
) with ordinality as e(value, ordinal)
where jsonb_typeof(e.value) = 'object'
  and nullif(btrim(e.value->>'id'),'') is not null
order by f.user_id, e.value->>'id', e.ordinal desc
on conflict (user_id, record_id) do nothing;

create or replace function public.sync_financial_records_snapshot(p_records jsonb)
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
    select 1
    from jsonb_array_elements(p_records) as item(value)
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

  -- Keep an immutable before/after audit trail for changes and logical removals.
  insert into public.financial_record_entry_history
    (user_id, record_id, operation, previous_data, next_data)
  select e.user_id, e.record_id,
         case when incoming.value is null then 'deactivate' else 'update' end,
         e.record_data, incoming.value
  from public.financial_record_entries e
  left join lateral (
    select value
    from jsonb_array_elements(p_records) as item(value)
    where value->>'id' = e.record_id
    limit 1
  ) incoming on true
  where e.user_id = v_user_id
    and e.is_active
    and (incoming.value is null or e.record_data is distinct from incoming.value);

  update public.financial_record_entries e
     set is_active = false, updated_at = now()
   where e.user_id = v_user_id
     and e.is_active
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
         value->'isDemo' = 'true'::jsonb, true, value, now()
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

revoke all on function public.sync_financial_records_snapshot(jsonb) from public, anon;
grant execute on function public.sync_financial_records_snapshot(jsonb) to authenticated;
