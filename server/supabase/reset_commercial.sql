drop function public.sales_workspace(uuid,date,bigint), public.sales_write(uuid,text,jsonb);
drop table sales_intelligence.accounts, sales_intelligence.revisions, sales_intelligence.reports, sales_intelligence.targets;
drop table public.customers, public.stats, public.goals, public.employees;

create table sales_intelligence.employees (
 id bigint generated always as identity primary key,
 name text not null check (length(trim(name))>0),
 role text not null check (role in ('sale','admin')),
 is_active boolean not null default true
);
create table sales_intelligence.customers (
 id bigint generated always as identity primary key,
 employee_id bigint not null references sales_intelligence.employees(id),
 name text not null check(length(trim(name))>0),
 phone text, email text, vehicle_interest text, status text not null default 'Em atendimento',
 last_interaction timestamptz, next_follow_up date, notes text, pending_action text
);
create index customers_by_employee_follow_up on sales_intelligence.customers(employee_id,next_follow_up);
create table sales_intelligence.journal (
 id bigint generated always as identity primary key,
 employee_id bigint not null references sales_intelligence.employees(id),
 day date not null, title text, notes text, accomplishments text, difficulties text,
 objections text, negotiations text, pending_actions text, next_priorities text,
 customer_id bigint references sales_intelligence.customers(id)
);
create index journal_by_employee_day on sales_intelligence.journal(employee_id,day);
alter table sales_intelligence.employees enable row level security;
alter table sales_intelligence.customers enable row level security;
alter table sales_intelligence.journal enable row level security;
create table sales_intelligence.accounts (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  employee_id bigint not null unique references sales_intelligence.employees(id)
);

create table sales_intelligence.reports (
  employee_id bigint references sales_intelligence.employees(id),
  day date,
  status text not null check (status in ('draft','submitted','correction','resubmitted')),
  version integer not null check (version > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  reason text,
  created_at timestamptz,
  updated_at timestamptz,
  submitted_at timestamptz,
  primary key (employee_id,day)
);
create index reports_by_day on sales_intelligence.reports(day,employee_id);

create table sales_intelligence.targets (
  employee_id bigint references sales_intelligence.employees(id),
  month date check (extract(day from month)=1),
  metric text,
  target integer not null check (target>=0),
  primary key(employee_id,month,metric)
);
create index targets_by_month on sales_intelligence.targets(month,employee_id);

create table sales_intelligence.revisions (
  id bigint generated always as identity primary key,
  actor bigint not null references sales_intelligence.employees(id),
  entity text not null,
  previous jsonb,
  current_value jsonb not null,
  recorded_at timestamptz not null default now()
);

create function public.sales_workspace(p_auth uuid, p_month date, p_user bigint default null)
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
   'reports',coalesce((select jsonb_agg(jsonb_build_object('user',r.employee_id,'day',r.day,'status',r.status,'version',r.version,'data',r.data,'reason',r.reason) order by day,employee_id)
    from sales_intelligence.reports r join scoped s on s.id=r.employee_id where r.day>=p_month and r.day<p_month+interval '1 month'),'[]'),
   'goals',coalesce((select jsonb_agg(jsonb_build_object('user',t.employee_id,'metric',t.metric,'target',t.target)) from sales_intelligence.targets t join scoped s on s.id=t.employee_id where t.month=p_month),'[]')
  )
 );
end $$;

create function public.sales_write(p_auth uuid,p_kind text,p_input jsonb)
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
 action text := p_input->>'action';
 allowed text[] := array['crm','carchat','contacts','prospecting','spoken','walkins','simulations','registrations','sent','approved','negotiations','sales'];
begin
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
 insert into sales_intelligence.reports(employee_id,day,status,version,data,reason,created_at,updated_at,submitted_at)
 values(owner_id,report_day,report_status,report_version+1,values_json,correction,now(),now(),case when action='submit' then now() end)
 on conflict(employee_id,day) do update set status=excluded.status,version=excluded.version,data=excluded.data,
 reason=excluded.reason,updated_at=now(),submitted_at=coalesce(excluded.submitted_at,reports.submitted_at)
 returning * into new_report;
 insert into sales_intelligence.revisions(actor,entity,previous,current_value)
 values(actor.id,'report:'||owner_id||':'||report_day,to_jsonb(old_report),to_jsonb(new_report));
 return jsonb_build_object('version',new_report.version,'status',new_report.status);
end $$;

revoke execute on function public.sales_workspace(uuid,date,bigint), public.sales_write(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.sales_workspace(uuid,date,bigint), public.sales_write(uuid,text,jsonb) to service_role;
grant usage on schema sales_intelligence to service_role;
grant select,insert,update on all tables in schema sales_intelligence to service_role;
grant usage on all sequences in schema sales_intelligence to service_role;
alter table sales_intelligence.accounts enable row level security;
alter table sales_intelligence.reports enable row level security;
alter table sales_intelligence.targets enable row level security;
alter table sales_intelligence.revisions enable row level security;
