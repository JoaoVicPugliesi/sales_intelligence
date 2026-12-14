import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('diário compartilha versão, permissões, histórico e correção do relatório',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create schema sales_intelligence');
  const baseline=await readFile(new URL('./supabase/reset_commercial.sql',import.meta.url),'utf8');
  await db.exec(baseline.slice(baseline.indexOf('create table sales_intelligence.employees')));
  const alice='00000000-0000-0000-0000-000000000001';
  const bob='00000000-0000-0000-0000-000000000002';
  const manager='00000000-0000-0000-0000-000000000003';
  for(const [id,name,role] of [[alice,'Ana','sale'],[bob,'Bruno','sale'],[manager,'Gestão','admin']]){
   await db.query('insert into auth.users values ($1)',[id]);
   const employee=await db.query('insert into sales_intelligence.employees(name,role) values($1,$2) returning id',[name,role]);
   await db.query('insert into sales_intelligence.accounts values($1,$2)',[id,employee.rows[0].id]);
  }
  const day='2024-02-29';
  const write=(actor,p,kind='report_diary')=>db.query('select public.sales_write($1,$2,$3)',[actor,kind,JSON.stringify({user:1,day,data:{sales:0},action:'save',...p})]);
  await write(alice,{version:0,day:'2024-02-28'},'report');
  await db.exec(await readFile(new URL('./supabase/report_diary.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('./supabase/pending_reports.sql',import.meta.url),'utf8'));
  const pending=async actor=>(await db.query('select public.sales_pending_reports($1) rows',[actor])).rows[0].rows;
  const read=async(actor,owner=null)=>(await db.query("select public.sales_workspace($1,'2024-02-01',$2) w",[actor,owner])).rows[0].w.reports;
  assert.deepEqual((await read(alice))[0].diary,{});
  await write(alice,{version:0,diary:{summary:'Primeira linha\nSegunda linha',nextSteps:'  \n'}});
  let records=await read(alice);
  assert.deepEqual(records.find(r=>r.day===day).diary,{summary:'Primeira linha\nSegunda linha'});
  assert.deepEqual(records.find(r=>r.day!==day).diary,{});
  assert.deepEqual(await read(bob),[]);
  await assert.rejects(read(bob,1));
  await assert.rejects(write(bob,{version:1,diary:{summary:'X'}}));
  await assert.rejects(write(alice,{version:0,diary:{}}));
  await assert.rejects(write(alice,{version:1,action:'submit',diary:{objections:'a'.repeat(4001)}}));
  await write(alice,{version:1,action:'submit',diary:{summary:'Financiamento',nextSteps:'Retornar'}});
  let r=(await read(manager,1)).find(r=>r.day===day);
  assert.equal(r.status,'submitted');assert.equal(r.data.sales,0);assert.ok(r.submittedAt);
  await assert.rejects(write(alice,{version:2,diary:{}}));
  await write(manager,{version:2,action:'correct',reason:'Revisar',diary:{summary:'Ignorar alteração do gestor'}});
  r=(await read(alice)).find(r=>r.day===day);
  assert.equal(r.diary.summary,'Financiamento');assert.equal(r.status,'correction');
  assert.deepEqual((await pending(alice)).map(r=>[r.day,r.status,r.reason]),[[day,'correction','Revisar'],['2024-02-28','draft',null]]);
  assert.deepEqual(await pending(bob),[]);
  await write(alice,{version:3,action:'submit',diary:{summary:'Concluído'}});
  r=(await read(manager,1)).find(r=>r.day===day);assert.equal(r.status,'resubmitted');
  assert.equal((await pending(alice)).length,1);
  const revision=(await db.query('select previous,current_value from sales_intelligence.revisions order by id desc limit 1')).rows[0];
  assert.equal(revision.previous.diary.summary,'Financiamento');assert.equal(revision.current_value.diary.summary,'Concluído');
 }finally{await db.close();}
});
