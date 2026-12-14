import React,{useEffect,useRef,useState} from 'react';
import './reporting.css';
import {BookOpen, ChevronLeft, ChevronRight, FileDown, X} from 'lucide-react';
import {dateLabel,diaryFields,hasDiary,number,statusLabels,timestamp} from './report-format.js';

function Modal({children,close,drawer=false,label}){
 const ref=useRef(null);
 useEffect(()=>{
  const previous=document.activeElement;
  const node=ref.current;
  node.showModal();
  return ()=>{node.close();previous?.focus({preventScroll:true});};
 },[]);
 return <dialog className={drawer?'report-drawer':'pdf-options'} aria-label={label} ref={ref}
  onCancel={e=>{e.preventDefault();close();}}>{children}</dialog>;
}
export function PdfExport({data,owner,day}){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function generate(e){
  e.preventDefault();setBusy(true);setError('');
  const form=new FormData(e.currentTarget);
  try{
   const filters=new URLSearchParams({start:day??data.days[0].day,end:day??data.days.at(-1).day});
   if(owner!=null) filters.set('user',String(owner));
   const response=await fetch('/api/workspace?'+filters,{cache:'no-store'});
   if(!response.ok) throw new Error('Falha ao consultar o relatório autorizado.');
   const current=await response.json();
   const {makePdf}=await import('./report-pdf.js');
   const blob=await makePdf(current,{owner,day,detail:form.get('layout')==='detail',goals:form.has('goals'),charts:form.has('charts'),diaries:form.has('diaries')});
   const who=data.people.find(p=>String(p.id)===String(owner))?.name??'equipe';
   const slug=who.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-');
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download='relatorio-comercial-'+slug+'-'+(day??(data.days[0].day+'_'+data.days.at(-1).day))+'.pdf';
   link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);setOpen(false);
  }catch{setError('Não foi possível gerar o PDF. Tente novamente.');}
  finally{setBusy(false);}
 }
 return <><button onClick={()=>{setError('');setOpen(true);}}><FileDown size={16}/>{day?'PDF diário':'PDF'}</button>
 {open&&<Modal close={()=>{if(!busy)setOpen(false);}} label="Exportar relatório em PDF"><form onSubmit={generate}>
 <h2>Exportar relatório em PDF</h2><p>{data.people.find(p=>String(p.id)===String(owner))?.name??'Equipe comercial'} · {dateLabel(day??data.days[0].day)}{!day&&' a '+dateLabel(data.days.at(-1).day)}</p>
 {!day&&<><label>Formato<select name="layout"><option value="summary">Relatório resumido</option><option value="detail">Matriz de produção detalhada</option></select></label>{data.fullMonth!==false&&<label><input type="checkbox" name="goals" defaultChecked/> Incluir metas e atingimento</label>}<label><input type="checkbox" name="charts" defaultChecked/> Incluir gráficos de desempenho</label></>}
 <label><input type="checkbox" name="diaries"/> Incluir diários comerciais</label>
 {error&&<p role="alert">{error}</p>}<div className="actions"><button type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button><button className="primary" disabled={busy}>{busy?'Gerando…':'Baixar PDF'}</button></div></form></Modal>}</>;
}
export function DayDetail({data,owner,selection,setSelection,close,onDay,admin}){
 const {day,metric}=selection;
 const index=data.days.findIndex(d=>d.day===day);
 const record=data.reports.find(r=>String(r.user)===String(owner)&&r.day===day);
 const locked=['submitted','resubmitted'].includes(record?.status);
 const navigate=offset=>setSelection({day:data.days[index+offset].day});
 return <Modal close={close} drawer label="Relatório diário"><div className="section-head"><div><h2>Relatório de {dateLabel(day)}</h2><p>{data.people.find(p=>String(p.id)===String(owner))?.name}</p></div><button aria-label="Fechar relatório" onClick={close}><X size={18}/></button></div>
 <div className="day-nav"><button disabled={index===0} onClick={()=>navigate(-1)}><ChevronLeft size={16}/>Anterior</button><button disabled={index===data.days.length-1} onClick={()=>navigate(1)}>Próximo<ChevronRight size={16}/></button></div>
 <p className="day-state">{statusLabels[record?.status]??(day>data.today?'Data futura':'Sem relatório')} · {data.days[index]?.working?'Dia útil':'Dia não útil'}</p>
 {record?.submittedAt&&<p>Enviado em {timestamp(record.submittedAt)}</p>}{record?.updatedAt&&<p>Atualizado em {timestamp(record.updatedAt)}</p>}
 {record?.reason&&<p className="notice">Motivo da correção: {record.reason}</p>}
 {[...new Set(data.metrics.map(m=>m.group))].map(group=><section key={group}><h3>{group}</h3><dl className="day-metrics">{data.metrics.filter(m=>m.group===group).map(m=><div className={metric===m.id?'selected':''} key={m.id}><dt>{m.name}</dt><dd>{number(record?.data[m.id])}</dd></div>)}</dl></section>)}
 <h3><BookOpen size={16}/> Diário comercial</h3>
 {hasDiary(record)?diaryFields.map(([k,label])=><section key={k}><strong>{label}</strong><p className="diary-text">{record.diary[k]?.trim()?record.diary[k]:'Sem registro'}</p></section>):<p>Nenhum registro no diário comercial para esta data.</p>}
 <div className="actions"><PdfExport data={data} owner={owner} day={day}/>{day<=data.today&&(admin?locked:!locked)&&<button className="primary" onClick={()=>onDay(day)}>{admin?'Solicitar correção':'Editar produção'}</button>}</div>
 </Modal>;
}
