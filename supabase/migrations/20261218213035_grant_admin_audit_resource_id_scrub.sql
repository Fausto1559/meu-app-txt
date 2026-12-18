-- The audit event remains intact; only the direct object reference to a deleted
-- Auth UUID may be cleared by the server-side privacy deletion flow.
-- Do not grant table-wide UPDATE or modify action/result/admin_user_id/created_at.
grant update (resource_id) on table public.admin_audit_logs to service_role;

do $$
begin
  if not has_column_privilege('service_role', 'public.admin_audit_logs', 'resource_id', 'UPDATE') then
    raise exception 'service_role resource_id column update privilege was not applied';
  end if;
  if has_table_privilege('service_role', 'public.admin_audit_logs', 'UPDATE') then
    raise exception 'service_role unexpectedly received table-wide UPDATE privilege';
  end if;
  if has_column_privilege('service_role', 'public.admin_audit_logs', 'result', 'UPDATE')
     or has_column_privilege('service_role', 'public.admin_audit_logs', 'action', 'UPDATE')
     or has_column_privilege('service_role', 'public.admin_audit_logs', 'admin_user_id', 'UPDATE')
     or has_column_privilege('service_role', 'public.admin_audit_logs', 'created_at', 'UPDATE') then
    raise exception 'service_role unexpectedly received UPDATE on protected audit columns';
  end if;
end;
$$;
