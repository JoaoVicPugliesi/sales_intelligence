begin;
alter table sales_intelligence.employees
 drop constraint employees_role_check,
 add constraint employees_role_check check(role in ('sale','admin','leader')),
 add username text unique,
 add created_at timestamptz,
 add updated_at timestamptz default now(),
 add created_by bigint references sales_intelligence.employees(id),
 add updated_by bigint references sales_intelligence.employees(id),
 add epoch integer not null default 0;
update sales_intelligence.employees e set username='usuario-'||e.id,
 created_at=(select u.created_at from auth.users u join sales_intelligence.accounts a on a.auth_id=u.id where a.employee_id=e.id);
alter table sales_intelligence.employees alter username set not null, alter created_at set default now();

create function sales_intelligence.guard_leader() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.role='leader' and old.is_active and
 (tg_op='DELETE' or new.role<>'leader' or not new.is_active) then
  perform pg_advisory_xact_lock(83293329);
  if not exists(select from sales_intelligence.employees where role='leader' and is_active and id<>old.id) then
   raise insufficient_privilege using message='Último líder ativo.';
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 if new.role<>old.role or new.is_active<>old.is_active then new.epoch:=old.epoch+1; end if;
 return new;
end $$;
create trigger guard_leader before update or delete on sales_intelligence.employees
 for each row execute function sales_intelligence.guard_leader();

-- Only the backend can invoke this routine. Auth metadata is read through linked employees.
create function public.sales_users(p_auth uuid,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor sales_intelligence.employees;
 prior sales_intelligence.employees;
 result sales_intelligence.employees;
 dest bigint := (p_input->>'id')::bigint;
 wanted text := p_input->>'role';
 alias_name text := lower(trim(p_input->>'username'));
 full_name text := trim(p_input->>'name');
 enabled boolean := (p_input->>'active')::boolean;
 event text;
begin
 if p_op in ('create','edit','reset') then perform pg_advisory_xact_lock(83293329); end if;
 select e.* into actor from sales_intelligence.employees e join sales_intelligence.accounts a on a.employee_id=e.id
 where a.auth_id=p_auth and e.is_active;
 if not found then raise insufficient_privilege; end if;
 if p_op='session' then return to_jsonb(actor.epoch); end if;
 if actor.role not in ('admin','leader') then raise insufficient_privilege; end if;
 if p_op='audit' and actor.role='leader' then
  return (select coalesce(jsonb_agg(to_jsonb(log) order by log.id desc),'[]') from (
   select r.*,e.name from sales_intelligence.revisions r join sales_intelligence.employees e on e.id=r.actor
   where (dest is null or split_part(r.entity,':',2)=dest::text)
   and r.id<coalesce((p_input->>'before')::bigint,9223372036854775807)
   order by r.id desc limit 50) log);
 end if;
 if p_op='list' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'username',e.username,
   'email',u.email,'role',e.role,'active',e.is_active,'last',u.last_sign_in_at,'created',e.created_at) order by e.name),'[]')
   from sales_intelligence.employees e join sales_intelligence.accounts a on e.id=a.employee_id
   join auth.users u on u.id=a.auth_id where dest is null or e.id=dest);
 end if;
 if p_op in ('edit','reset') then
  select * into prior from sales_intelligence.employees where id=dest for update;
  if not found or dest=actor.id or (actor.role='admin' and prior.role<>'sale') then raise insufficient_privilege; end if;
  if p_op='reset' then
   if not prior.is_active then raise insufficient_privilege; end if;
   update sales_intelligence.employees set epoch=epoch+1,updated_by=actor.id,updated_at=now() where id=dest;
   insert into sales_intelligence.revisions(actor,entity,current_value) values(actor.id,'reset:'||dest,'{"initiated":true}');
   return (select to_jsonb(auth_id) from sales_intelligence.accounts where employee_id=dest);
  end if;
 elsif p_op not in ('prepare','create') then raise insufficient_privilege;
 end if;
 if wanted is null or wanted not in ('sale','admin','leader') or (actor.role='admin' and wanted<>'sale') then raise insufficient_privilege; end if;
 if coalesce(alias_name,'') !~ '^[a-z0-9._-]{3,40}$' or coalesce(length(full_name),0) not between 2 and 120 or enabled is null then
  raise invalid_parameter_value using message='Nome, usuário ou situação inválidos.';
 end if;
 if exists(select from sales_intelligence.employees where username=alias_name and id is distinct from prior.id) then
  raise invalid_parameter_value using message='Nome de usuário indisponível.';
 end if;
 if p_op='prepare' then return 'true'; end if;
 if p_op='create' then
  insert into sales_intelligence.employees(name,username,role,is_active,created_by,updated_by)
   values(full_name,alias_name,wanted,enabled,actor.id,actor.id) returning * into result;
  insert into sales_intelligence.accounts values((p_input->>'auth')::uuid,result.id);
  event:='create';
 else
  update sales_intelligence.employees set name=full_name,username=alias_name,role=wanted,is_active=enabled,
   updated_by=actor.id,updated_at=now() where id=dest returning * into result;
  event:='edit';
 end if;
 insert into sales_intelligence.revisions(actor,entity,previous,current_value)
 values(actor.id,event||':'||result.id,to_jsonb(prior)-'epoch',to_jsonb(result)-'epoch');
 return jsonb_build_object('id',result.id);
end $$;
revoke all on function public.sales_users(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.sales_users(uuid,text,jsonb) to service_role;

create or replace function public.sales_workspace(p_auth uuid, p_month date, p_user bigint default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare actor sales_intelligence.employees;
begin
 select e.* into actor from sales_intelligence.accounts a join sales_intelligence.employees e on e.id=a.employee_id
 where a.auth_id=p_auth and e.is_active;
 if not found then raise insufficient_privilege using message='Conta comercial sem vínculo ativo.'; end if;
 if p_user is not null and actor.role not in ('admin','leader') and p_user <> actor.id then
  raise insufficient_privilege using message='Acesso restrito.';
 end if;
 return (
  with people as (
   select e.id,e.name,(e.role='sale' and e.is_active) as active from sales_intelligence.employees e
   where (actor.role in ('admin','leader') and (e.role='sale' or exists(select from sales_intelligence.reports where employee_id=e.id)
    or exists(select from sales_intelligence.targets where employee_id=e.id))) or e.id=actor.id and actor.role::text='sale'
  ), scoped as (
   select id from people where p_user is null or id=p_user
  )
  select jsonb_build_object(
   'user',jsonb_build_object('id',actor.id,'name',actor.name,'role',case when actor.role='sale' then 'consultant' else actor.role end,'epoch',actor.epoch),
   'people',coalesce((select jsonb_agg(to_jsonb(p) order by name) from people p),'[]'),
   'reports',coalesce((select jsonb_agg(jsonb_build_object('user',r.employee_id,'day',r.day,'status',r.status,'version',r.version,'data',r.data,'reason',r.reason,'diary',r.diary,'submittedAt',r.submitted_at,'updatedAt',r.updated_at) order by day,employee_id)
    from sales_intelligence.reports r join scoped s on s.id=r.employee_id where r.day>=p_month and r.day<p_month+interval '1 month'),'[]'),
   'goals',coalesce((select jsonb_agg(jsonb_build_object('user',t.employee_id,'metric',t.metric,'target',t.target)) from sales_intelligence.targets t join scoped s on s.id=t.employee_id where t.month=p_month),'[]')
  )
 );
end $$;

create or replace function public.sales_write(p_auth uuid,p_kind text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 actor sales_intelligence.employees;
 old_report sales_intelligence.reports;
 new_report sales_intelligence.reports;
 old_target sales_intelligence.targets;
 owner_id bigint;
 report_day date;
 report_version integer;
 report_status text;
 values_json jsonb;
 correction text;
 metric_id text;
 target_value integer;
 target_month date;
 diary_value jsonb;
 action text := p_input->>'action';
 allowed text[] := array['crm','carchat','contacts','prospecting','spoken','walkins','simulations','registrations','sent','approved','negotiations','sales'];
begin
 if p_kind='report_diary' then p_kind:='report'; end if;
 select e.* into actor from sales_intelligence.accounts a join sales_intelligence.employees e on e.id=a.employee_id
 where a.auth_id=p_auth and e.is_active;
 if not found then raise insufficient_privilege using message='Conta comercial sem vínculo ativo.'; end if;
 owner_id := coalesce((p_input->>'user')::bigint,actor.id);
 if actor.role not in ('admin','leader') and (owner_id<>actor.id or p_kind<>'report') then
  raise insufficient_privilege using message='Acesso restrito.';
 end if;
 if not exists (select from sales_intelligence.employees where id=owner_id and role::text='sale' and is_active) then
  raise invalid_parameter_value using message='Consultor inválido.';
 end if;
 if p_kind='goal' then
  target_month := (p_input->>'month')::date;
  metric_id := p_input->>'metric';
  target_value := (p_input->>'target')::integer;
  if target_month is null or extract(day from target_month)<>1 or metric_id is null or not(metric_id=any(allowed)) or metric_id='negotiations' or target_value is null or target_value not between 0 and 1000000 then
   raise invalid_parameter_value using message='Meta inválida.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sales-target:'||owner_id||':'||target_month||':'||metric_id,0));
  select * into old_target from sales_intelligence.targets where employee_id=owner_id and month=target_month and metric=metric_id;
  insert into sales_intelligence.targets values(owner_id,target_month,metric_id,target_value)
  on conflict(employee_id,month,metric) do update set target=excluded.target;
  insert into sales_intelligence.revisions(actor,entity,previous,current_value)
  values(actor.id,'goal:'||owner_id||':'||target_month||':'||metric_id,to_jsonb(old_target),jsonb_build_object('target',target_value));
  return '{}'::jsonb;
 end if;
 if p_kind is distinct from 'report' then raise invalid_parameter_value using message='Operação inválida.'; end if;
 report_day := (p_input->>'day')::date;
 report_version := (p_input->>'version')::integer;
 if report_day is null or report_day>(now() at time zone 'America/Fortaleza')::date or report_version is null then
  raise invalid_parameter_value using message='Data ou versão inválida.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('sales-report:'||owner_id||':'||report_day,0));
 select * into old_report from sales_intelligence.reports where employee_id=owner_id and day=report_day;
 if report_version<>coalesce(old_report.version,0) then
  raise sqlstate 'PT409' using message='Relatório atualizado em outra sessão. Recarregue a página.';
 end if;
 diary_value := coalesce(old_report.diary,'{}'::jsonb);
 correction := old_report.reason;
 if actor.role in ('admin','leader') then
  correction := trim(p_input->>'reason');
  if action is distinct from 'correct' or old_report.status is null or old_report.status not in ('submitted','resubmitted') or correction is null or length(correction) not between 1 and 1000 then
   raise invalid_parameter_value using message='Informe o motivo da correção de um relatório enviado.';
  end if;
  report_status := 'correction';
  values_json := old_report.data;
 else
  if old_report.status in ('submitted','resubmitted') then
   raise sqlstate 'PT409' using message='O relatório enviado está bloqueado.';
  end if;
  if p_input ? 'diary' then
   if jsonb_typeof(p_input->'diary') is distinct from 'object' then
    raise invalid_parameter_value using message='Diário inválido.';
   end if;
   if exists(select from jsonb_each(p_input->'diary') j where j.key not in ('summary','objections','nextSteps') or jsonb_typeof(j.value)<>'string' or length(j.value #>> '{}')>4000) then
    raise invalid_parameter_value using message='Cada campo do diário aceita até 4.000 caracteres.';
   end if;
   select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into diary_value
   from jsonb_each(p_input->'diary') where (value #>> '{}') ~ '[^[:space:]]';
  end if;
  values_json := p_input->'data';
  if action is null or action not in ('save','submit') or jsonb_typeof(values_json) is distinct from 'object' then
   raise invalid_parameter_value using message='Atividades inválidas.';
  end if;
  if exists(select from jsonb_each(values_json) v where not(v.key=any(allowed)) or v.value::text !~ '^(0|[1-9][0-9]{0,5}|1000000)$') then
   raise invalid_parameter_value using message='Use contagens inteiras de 0 a 1.000.000.';
  end if;
  if action='submit' and values_json='{}' then raise invalid_parameter_value using message='Informe pelo menos um indicador.'; end if;
  report_status := case when action='save' then coalesce(old_report.status,'draft')
                   when old_report.status='correction' then 'resubmitted' else 'submitted' end;
 end if;
 insert into sales_intelligence.reports(employee_id,day,status,version,data,reason,diary,created_at,updated_at,submitted_at)
 values(owner_id,report_day,report_status,report_version+1,values_json,correction,diary_value,now(),now(),case when action='submit' then now() end)
 on conflict(employee_id,day) do update set status=excluded.status,version=excluded.version,data=excluded.data,
 reason=excluded.reason,diary=excluded.diary,updated_at=now(),submitted_at=coalesce(excluded.submitted_at,reports.submitted_at)
 returning * into new_report;
 insert into sales_intelligence.revisions(actor,entity,previous,current_value)
 values(actor.id,'report:'||owner_id||':'||report_day,to_jsonb(old_report),to_jsonb(new_report));
 return jsonb_build_object('version',new_report.version,'status',new_report.status);
end $$;


commit;
