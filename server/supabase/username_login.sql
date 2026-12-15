begin;
-- All existing accounts already have valid, unique usernames. Fail closed on drift.
lock table sales_intelligence.employees in share row exclusive mode;
alter table sales_intelligence.employees add constraint employees_username_format
 check (username ~ '^[a-z0-9._-]{3,40}$');
create unique index employees_username_ci on sales_intelligence.employees(lower(username));

create function public.sales_login_identity(p_username text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.auth_id,'email',u.email,'epoch',e.epoch)
 from sales_intelligence.employees e
 join sales_intelligence.accounts a on a.employee_id=e.id
 join auth.users u on u.id=a.auth_id
 where lower(e.username)=lower(trim(p_username)) and e.is_active and u.email is not null
$$;
revoke all on function public.sales_login_identity(text) from public,anon,authenticated;
grant execute on function public.sales_login_identity(text) to service_role;

-- One-time bootstrap authorized by the account owner. No Auth writes.
do $$
declare
 prior sales_intelligence.employees;
 promoted sales_intelligence.employees;
begin
 select e.* into strict prior from sales_intelligence.employees e
 join sales_intelligence.accounts a on a.employee_id=e.id
 join auth.users u on u.id=a.auth_id
 where u.email='mrlanguages62@gmail.com' for update of e;
 if prior.username<>'joaopugliesi' or prior.role<>'sale' or not prior.is_active
    or exists(select from sales_intelligence.employees where role='leader') then
  raise exception 'Unexpected initial leader state';
 end if;
 update sales_intelligence.employees set username='mrlanguages62',role='leader',
  updated_at=now(),updated_by=prior.id where id=prior.id returning * into promoted;
 insert into sales_intelligence.revisions(actor,entity,previous,current_value)
 values(prior.id,'edit:'||prior.id,to_jsonb(prior)-'epoch',
  (to_jsonb(promoted)-'epoch')||jsonb_build_object('reason','Migração autorizada pelo titular para atribuição inicial de líder'));
end $$;
commit;
