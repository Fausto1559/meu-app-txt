-- Per-user API limiter for authenticated browser and administrative endpoints.
-- One row per account; the primary-key upsert serializes concurrent requests.
create table if not exists public.api_user_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null default 1
    check (request_count between 1 and 101),
  updated_at timestamptz not null default now()
);

alter table public.api_user_rate_limits enable row level security;

revoke all on table public.api_user_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.api_user_rate_limits to service_role;

create or replace function public.consume_user_api_rate_limit(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window_started_at timestamptz;
  v_request_count integer;
begin
  if p_user_id is null then
    raise exception 'p_user_id is required' using errcode = '22023';
  end if;

  v_window_started_at :=
    to_timestamp(floor(extract(epoch from clock_timestamp()) / 60) * 60);

  insert into public.api_user_rate_limits (
    user_id, window_started_at, request_count, updated_at
  )
  values (p_user_id, v_window_started_at, 1, clock_timestamp())
  on conflict (user_id) do update
    set window_started_at = excluded.window_started_at,
        request_count = case
          when public.api_user_rate_limits.window_started_at = excluded.window_started_at
            then least(public.api_user_rate_limits.request_count + 1, 101)
          else 1
        end,
        updated_at = clock_timestamp()
  returning request_count into v_request_count;

  return v_request_count <= 100;
end;
$$;

revoke all on function public.consume_user_api_rate_limit(uuid) from public, anon, authenticated;
grant execute on function public.consume_user_api_rate_limit(uuid) to service_role;

comment on table public.api_user_rate_limits is
  'Servidor: contador por UUID para limitar endpoints autenticados a 100 chamadas por minuto.';
comment on function public.consume_user_api_rate_limit(uuid) is
  'Incrementa atomicamente o bucket do minuto atual; permite somente as primeiras 100 chamadas por usuário.';
