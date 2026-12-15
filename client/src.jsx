import {Accounts,Audit,Password} from './accounts.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Eye, EyeOff, Activity, ArrowDownToLine, ArrowRight, BarChart3, CalendarDays, CarFront, ClipboardList, LayoutGrid, LogOut, Menu, Target, TrendingUp, Users, X } from 'lucide-react';
import './style.css';
import {BookOpen} from 'lucide-react';
import {DayDetail,PdfExport} from './report-details.jsx';
import {diaryFields,hasDiary,number,percent,statusLabels} from './report-format.js';

const monthLabel = month => new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format();
const initials=name=>name.split(' ').slice(0,2).map(word=>word[0]).join('');
const tabs=[
 ['overview','Visão geral','Meu painel',LayoutGrid],
 ['consultants','Consultores',null,Users],
 ['reports','Produção diária','Minha produção',ClipboardList],
 ['goals','Metas','Minhas metas',Target],
 ['matrix','Relatórios','Meu histórico',BarChart3],
];
async function api(path,method='GET',data){
 const response=await fetch('/api/'+path,{method,headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
 const result=await response.json();
 if(!response.ok) throw Error(result.error||'Não foi possível concluir a operação.');
 return result;
}

function Login({onLogin}){
 const [visible,show]=useState(false);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 async function submit(event){
  event.preventDefault(); setError(''); setBusy(true);
  const fields=Object.fromEntries(new FormData(event.currentTarget));
  fields.username=fields.username.trim().toLowerCase();
  try { onLogin((await api('login','POST',fields)).user); }
  catch(e){ setError(e.message); }
  finally { setBusy(false); }
 }
 return <main className="login"><div className="login-copy"><Brand/><div><p className="eyebrow">GESTÃO COMERCIAL</p><h1>Acompanhe a operação comercial.</h1><p>Produção diária, metas e desempenho da equipe Alencar Motors.</p></div><CarFront size={130} strokeWidth={0.6} aria-hidden="true"/></div><section className="login-panel"><form onSubmit={submit}><Brand/><h2>Acesse sua conta</h2><p className="muted">Entre com seu usuário e senha.</p><label>Usuário<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} pattern="\s*[a-zA-Z0-9._\-]{3,40}\s*" title="Use de 3 a 40 letras sem acento, números, pontos, traços ou sublinhados." required /></label><div className="login-secret"><label>Senha<input type={visible?'text':'password'} name="password" autoComplete="current-password" required /></label><button type="button" aria-label={visible?'Ocultar senha':'Mostrar senha'} onClick={()=>show(!visible)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>{error&&<p role="alert" className="notice">{error}</p>}<button className="primary" disabled={busy}>{busy?'Entrando…':'Entrar'} <ArrowRight size={17}/></button></form></section></main>;
}
function Brand(){return <div className="brand"><span className="mark"><CarFront size={23}/></span><span><strong>Alencar Motors</strong><small>Sales Intelligence</small></span></div>;}
function Card({icon:Icon,label,value,children}){return <article className="card kpi"><div className="kpi-top"><span>{label}</span><span className="tile"><Icon size={17}/></span></div><strong>{value}</strong><div className="muted detail">{children}</div></article>;}
function Progress({value,max}){return <div className="track"><span style={{width:(max>0?Math.min(100,(value??0)/max*100):0)+'%'}}/></div>;}
function Chart({series}){
 const [point,setPoint]=useState(null);
 const ceiling=Math.max(4,Math.ceil(Math.max(...series.flatMap(s=>[s.actual??0,s.planned??0]))/4)*4);
 const coords=(key)=>series.flatMap((s,i)=>s[key]==null?[]:[[52+i/(series.length-1)*786,224-s[key]/ceiling*190]]);
 const actual=coords('actual'), planned=coords('planned');
 const visible=series[point??-1];
 const pointer=actual.at(-1);
 const labels=series.map((s,i)=>i===0||i===series.length-1||(i+1)%5===0?i:null).filter(i=>i!==null);
 return <section className="card section chart">
  <div className="section-head"><div><h2>Evolução comercial</h2><p>Vendas acumuladas ao longo do mês</p></div><div className="legend"><span>Realizado</span><span>Planejado</span></div></div>
  <svg role="img" aria-label="Vendas acumuladas comparadas à meta por dia" viewBox="0 0 860 255" onMouseLeave={()=>setPoint(null)}>
   {[0,1,2,3,4].map(i=><g key={i}><line x1="52" x2="838" y1={224-i*47.5} y2={224-i*47.5} stroke="#eee9eb"/><text x="38" y={228-i*47.5} textAnchor="end">{number(ceiling*i/4)}</text></g>)}
   {labels.map(i=><text key={i} textAnchor="middle" x={52+i/(series.length-1)*786} y="247">{series[i].day.slice(-2)}</text>)}
   {actual.length>0&&<polygon fill="#f8eaef" points={[[actual[0][0],224],...actual,[pointer[0],224]].map(x=>x.join(',')).join(' ')}/>}
   <polyline fill="none" stroke="#9c939a" strokeWidth="2" strokeDasharray="6 6" points={planned.map(x=>x.join(',')).join(' ')}/>
   <polyline fill="none" stroke="#861433" strokeWidth="3" strokeLinejoin="round" points={actual.map(x=>x.join(',')).join(' ')}/>
   {pointer&&<circle cx={pointer[0]} cy={pointer[1]} r="4" fill="#861433"/>}
   {series.map((s,i)=><rect key={s.day} fill="transparent" x={39+i/(series.length-1)*786} width={786/(series.length-1)} y="20" height="205" onMouseEnter={()=>setPoint(i)}/>)}
  </svg>
  <p className="chart-detail" aria-live="polite">{visible? 'Dia '+visible.day.slice(-2)+' · '+number(visible.actual)+' vendas · '+number(visible.planned)+' planejadas':'Planejamento distribuído pelos dias úteis'}</p>
 </section>;
}
function Ranking({data,onOpen,full}){
 return <section className="card section"><div className="section-head"><div><h2>Performance por consultor</h2><p>Ordenado por vendas realizadas</p></div>{!full&&<button className="link" onClick={onOpen}>Ver equipe <ArrowRight size={16}/></button>}</div>
  {!data.ranking.length&&<p className="muted">Nenhum consultor disponível.</p>}
  {data.ranking.map((person,i)=><div className="rank" key={person.id}><span className="position">{i+1}</span><span className="avatar">{initials(person.name)}</span><div className="rank-body"><div><strong>{person.name}</strong><span>{number(person.totals.sales)} / {number(person.target)} vendas</span></div><Progress value={person.totals.sales} max={person.target}/>{full&&<p>Atendimentos: {number(person.totals.contacts)} · Simulações: {number(person.totals.simulations)} · Dias sem envio: {person.missing}</p>}</div><strong>{percent(person.totals.sales,person.target)}</strong></div>)}
 </section>;
}
function PendingReports({openReport}){
 const [pending,setPending]=useState([]);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true,sequence=0;
  async function refresh(){
   if(document.hidden)return;
   const current=++sequence;
   try{
    const rows=await api('pending-reports');
    if(active&&sequence===current){setPending(rows);setFailed(false);}
   }catch{if(active&&sequence===current)setFailed(true);}
  }
  refresh();
  const interval=setInterval(refresh,60000);
  window.addEventListener('focus',refresh);
  return ()=>{active=false;clearInterval(interval);window.removeEventListener('focus',refresh);};
 },[]);
 if(!failed&&!pending.length)return null;
 return <section className="card section"><h2>Precisa da sua atenção</h2>
 {failed&&<p role="status">Não foi possível atualizar as pendências.</p>}
 {pending.map(row=><div className="section-head pending-report" key={row.day}><div>
 <strong>{row.status==='correction'?'Correção solicitada':'Rascunho aguardando envio'} · {row.day.split('-').reverse().join('/')}</strong>
 {row.status==='correction'&&<p>{row.reason}</p>}</div>
 <button onClick={()=>openReport(row.day)}>{row.status==='correction'?'Revisar relatório':'Revisar e enviar'}</button></div>)}</section>;
}
function ManagementPending({data,openReport}){
 return <section className="card section"><h2>Pendências de envio por consultor</h2>
 <div className="table-wrap"><table><thead><tr><th>Consultor</th><th>Rascunho salvo</th><th>Correção solicitada</th><th>Sem registro¹</th></tr></thead>
 <tbody>{data.ranking.filter(p=>p.active!==false).map(person=>{
  const records=new Map(data.reports.filter(r=>r.user===person.id).map(r=>[r.day,r]));
  const groups=[...['draft','correction'].map(status=>[...records.values()].filter(r=>r.status===status).map(r=>r.day)),data.days.filter(d=>d.working&&d.day<data.today&&!records.has(d.day)).map(d=>d.day)];
  return <tr key={person.id}><th>{person.name}</th>{groups.map((days,i)=><td key={i}>{days.length?<details><summary>{days.length}</summary>{days.map(day=><button key={day} onClick={()=>openReport(day,person.id)}>{day.split('-').reverse().join('/')}</button>)}</details>:'0'}</td>)}</tr>;
 })}</tbody></table></div><small>¹ Dias úteis anteriores a hoje no período selecionado.</small></section>;
}
function Overview({data,user,setPage,openReport}){
 const {totals,target}=data;
 const leads=totals.crm==null&&totals.carchat==null?null:(totals.crm??0)+(totals.carchat??0);
 const admin=['admin','leader'].includes(user.role);
 return <>
 {!admin&&<PendingReports openReport={openReport}/>}
 <div className="kpis">
  <Card label="Leads recebidos" icon={Users} value={number(leads)}>Soma dos canais CRM e Carchat</Card>
  <Card label="Atendimentos realizados" icon={Activity} value={number(totals.contacts)}>{percent(totals.contacts,leads)} dos leads · razão operacional</Card>
  <Card label="Vendas realizadas" icon={CarFront} value={number(totals.sales)}>Meta mensal de {number(target)} veículos</Card>
  <Card label="Atingimento da meta" icon={Target} value={percent(totals.sales,target)}><Progress value={totals.sales} max={target}/></Card>
 </div>
 <Chart series={data.series}/>
 {admin&&<Ranking data={data} onOpen={()=>setPage('consultants')}/>}
 {admin&&<ManagementPending data={data} openReport={openReport}/>}
 <section className="card section summary"><div><TrendingUp size={19}/><span>Projeção estimada</span><strong>{number(data.projection)} vendas</strong></div><div><CalendarDays size={19}/><span>Dias úteis restantes</span><strong>{data.workingDays-data.elapsed}</strong></div><div><ClipboardList size={19}/><span>Envios pendentes</span><strong>{data.missing}</strong></div></section>
 {target!==null&&<section className="card section summary"><div><Target size={19}/><span>Esperado até a data</span><strong>{number(data.expected)} vendas</strong></div><div><CarFront size={19}/><span>Vendas restantes</span><strong>{number(data.remaining)}</strong></div><div><Activity size={19}/><span>Vendas por dia útil restante</span><strong>{number(data.dailyRequired)}</strong></div></section>}
 {data.missing>0&&<p className="muted">Relatórios pendentes podem afetar a projeção de vendas.</p>}
 </>;
}
function Report({data,user,person,day,setDay,reload,month,dirtyRef}){
 const admin=['admin','leader'].includes(user.role);
 const owner=admin?(person||String(data.people[0]?.id??'')):String(user.id);
 const record=data.reports.find(r=>String(r.user)===owner&&r.day===day);
 const [values,setValues]=useState(record?.data??{});
 const [diary,setDiary]=useState(record?.diary??{});
 const [reason,setReason]=useState('');
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const original=record?.data??{};
 const dirty=!admin && (JSON.stringify(values)!==JSON.stringify(original)||diaryFields.some(([k])=>(diary[k]??'')!==(record?.diary?.[k]??'')));
 useEffect(()=>{setValues(record?.data??{});setDiary(record?.diary??{});setReason('');},[owner,day,record?.version]);
 useEffect(()=>{
  dirtyRef.current=dirty;
  if(!dirty)return;
  function warn(e){e.preventDefault();}
  window.addEventListener('beforeunload',warn);
  return ()=>{window.removeEventListener('beforeunload',warn);dirtyRef.current=false;};
 },[dirty,dirtyRef]);
 const locked=['submitted','resubmitted'].includes(record?.status);
 async function save(action){
  setMessage('');setBusy(true);
  try {
   await api('report','PUT',{user:Number(owner),day,version:record?.version??0,data:values,diary,action,reason});
   await reload();setMessage(action==='save'?'Rascunho salvo. Você pode continuar depois ou enviar agora.':'Relatório atualizado.');
  } catch(e){setMessage(e.message);}
  finally{setBusy(false);}
 }
 return <section className="card section report">
  <div className="section-head"><div><h2>{data.people.find(p=>String(p.id)===owner)?.name??'Relatório diário'}</h2><p>{statusLabels[record?.status]??'Sem relatório'}{dirty?' · Alterações pendentes':''}</p></div><label>Data<input type="date" aria-label="Data do relatório" value={day} min={month+'-01'} max={data.days.filter(d=>d.day<=data.today).at(-1)?.day} onChange={e=>{if(e.target.value&&(!dirty||confirm('Descartar alterações pendentes?'))){setMessage('');setDay(e.target.value);}}}/></label></div>
  {record?.reason&&<p className="notice">Motivo da correção: {record.reason}</p>}
  <div className="metric-grid">{[...new Set(data.metrics.map(m=>m.group))].map(group=><fieldset key={group}><legend>{group}</legend>{data.metrics.filter(m=>m.group===group).map(m=><label key={m.id}>{m.name}<input type="number" min="0" max="1000000" step="1" disabled={admin||locked||day>data.today||busy} placeholder="—" value={values[m.id]??''} onChange={e=>{const input=e.target.value;setValues(previous=>{const next={...previous};if(input==='')delete next[m.id];else next[m.id]=Number(input);return next;});}}/></label>)}</fieldset>)}</div>
  <section className="diary-form"><h3><BookOpen size={17}/> Diário comercial</h3><p>Complemente seus indicadores com o contexto do seu dia de trabalho.</p>
  {diaryFields.map(([key,label])=><label key={key}>{label}<textarea maxLength={4000} rows={key==='summary'?4:2} value={diary[key]??''} disabled={admin||locked||day>data.today||busy} onChange={e=>setDiary({...diary,[key]:e.target.value})}/></label>)}
  <small>Evite registrar documentos, dados bancários ou outros dados pessoais sensíveis.</small></section>
  {admin&&locked&&<label>Motivo da correção<textarea value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>}
  <div className="actions">{!admin&&!locked&&<><button disabled={busy||day>data.today||!dirty} onClick={()=>save('save')}>Salvar rascunho</button><button className="primary" disabled={busy||day>data.today||!Object.keys(values).length} onClick={()=>save('submit')}>Enviar relatório</button></>}{admin&&locked&&<button className="primary" disabled={busy||!reason.trim()} onClick={()=>save('correct')}>Solicitar correção</button>}</div>
  {message&&<p role="status">{message}</p>}
 </section>;
}
function Goals({data,person,query,user,reload}){
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const scoped=person?data.people.filter(p=>String(p.id)===person):data.people;
 async function save(e){
  e.preventDefault();setBusy(true);
  const fields=Object.fromEntries(new FormData(e.currentTarget));
  try{await api('goal?'+query,'PUT',{user:Number(fields.user),metric:fields.metric,target:Number(fields.target)});await reload();setMessage('Meta salva.');}
  catch(err){setMessage(err.message);}
  finally{setBusy(false);}
 }
 return <section className="card section"><h2>Metas mensais</h2>
 {['admin','leader'].includes(user.role)&&<form className="goal-form" onSubmit={save}><label>Consultor<select name="user" required>{scoped.filter(p=>p.active!==false).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Indicador<select name="metric" defaultValue="sales">{data.metrics.filter(m=>m.aggregation==='sum').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Meta<input name="target" type="number" min="0" max="1000000" step="1" required/></label><button className="primary" disabled={busy||!scoped.some(p=>p.active!==false)}>Salvar meta</button></form>}
 {message&&<p role="status">{message}</p>}
 {data.goals.length?<div className="table-wrap"><table><thead><tr><th>Consultor</th><th>Indicador</th><th>Produção</th><th>Meta</th><th>Atingimento</th></tr></thead><tbody>{data.goals.map(g=>{const row=data.ranking.find(p=>p.id===g.user);return <tr key={g.user+g.metric}><td>{row?.name}</td><td>{data.metrics.find(m=>m.id===g.metric)?.name}</td><td>{number(row?.totals[g.metric])}</td><td>{number(g.target)}</td><td>{percent(row?.totals[g.metric],g.target)}</td></tr>;})}</tbody></table></div>:<p className="muted">Nenhuma meta cadastrada para o período.</p>}</section>;
}
function Matrix({data,query,person,onDay,admin}){
 const [selection,setSelection]=useState(null);
 const owner=person||String(data.people[0]?.id??'');
 const records=new Map(data.reports.filter(r=>String(r.user)===owner).map(r=>[r.day,r]));
 return <section className="card section"><div className="section-head"><div><h2>Matriz de produção</h2><p>{data.people.find(p=>String(p.id)===owner)?.name??'Nenhum consultor'} · — indica valor não informado</p></div><div className="export-actions"><PdfExport data={data} owner={person||(!admin?owner:null)}/><a className="button" href={'/api/export?'+query}><ArrowDownToLine size={16}/> CSV</a></div></div><div className="table-wrap"><table className="matrix"><thead><tr><th>Indicador</th>{data.days.map(d=><th className={d.day===data.today?'today':d.working?'':'weekend'} key={d.day}><button disabled={!owner} aria-label={'Visualizar relatório de '+d.day+(hasDiary(records.get(d.day))?' com diário comercial':'')} onClick={()=>setSelection({day:d.day})}>{d.day.slice(5).split('-').reverse().join('/')}{hasDiary(records.get(d.day))&&<span title="Contém diário comercial"><BookOpen size={12}/></span>}</button></th>)}<th>Total</th></tr></thead><tbody>{data.metrics.map(m=><tr key={m.id}><th>{m.name}</th>{data.days.map(d=><td key={d.day} className={d.day===data.today?'today':d.working?'':'weekend'}><button title={statusLabels[records.get(d.day)?.status]??'Sem relatório'} disabled={!owner} onClick={()=>setSelection({day:d.day,metric:m.id})}>{number(records.get(d.day)?.data[m.id])}</button></td>)}<td>{number(data.ranking.find(p=>String(p.id)===owner)?.totals[m.id])}</td></tr>)}</tbody></table></div>{selection&&<DayDetail data={data} owner={owner} selection={selection} setSelection={setSelection} close={()=>setSelection(null)} onDay={onDay} admin={admin}/>}</section>;
}
function Workspace({user,onLogout}){
 const admin=['admin','leader'].includes(user.role);
 const [page,setPage]=useState('overview');
 const [month,setMonth]=useState(today().slice(0,7));
 const [day,setDay]=useState(today());
 const [person,setPerson]=useState('');
 const [menu,setMenu]=useState(false);
 const [state,setState]=useState({});
 const dirtyRef=useRef(false);
 const last=new Date(month+'-01T12:00:00Z');
 last.setUTCMonth(last.getUTCMonth()+1,0);
 const [range,setRange]=useState(null);
 const start=range?.start??month+'-01',end=range?.end??last.toISOString().slice(0,10);
 const query=new URLSearchParams({month,...(page==='matrix'?{start,end}:{}),...(person?{user:person}:{})}).toString();
 const data=state.query===query?state.data:null;
 async function reload(){const next=await api('workspace?'+query);setState({query,data:next});}
 useEffect(()=>{let active=true;api('workspace?'+query).then(result=>{if(active)setState({query,data:result});}).catch(error=>{if(active)setState({query,error:error.message});});return()=>{active=false;};},[query]);
 const nav=tabs.filter(([, ,own])=>admin||own);
 if(admin)nav.push(['users','Usuários',null,Users]);
 if(user.role==='leader')nav.push(['audit','Auditoria',null,BookOpen]);
 const management=['users','audit'].includes(page);
 const title=page==='overview'?(admin?'Performance comercial':'Meu painel'):nav.find(t=>t[0]===page)?.[admin?1:2];
 const discard=()=>!dirtyRef.current||confirm('Descartar alterações pendentes?');
 function navigate(next){if(next===page||discard()){setPage(next);setMenu(false);}}
 function setPeriod(value){if(!value||!discard())return;setMonth(value);setRange(null);setDay(value===today().slice(0,7)?today():value+'-01');}
 return <div className="app">
  {menu&&<button className="scrim" aria-label="Fechar menu" onClick={()=>setMenu(false)}/>}
  <aside className={menu?'sidebar open':'sidebar'}><Brand/><div className="nav-label">OPERAÇÃO COMERCIAL</div><nav>{nav.map(([id,label,own,Icon])=><button key={id} className={page===id?'active':''} aria-current={page===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={19}/>{admin?label:own}</button>)}</nav><div className="account"><span className="avatar">{initials(user.name)}</span><span><strong>{user.name}</strong><small>{user.role==='leader'?'Líder':admin?'Administrador':'Consultor de vendas'}</small></span><Password api={api}/><button onClick={()=>{if(discard())onLogout();}} aria-label="Sair" title="Sair"><LogOut size={17}/></button></div></aside>
  <div className="main"><header className="top"><button className="mobile" aria-label="Abrir menu" onClick={()=>setMenu(!menu)}>{menu?<X size={20}/>:<Menu size={20}/>}</button><span>Sales Intelligence <span className="crumb">/</span> <strong>{admin?nav.find(t=>t[0]===page)?.[1]:title}</strong></span><span className="top-date"><CalendarDays size={15}/>{new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(today()))}</span></header>
   <main className="content"><div className="page-head"><div><p className="eyebrow">{admin?'GESTÃO COMERCIAL':'ÁREA DO CONSULTOR'}</p><h1>{title}</h1><p>{management?(page==='users'?'Gerencie contas, funções e permissões.':'Contas, metas e produção comercial'):page==='overview'?(admin?'Acompanhamento mensal da operação':'Olá, '+user.name.split(' ')[0]+'. Acompanhe seus resultados do mês.'):page==='matrix'?start.split('-').reverse().join('/')+' a '+end.split('-').reverse().join('/'):'Período de '+monthLabel(month)}</p></div>{!management&&<div className="filters">{page==='matrix'?<><label>Data inicial<input type="date" value={start} onChange={e=>{if(e.target.value)setRange({start:e.target.value,end});}}/></label><label>Data final<input type="date" value={end} onChange={e=>{if(e.target.value)setRange({start,end:e.target.value});}}/></label></>:<label><CalendarDays size={16}/><input aria-label="Selecionar mês" type="month" value={month} onChange={e=>setPeriod(e.target.value)}/></label>}{admin&&<select aria-label="Filtrar consultor" value={person} onChange={e=>{if(discard())setPerson(e.target.value);}}><option value="">Todos os consultores</option>{data?.people.map(p=><option key={p.id} value={p.id}>{p.name}{p.active===false?' · Histórico':''}</option>)}</select>}</div>}</div>
    {admin&&page==='users'&&<Accounts api={api} user={user} reload={reload}/>}
    {user.role==='leader'&&page==='audit'&&<Audit api={api}/>}
    {management?null:!data?(state.error&&state.query===query?<p className="notice" role="alert">{state.error}</p>:<p role="status">Carregando dados…</p>):<>
    {page==='overview'&&<Overview data={data} user={user} setPage={navigate} openReport={(date,owner)=>{setMonth(date.slice(0,7));setDay(date);if(owner)setPerson(String(owner));navigate('reports');}}/>}
    {page==='consultants'&&<Ranking data={data} full/>}
    {page==='reports'&&<Report key={query+day} data={data} user={user} person={person} day={day} setDay={setDay} reload={reload} month={month} dirtyRef={dirtyRef}/>}
    {page==='goals'&&<Goals data={data} user={user} person={person} query={query} reload={reload}/>}
    {page==='matrix'&&<Matrix key={query} admin={admin} data={data} person={person} query={query} onDay={value=>{setMonth(value.slice(0,7));setDay(value);navigate('reports');}}/>}
    </>}
   </main>
  </div>
 </div>;
}
function App(){
 const [user,setUser]=useState(undefined);
 useEffect(()=>{api('session').then(s=>setUser(s.user)).catch(()=>setUser(null));},[]);
 if(user===undefined)return <p className="loading" role="status">Carregando…</p>;
 if(!user)return <Login onLogin={setUser}/>;
 return <Workspace user={user} onLogout={async()=>{await api('logout','POST');setUser(null);}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);

