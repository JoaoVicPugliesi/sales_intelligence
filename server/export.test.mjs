import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {reportDocument} from '../client/report-pdf.js';

test('CSV e PDF usam o mesmo período, escopo autorizado e produção enviada',async()=>{
 const person={id:1,name:'Ana'};
 const user={epoch:0,...person,role:'consultant'};
 const rows=[
  {day:'2024-02-29',user:1,data:{crm:7,sales:0},diary:{summary:'Texto privado'},status:'submitted'},
  {day:'2024-02-28',user:1,data:{crm:99},status:'draft'},
 ];
 const service=createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req) body+=chunk;
  let result={id:'user-fixture'};
  if(req.url.endsWith('/rpc/sales_users'))result=user.epoch;
  if(req.url.endsWith('/rpc/sales_login_identity'))result=JSON.parse(body).p_username==='teste'?{id:'user-fixture',email:'teste@example.test',epoch:user.epoch}:null;
  if(req.url.startsWith('/auth/v1/token')&&(JSON.parse(body).email!=='teste@example.test'||JSON.parse(body).password!=='teste')){
   res.statusCode=400;result={};
  }else if(req.url.startsWith('/auth/v1/token'))result={access_token:'test',user:{id:'user-fixture'},expires_in:600};
  if(req.url.endsWith('/rpc/sales_workspace')){
   const input=JSON.parse(body);
   if(input.p_user!==null&&input.p_user!==1){res.statusCode=403;result={code:'42501'};}
   else result={user,people:[person],goals:[],reports:input.p_month==='2024-02-01'?rows:[]};
  }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
 });
 service.listen(0,'127.0.0.1');await once(service,'listening');
 let api;
 try{
  Object.assign(process.env,{SUPABASE_URL:'http://127.0.0.1:'+service.address().port,SUPABASE_SECRET_KEY:'sb_test',SUPABASE_PUBLISHABLE_KEY:'sb_public_test',PORT:'0',HOST:'127.0.0.1'});
  api=(await import('./app.ts')).server;
  if(!api.listening)await once(api,'listening');
  const root='http://127.0.0.1:'+api.address().port+'/api/';
  assert.equal((await fetch(root+'workspace?month=2024-02&user=1')).status,401);
  const enter=(username,password='teste')=>fetch(root+'login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
  for(const [name,pwd] of [['teste','wrong'],['unknown','teste'],['x','teste'],['bad@email','teste']]){
   const bad=await enter(name,pwd);
   assert.equal(bad.status,401);
   assert.equal((await bad.json()).error,'Usuário ou senha inválidos.');
  }
  for(let i=0;i<7;i++)await enter('unknown');
  assert.equal((await enter('UNKNOWN')).status,429);
  const login=await enter(' TeSte ');
  assert.equal(login.status,200);
  const headers={cookie:login.headers.get('set-cookie').split(';')[0]};
  const get=path=>fetch(root+path,{headers});
  for(const route of ['workspace','export'])assert.equal((await get(route+'?month=2024-02&user=2')).status,403);
  const query='?month=2024-02&user=1';
  const ws=await (await get('workspace'+query)).json();
  const csv=(await (await get('export'+query)).text()).trim().split('\r\n');
  assert.equal(csv.length,2);
  assert.doesNotMatch(csv.join(''),/Texto privado/);
  const csvValues=csv[1].split(';').slice(2);
  const pdf=reportDocument(ws,{owner:1,detail:true});
  const tables=pdf.content.filter(x=>x.table).map(x=>x.table.body);
  ws.metrics.forEach((m,i)=>{
   const expected=csvValues[i]||'—';
   assert.equal(tables[0][i+1][1].text,expected);
   assert.equal(tables.at(-1)[i+1].at(-1).text,expected);
  });
  const empty=await (await get('workspace?month=2024-03&user=1')).json();
  assert.equal(empty.reports.length,0);
  const range='?start=2024-02-29&end=2024-03-01&user=1';
  const history=await (await get('workspace'+range)).json();
  assert.deepEqual(history.days.map(d=>d.day),['2024-02-29','2024-03-01']);
  assert.deepEqual(history.reports.map(r=>r.day),['2024-02-29']);
  assert.equal(history.totals.crm,7);
  assert.equal((await (await get('export'+range)).text()).trim().split('\r\n').length,2);
  assert.equal((await get('workspace?start=2024-03-01&end=2024-02-29')).status,400);
  assert.equal((await get('users')).status,403);
  assert.equal((await get('audit')).status,403);
  user.epoch++;
  assert.equal((await get('workspace')).status,401);
 }finally{
  if(api)await new Promise(resolve=>api.close(resolve));
  await new Promise(resolve=>service.close(resolve));
 }
});
