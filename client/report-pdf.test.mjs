import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {reportDocument,makePdf} from './report-pdf.js';
import {hasDiary} from './report-format.js';

for(const month of ['2023-02','2024-02','2024-04','2024-12']){
 test('PDF mensal e diário '+month,async()=>{
  const length=new Date(Date.parse(month+'-01')+32*86400000);length.setUTCDate(0);
  const days=Array.from({length:length.getUTCDate()},(_,i)=>({day:month+'-'+String(i+1).padStart(2,'0')}));
  const day=days.at(-1).day;
  const diary={summary:('Objeções de financiamento.\n').repeat(100)};
  const r={user:1,day,status:'submitted',data:{sales:0},diary};
  const draft={...r,day:days[0].day,status:'draft',data:{sales:55},diary:{summary:'Conteúdo privado do rascunho'}};
  const other={...r,user:2,data:{sales:99},diary:{summary:'Outro consultor'}};
  const data={days,today:day,people:[{id:1,name:'André'},{id:2,name:'João'}],reports:[draft,r,other],metrics:[{id:'sales',name:'Vendas'},{id:'crm',name:'Leads CRM'}],ranking:[{id:1,name:'André',totals:{sales:0}},{id:2,name:'João',totals:{sales:99}}],goals:[{user:1,metric:'sales',target:5}],totals:{sales:99}};
  const options={owner:1,detail:true,charts:true,goals:true};
  const document=reportDocument(data,options);
  const tables=document.content.filter(x=>x.table).map(x=>x.table.body);
  const matrix=tables.slice(2);
  assert.equal(matrix.flatMap(rows=>rows[0].slice(1)).length,days.length);
  assert.equal(matrix.at(-1)[1].at(-1).text,'0');
  assert.equal(matrix.at(-1)[2].at(-1).text,'—');
  assert.equal(matrix[0][1][1].text,'—');
  assert.doesNotMatch(JSON.stringify(document),/Outro consultor|Objeções de financiamento|Conteúdo privado do rascunho/);
  assert.ok(hasDiary(r));assert.equal(hasDiary({diary:{objections:' \n'}}),false);
  const daily=reportDocument(data,{owner:1,day,diaries:true});
  assert.match(JSON.stringify(daily),/Objeções de financiamento/);
  assert.doesNotMatch(JSON.stringify(daily),/Outro consultor/);
  for(const [label,settings] of [['monthly',{...options,diaries:true}],['daily',{owner:1,day,diaries:true}]]){
   const bytes=Buffer.from(await (await makePdf(data,settings)).arrayBuffer());
   assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
   if(process.env.PDF_REVIEW_DIR&&month==='2024-12')await writeFile(process.env.PDF_REVIEW_DIR+'/'+label+'.pdf',bytes);
  }
 });
}
