import { createServer, type IncomingMessage } from 'node:http';
import { randomBytes } from 'node:crypto';
import { calculate, type Report, type Goal } from './analytics.ts';

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !SUPABASE_SECRET_KEY) {
 throw new Error('Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_SECRET_KEY.');
}

const metrics = [
 ['crm','Leads CRM','Captação'], ['carchat','Leads Carchat','Captação'], ['prospecting','Prospecção','Captação'], ['walkins','Passantes','Captação'],
 ['contacts','Leads ATD/Falado','Atendimento'], ['spoken','Prospecção falada','Atendimento'],
 ['simulations','Simulações realizadas','Financiamento'], ['registrations','Cadastros','Financiamento'], ['sent','Cadastros enviados','Financiamento'], ['approved','Cadastros aprovados','Financiamento'],
 ['negotiations','Vendas em negociação','Vendas'], ['sales','Vendas','Vendas'],
].map(([id,name,group])=>({id,name,group,aggregation:id==='negotiations'?'latest':'sum'}));

type User = {id:number; name:string; epoch:number;role:'admin'|'consultant'|'leader'};
type Workspace = {user:User;people:Array<{id:number;name:string}>;reports:Report[];goals:Goal[]};

const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format();
const sessions = new Map<string,{epoch:number;id:string;role:string;token:string;expires:number}>();
class ApiError extends Error {
 status: number;
 constructor(status:number,message:string) { super(message); this.status=status; }
}

async function body(req:IncomingMessage) {
 if(req.headers['content-type']?.split(';')[0]!=='application/json') throw new ApiError(415,'Envie dados em JSON.');
 let raw='';
 req.setEncoding('utf8');
 for await(const chunk of req){raw+=chunk;if(raw.length>128000) throw new ApiError(413,'Solicitação muito grande.');}
 try { const value=JSON.parse(raw); if(!value||typeof value!=='object'||Array.isArray(value)) throw Error(); return value; }
 catch { throw new ApiError(400,'Dados inválidos.'); }
}
function validDay(day:string) {
 return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;
}
function monthDays(month:string) {
 if(!validDay(month+'-01')) throw new ApiError(400,'Mês inválido.');
 const end=new Date(month+'-01T12:00:00Z');
 end.setUTCMonth(end.getUTCMonth()+1,0);
 return Array.from({length:end.getUTCDate()},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
}
function working(day:string){const weekday=new Date(day+'T12:00:00Z').getUTCDay();return weekday!==0&&weekday!==6;}



async function upstream<T>(path:string, key:string, input?:unknown, bearer?:string,method?:string): Promise<T> {
 const headers:Record<string,string>={apikey:key};
 if (bearer || !key.startsWith('sb_')) headers.Authorization='Bearer '+(bearer??key);
 if (input !== undefined) headers['Content-Type']='application/json';
 const response=await fetch(new URL(path,SUPABASE_URL),{
  method:method??(input===undefined?'GET':'POST'),
  headers,body:input===undefined?undefined:JSON.stringify(input),
  signal:AbortSignal.timeout(10000),
 });
 if (!response.ok) {
  const failure=await response.json().catch(()=>({}));
  if(response.status===401 || path.includes('/token?') && response.status===400) throw new ApiError(401,'Sessão inválida ou credenciais incorretas.');
  if(response.status===403 || failure.code==='42501') throw new ApiError(403,'Acesso restrito ou conta comercial sem vínculo ativo.');
  if(response.status===422||response.status===400&&path.startsWith('/auth/')) throw new ApiError(400,'Verifique o e-mail e a senha. A conta pode já existir.');
  if(response.status===409&&path.endsWith('sales_users'))throw new ApiError(409,'Usuário indisponível.');
  if(response.status===409) throw new ApiError(409,'Relatório atualizado em outra sessão ou bloqueado.');
  if(response.status===400 && /^22/.test(failure.code??'')) throw new ApiError(400,failure.message??'Dados inválidos.');
  if(response.status===429) throw new ApiError(429,'Aguarde antes de tentar novamente.');
  console.error('Supabase:',response.status,failure.code??'');
  throw new ApiError(502,'Falha ao acessar o banco de dados.');
 }
 return response.status===204?undefined as T:await response.json() as T;
}
const rpc=<T>(name:string,params:unknown)=>upstream<T>('/rest/v1/rpc/'+name,SUPABASE_SECRET_KEY!,params);

// The single API process must not interleave a role change with an Auth password reset.
function normalizeUsername(value:unknown){
 const name=typeof value==='string'?value.trim():'';
 return /^[A-Za-z0-9._-]{3,40}$/.test(name)?name.toLowerCase():'';
}

// Bound both distributed guesses against one account and total provider traffic.
const attempts=new Map<string,{until:number;count:number}>();
function limit(key:string,max:number){
 const now=Date.now();
 for(const [name,row] of attempts)if(row.until<=now)attempts.delete(name);
 const row=attempts.get(key)??{until:now+60000,count:0};
 if(++row.count>max)throw new ApiError(429,'Aguarde antes de tentar novamente.');
 attempts.set(key,row);
}
const changing=new Set<number>();
export const server=createServer(async(req,res)=>{
 const send=(status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
 try {
  const {pathname,searchParams}=new URL(req.url??'/','http://localhost');
  const method=req.method;
  const month=searchParams.get('month')??today().slice(0,7);
  const days=monthDays(month);
  const cookie=(value:string,maxAge:number)=>res.setHeader('Set-Cookie','alencar='+value+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(process.env.SECURE_COOKIE==='1'?'; Secure':''));
  const token=req.headers.cookie?.match(/(?:^|; *)alencar=([a-f0-9]{64})(?:;|$)/)?.[1];
  const session=token?sessions.get(token):undefined;
  const select=searchParams.get('user');
  if(select!==null && (!/^\d+$/.test(select)||!Number.isSafeInteger(Number(select)))) throw new ApiError(400,'Consultor inválido.');
  const workspace=(id:string,period=month)=>rpc<Workspace>('sales_workspace',{p_auth:id,p_month:period+'-01',p_user:select===null?null:Number(select)});

  if(method==='POST'&&pathname==='/api/login'){
   const input=await body(req);
   const username=normalizeUsername(input.username);
   const invalid=new ApiError(401,'Usuário ou senha inválidos.');
   limit('*',100);
   if(!username||typeof input.password!=='string'||!input.password||input.password.length>1024)throw invalid;
   limit(username,8);
   const identity=await rpc<{id:string;email:string;epoch:number}|null>('sales_login_identity',{p_username:username});
   // Keep the provider round trip identical for missing and inactive accounts.
   const email=identity?.email??randomBytes(20).toString('hex')+'@data-control.invalid';
   const auth=await upstream<{user:{id:string};access_token:string;expires_in:number}>('/auth/v1/token?grant_type=password',SUPABASE_PUBLISHABLE_KEY!,{email,password:input.password})
    .catch(error=>{if(error instanceof ApiError&&[400,401,403].includes(error.status))throw invalid;throw error;});
   if(!identity||auth.user.id!==identity.id)throw invalid;
   const {user}=await workspace(auth.user.id).catch(error=>{if(error instanceof ApiError&&error.status===403)throw invalid;throw error;});
   if(user.epoch!==identity.epoch)throw invalid;
   attempts.delete(username);
   const now=Date.now();
   for(const [key,value] of sessions) if(value.expires<=now) sessions.delete(key);
   if(token) sessions.delete(token);
   const next=randomBytes(32).toString('hex');
   sessions.set(next,{epoch:user.epoch,role:user.role,id:auth.user.id,token:auth.access_token,expires:now+auth.expires_in*1000});
   cookie(next,auth.expires_in);
   return send(200,{user});
  }
  if(method==='POST'&&pathname==='/api/logout'){
   if(token) sessions.delete(token);
   cookie('',0);
   return send(200,{});
  }
  if(!session||session.expires<=Date.now()){
   if(method==='GET'&&pathname==='/api/session') return send(200,{user:null});
   throw new ApiError(401,'Entre para continuar.');
  }
  const auth=await upstream<{id:string;email:string}>('/auth/v1/user',SUPABASE_PUBLISHABLE_KEY!,undefined,session.token);
  const manage=<T>(op:string,input:unknown={})=>rpc<T>('sales_users',{p_auth:auth.id,p_op:op,p_input:input});
  if(await manage<number>('session')!==session.epoch){
   sessions.delete(token!);
   throw new ApiError(401,'Sessão encerrada. Entre novamente.');
  }
  const password=(value:unknown)=>{
   if(typeof value!=='string'||value.length<10||Buffer.byteLength(value)>72)
    throw new ApiError(400,'Use pelo menos 10 caracteres e até 72 bytes na senha.');
   return value;
  };
  if(method==='PUT'&&pathname==='/api/password'){
   const input=await body(req);
   if(!auth.email||typeof input.current!=='string') throw new ApiError(400,'Informe a senha atual.');
   const verified=await upstream<{user:{id:string};access_token:string}>('/auth/v1/token?grant_type=password',SUPABASE_PUBLISHABLE_KEY!,{email:auth.email,password:input.current});
   if(verified.user.id!==auth.id) throw new ApiError(403,'Conta inválida.');
   await upstream('/auth/v1/user',SUPABASE_PUBLISHABLE_KEY!,{password:password(input.password)},verified.access_token,'PUT');
   for(const [key,value] of sessions) if(value.id===auth.id&&key!==token) sessions.delete(key);
   return send(200,{});
  }
  const route=pathname.match(/^\/api\/users(?:\/([1-9]\d*)(\/reset)?)?$/);
  if(route||pathname==='/api/audit'){
   if(!['leader','admin'].includes(session.role)) throw new ApiError(403,'Acesso restrito.');
   const id=route?.[1]?Number(route[1]):undefined;
   if(method==='GET'&&!route){
    if(session.role!=='leader') throw new ApiError(403,'Acesso restrito.');
    return send(200,await manage('audit',{id:select,before:searchParams.get('before')}));
   }
   if(method==='GET'&&route&&!route[2]){
    const rows=await manage<Array<{name:string;username:string;role:string;active:boolean}>>('list',{id});
    for(const row of rows)Reflect.deleteProperty(row,'email');
    if(id&&!rows.length) throw new ApiError(404,'Usuário não encontrado.');
    const q=searchParams.get('q')?.toLowerCase()??'';
    return send(200,id?rows[0]:rows.filter(u=>(u.name+' '+u.username).toLowerCase().includes(q)
     &&(!searchParams.has('role')||u.role===searchParams.get('role'))
     &&(!searchParams.has('active')||String(u.active)===searchParams.get('active'))));
   }
   if(route&&(method==='POST'||method==='PUT')){
    const input=await body(req);
    if(id&&changing.has(id)) throw new ApiError(409,'Alteração em andamento. Tente novamente.');
    if(id&&method==='POST'&&route[2]){
     changing.add(id);
     try{
     const next=password(input.password);
     const target=await manage<string>('reset',{id});
     if(!target) throw new ApiError(404,'Conta não encontrada.');
     await upstream('/auth/v1/admin/users/'+target,SUPABASE_SECRET_KEY!,{password:next},undefined,'PUT');
     return send(200,{});
     }finally{changing.delete(id);}
    }
    const {name,role,active}=input;
    const username=normalizeUsername(input.username);
    if(!username)throw new ApiError(400,'Use de 3 a 40 letras sem acento, números, pontos, traços ou sublinhados.');
    if(typeof name!=='string'||typeof username!=='string'||typeof active!=='boolean'||typeof role!=='string')
     throw new ApiError(400,'Confira os dados da conta.');
    const profile={name,username,role,active};
    if(method==='PUT'&&id&&!route[2]){
     changing.add(id);
     try{return send(200,await manage('edit',{id,...profile}));}
     finally{changing.delete(id);}
    }
    if(method==='POST'&&!id){
     await manage('prepare',profile);
     const email=randomBytes(20).toString('hex')+'@data-control.invalid';
     const created=await upstream<{id:string}>('/auth/v1/admin/users',SUPABASE_SECRET_KEY!,{email,password:password(input.password),email_confirm:true});
     try{return send(201,await manage('create',{...profile,auth:created.id}));}
     catch(error){
      // Only compensate a confirmed rejection. A timeout could mean the link committed.
      if(error instanceof ApiError&&[400,403,409].includes(error.status))
       await upstream('/auth/v1/admin/users/'+created.id,SUPABASE_SECRET_KEY!,undefined,undefined,'DELETE');
      throw error;
     }
    }
   }
  }
  if(method==='GET'&&pathname==='/api/pending-reports'){
   return send(200,await rpc('sales_pending_reports',{p_auth:auth.id}));
  }
  if(method==='GET'&&pathname==='/api/session'){
   const {user}=await workspace(auth.id);
   return send(200,{user});
  }
  if(method==='GET'&&['/api/workspace','/api/export'].includes(pathname)){
   const start=searchParams.get('start')??days[0];
   const end=searchParams.get('end')??days.at(-1)!;
   if(!validDay(start)||!validDay(end)||start>end||Date.parse(end)-Date.parse(start)>365*86400000)
    throw new ApiError(400,'Escolha um intervalo de 1 a 366 dias.');
   const selectedDays:string[]=[];
   for(let time=Date.parse(start);time<=Date.parse(end);time+=86400000)
    selectedDays.push(new Date(time).toISOString().slice(0,10));
   const months=[...new Set(selectedDays.map(day=>day.slice(0,7)))];
   const first=await workspace(auth.id,months[0]);
   const {people}=first;
   const reports=first.reports.filter(r=>r.day>=start&&r.day<=end);
   for(const period of months.slice(1)){
    const next=await workspace(auth.id,period);
    reports.push(...next.reports.filter(r=>r.day>=start&&r.day<=end));
   }
   const fullMonth=start===months[0]+'-01'&&months.length===1&&end===monthDays(months[0]).at(-1);
   const goals=fullMonth?first.goals:[];
   const scoped=select===null?people:people.filter(p=>p.id===Number(select));
   if(pathname==='/api/export'){
    const rows=reports.filter(r=>['submitted','resubmitted'].includes(r.status)).map(r=>[r.day,r.user,...metrics.map(m=>r.data[m.id]??'')].join(';'));
    res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="producao-'+start+'_'+end+'.csv"','Cache-Control':'no-store'});
    return res.end('\uFEFF'+[['Data','Consultor',...metrics.map(m=>m.name)].join(';'),...rows].join('\r\n'));
   }
   const calendar=selectedDays.map(day=>({day,working:working(day)}));
   const asOf=today();
   return send(200,{today:asOf,fullMonth,days:calendar,metrics,people,goals,reports,...calculate(calendar,asOf,reports,goals,scoped)});
  }
  if(method==='PUT'&&['/api/report','/api/goal'].includes(pathname)){
   const input=await body(req);
   const kind=pathname==='/api/report'?'report':'goal';
   if(kind==='report'&&(!validDay(input.day)||!Number.isSafeInteger(input.version))) throw new ApiError(400,'Data ou versão inválida.');
   if(kind==='goal'&&!Number.isSafeInteger(input.target)) throw new ApiError(400,'Meta inválida.');
   if(input.user!==undefined&&!Number.isSafeInteger(input.user)) throw new ApiError(400,'Consultor inválido.');
   return send(200,await rpc('sales_write',{p_auth:auth.id,p_kind:kind==='report'?'report_diary':kind,p_input:{...input,month:month+'-01'}}));
  }
  throw new ApiError(404,'Recurso não encontrado.');
 }catch(error){
  if(error instanceof ApiError) return send(error.status,{error:error.message});
  console.error(error instanceof Error?error.name:'Erro interno');
  return send(500,{error:'Não foi possível concluir a solicitação.'});
 }
}).listen(Number(process.env.PORT??3001),process.env.HOST??'127.0.0.1');

if (process.env.NODE_ENV === 'production') {
 process.once('SIGTERM', () => server.close());
}

