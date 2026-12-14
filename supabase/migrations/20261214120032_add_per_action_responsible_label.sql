-- Allow the account owner to record a human-readable task assignee without granting system access.
-- This is an operational label only; it does not create an authenticated team member.
begin;

alter table public.per_actions
  add column if not exists responsible_label text;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.per_actions'::regclass
      and conname='per_actions_responsible_label_length_check'
  ) then
    alter table public.per_actions
      add constraint per_actions_responsible_label_length_check
      check (responsible_label is null or length(btrim(responsible_label)) between 1 and 120);
  end if;
end
$constraint$;

create or replace function public.finance_update_per_action_with_responsible(
  p_user_id uuid,
  p_action_id uuid,
  p_status text,
  p_due_at timestamptz,
  p_next_step text,
  p_responsible_label text
)
returns jsonb
language plpgsql
security invoker
set search_path=pg_catalog,public
as $function$
declare
  v_before public.per_actions%rowtype;
  v_after public.per_actions%rowtype;
  v_responsible_label text := nullif(btrim(coalesce(p_responsible_label,'')),'');
begin
  if p_user_id is null then
    raise exception 'AUTHENTICATED_USER_REQUIRED' using errcode='42501';
  end if;
  if p_status not in ('to_do','in_progress','waiting_third_party','waiting_confirmation','completed','canceled','not_executable') then
    raise exception 'PER_ACTION_STATUS_INVALID' using errcode='22023';
  end if;
  if v_responsible_label is not null and length(v_responsible_label)>120 then
    raise exception 'PER_ACTION_RESPONSIBLE_LABEL_INVALID' using errcode='22023';
  end if;

  select * into v_before
    from public.per_actions
   where id=p_action_id and user_id=p_user_id
   for update;
  if not found then
    raise exception 'PER_ACTION_NOT_FOUND' using errcode='P0002';
  end if;
  if p_status='completed' and not exists (
    select 1 from public.per_occurrences o
     where o.id=v_before.occurrence_id
       and o.user_id=p_user_id
       and o.status='resolved'
  ) then
    raise exception 'PER_ACTION_RESULT_REQUIRED' using errcode='P0001';
  end if;

  update public.per_actions
     set status=p_status,
         due_at=p_due_at,
         next_step=nullif(btrim(coalesce(p_next_step,'')),''),
         responsible_label=v_responsible_label,
         updated_at=now()
   where id=p_action_id and user_id=p_user_id
   returning * into v_after;

  insert into public.financial_audit_events(
    user_id,actor_user_id,entity_type,entity_id,event_type,before_data,after_data
  ) values (
    p_user_id,p_user_id,'per_action',p_action_id,'action_updated',
    jsonb_build_object(
      'status',v_before.status,
      'due_at',v_before.due_at,
      'next_step',v_before.next_step,
      'responsible_label',v_before.responsible_label
    ),
    jsonb_build_object(
      'status',v_after.status,
      'due_at',v_after.due_at,
      'next_step',v_after.next_step,
      'responsible_label',v_after.responsible_label
    )
  );

  return jsonb_build_object(
    'action_id',v_after.id,
    'status',v_after.status,
    'responsible_label',v_after.responsible_label
  );
end;
$function$;

revoke all on function public.finance_update_per_action_with_responsible(uuid,uuid,text,timestamptz,text,text)
  from public,anon,authenticated;
grant execute on function public.finance_update_per_action_with_responsible(uuid,uuid,text,timestamptz,text,text)
  to service_role;

commit;
