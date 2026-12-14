import {confirmed,dateLabel,diaryFields,hasDiary,number,percent,statusLabels,timestamp} from './report-format.js';

const wine='#861433';
const heading=text=>({text,style:'heading'});
function table(labels,rows,widths){
 return {table:{headerRows:1,keepWithHeaderRows:1,widths,body:[
  labels.map(text=>({text,bold:true,color:'white',fillColor:wine})),
  ...rows.map((row,i)=>row.map(text=>({text,fillColor:i%2?'#f7f3f5':'white'}))),
 ]},layout:'lightHorizontalLines',margin:[0,4,0,12]};
}
export function reportDocument(data,options){
 const {day,owner,detail,goals,charts,diaries}=options;
 const people=data.ranking.filter(p=>owner==null||String(p.id)===String(owner));
 const records=data.reports.filter(r=>people.some(p=>p.id===r.user)&&(day?r.day===day:confirmed(r)));
 const period=day?dateLabel(day):dateLabel(data.days[0].day)+' a '+dateLabel(data.days.at(-1).day);
 const title=day?'Relatório diário':'Relatório comercial';
 const scope=people.length===1?people[0].name:'Alencar Motors · Equipe comercial';
 const content=[{text:title,fontSize:24,bold:true,color:wine},{text:scope,fontSize:14,margin:[0,4,0,4]},
  {text:'Período: '+period+'   •   Gerado em '+timestamp(new Date()),color:'#605660',margin:[0,0,0,12]}];
 function diary(record){
  if(!hasDiary(record)){content.push({text:'Nenhum registro no diário comercial para esta data.',italics:true});return;}
  for(const [key,label] of diaryFields){
   const value=record.diary[key];
   if(value?.trim()) content.push({text:label,bold:true,margin:[0,7,0,2]},{text:value,preserveLeadingSpaces:true});
  }
 }
 if(day){
  const record=records[0];
  content.push({text:'Situação: '+(statusLabels[record?.status]??(day>data.today?'Data futura':'Sem relatório'))});
  if(record?.submittedAt) content.push('Enviado em '+timestamp(record.submittedAt));
  if(record?.updatedAt) content.push('Atualizado em '+timestamp(record.updatedAt));
  content.push(heading('Produção diária'),table(['Indicador','Realizado'],data.metrics.map(m=>[m.name,number(record?.data[m.id])]),['*',100]));
  if(diaries){content.push(heading('Diário comercial'));diary(record);}
 }else{
  const totals=owner==null?data.totals:people[0]?.totals??{};
  content.push(heading('Resumo comercial'),table(['Indicador','Realizado'],data.metrics.map(m=>[m.name,number(totals[m.id])]),['*',100]));
  if(goals){
   const rows=data.goals.filter(g=>people.some(p=>p.id===g.user)).map(g=>{
    const p=people.find(p=>p.id===g.user), value=p.totals[g.metric];
    return [p.name,data.metrics.find(m=>m.id===g.metric)?.name??g.metric,number(g.target),number(value),percent(value,g.target)];
   });
   content.push(heading('Metas e atingimento'),rows.length?table(['Consultor','Indicador','Meta','Realizado','Atingimento'],rows,['*','*',45,52,60]):'Nenhuma meta cadastrada para este período.');
  }
  if(charts){
   content.push(heading('Vendas realizadas por consultor'));
   const max=Math.max(1,...people.map(p=>p.totals.sales??0));
   for(const p of people){
    const width=200*(p.totals.sales??0)/max;
    content.push({unbreakable:true,stack:[{text:p.name+' · '+number(p.totals.sales),margin:[0,4,0,3]},
     {canvas:[{type:'rect',x:0,y:0,w:200,h:5,color:'#eee7eb'},...(width?[{type:'rect',x:0,y:0,w:width,h:5,color:wine}]:[])]}]});
   }
  }
  if(detail){
   for(const person of people){
    const byDay=new Map(records.filter(r=>r.user===person.id).map(r=>[r.day,r]));
    for(let start=0;start<data.days.length;start+=11){
     const days=data.days.slice(start,start+11);
     content.push({...heading(person.name+' · Matriz de produção'),pageBreak:start===0?'before':undefined},
      table(['Indicador',...days.map(d=>d.day.slice(5).split('-').reverse().join('/'))],data.metrics.map(m=>[m.name,...days.map(d=>number(byDay.get(d.day)?.data[m.id]))]),[145,...days.map(()=>'*')]));
    }
   }
  }
  if(diaries){
   content.push(heading('Diários comerciais'));
   const entries=records.filter(hasDiary);
   if(!entries.length)content.push('Nenhum diário comercial nos relatórios enviados deste período.');
   for(const record of entries){
    content.push(heading(dateLabel(record.day)+' · '+people.find(p=>p.id===record.user).name));diary(record);
   }
  }
 }
 return {info:{title},pageSize:'A4',pageOrientation:detail&&!day?'landscape':'portrait',pageMargins:[36,52,36,42],
  header:()=>({text:'ALENCAR MOTORS   /   SALES INTELLIGENCE',color:wine,bold:true,fontSize:10,margin:[36,20]}),
  footer:(current,count)=>({columns:['Uso interno · Alencar Motors',{text:current+' / '+count,alignment:'right'}],fontSize:9,color:'#665962',margin:[36,14]}),
  defaultStyle:{font:'Roboto',fontSize:10,lineHeight:1.15},styles:{heading:{fontSize:14,bold:true,color:wine,margin:[0,12,0,5]}},content};
}
export async function makePdf(data,options){
 const [{default:pdfMake},{default:fonts}]=await Promise.all([import('pdfmake/build/pdfmake.js'),import('pdfmake/build/vfs_fonts.js')]);
 const doc=pdfMake.createPdf(reportDocument(data,options),undefined,undefined,fonts);
 return new Promise((resolve,reject)=>{try{doc.getBlob(resolve);}catch(error){reject(error);}});
}
