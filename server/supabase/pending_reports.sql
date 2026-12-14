create or replace function public.sales_pending_reports(p_auth uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'day',r.day,'status',r.status,'reason',case when r.status='correction' then r.reason end
 ) order by (r.status='correction') desc,r.day), '[]'::jsonb)
 from sales_intelligence.accounts a
 join sales_intelligence.employees e on e.id=a.employee_id and e.is_active and e.role='sale'
 join sales_intelligence.reports r on r.employee_id=e.id
 where a.auth_id=p_auth and (r.status='correction' or
   (r.status='draft' and r.day<(now() at time zone 'America/Fortaleza')::date));
$$;
revoke execute on function public.sales_pending_reports(uuid) from public, anon, authenticated;
grant execute on function public.sales_pending_reports(uuid) to service_role;
