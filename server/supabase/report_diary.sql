begin;
alter table sales_intelligence.reports add column diary jsonb not null default '{}'::jsonb check (jsonb_typeof(diary)='object');

create or replace function public.sales_workspace(p_auth uuid, p_month date, p_user bigint default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare actor sales_intelligence.employees;
begin
 select e.* into actor from sales_intelligence.accounts a join sales_intelligence.employees e on e.id=a.employee_id
 where a.auth_id=p_auth and e.is_active;
 if not found then raise insufficient_privilege using message='Conta comercial sem vínculo ativo.'; end if;
 if p_user is not null and actor.role::text <> 'admin' and p_user <> actor.id then
  raise insufficient_privilege using message='Acesso restrito.';
 end if;
 return (
  with people as (
   select e.id,e.name from sales_intelligence.employees e
   where (actor.role::text='admin' and e.role::text='sale') or e.id=actor.id and actor.role::text='sale'
  ), scoped as (
   select id from people where p_user is null or id=p_user
  )
  select jsonb_build_object(
   'user',jsonb_build_object('id',actor.id,'name',actor.name,'role',case when actor.role::text='admin' then 'admin' else 'consultant' end),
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
 if actor.role::text<>'admin' and (owner_id<>actor.id or p_kind<>'report') then
  raise insufficient_privilege using message='Acesso restrito.';
 end if;
 if not exists (select from sales_intelligence.employees where id=owner_id and role::text='sale') then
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
 if actor.role::text='admin' then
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
