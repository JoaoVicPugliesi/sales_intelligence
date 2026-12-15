import React,{useEffect,useRef,useState} from 'react';
import {KeyRound,Plus,Pencil,SlidersHorizontal} from 'lucide-react';
import './accounts.css';

const roles={sale:'Consultor de vendas',admin:'Administrador',leader:'Líder'};
const date=value=>value?new Date(value).toLocaleString('pt-BR',{timeZone:'America/Fortaleza',dateStyle:'short',timeStyle:'short'}):'Sem acesso';
const blank={name:'',username:'',role:'sale',active:true};
function Editor({account,leader,close,api,saved,self=false,onReset,reset=false}){
 const dialog=useRef(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const create=!self&&!account.id;
 const title=self?'Alterar minha senha':reset?'Redefinir senha':create?'Novo usuário':'Editar usuário';
 useEffect(()=>{dialog.current.showModal()},[]);
 async function save(event){
  event.preventDefault();
  const {name,username,password,repeat,current,role,active}=Object.fromEntries(new FormData(event.currentTarget));
  if(password!==repeat)return setError('As senhas não coincidem.');
  if(reset&&!confirm('Redefinir a senha de '+account.name+' e encerrar suas sessões?'))return;
  if(!reset&&!self&&(role!==account.role||account.active&&!active)&&!confirm('Confirmar '+roles[role]+' · '+(active?'Ativo':'Inativo')+' para '+name+'?'))return;
  setBusy(true);setError('');
  try{
   if(self)await api('password','PUT',{password,current});
   else if(reset)await api('users/'+account.id+'/reset','POST',{password});
   else await api(create?'users':'users/'+account.id,create?'POST':'PUT',{name,username:username.trim(),role,active:!!active,password});
   saved();
  }catch(e){setError(e.message);setBusy(false);}
 }
 return <dialog ref={dialog} className="account-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
 <form onSubmit={save}><h2>{title}</h2>
 {self&&<label>Senha atual<input required name="current" type="password" autoComplete="current-password"/></label>}
 {reset&&<p>{account.name} · @{account.username}</p>}
 {!reset&&!self&&<>
 <label>Nome completo<input required name="name" defaultValue={account.name} minLength={2} maxLength={120}/></label>
 <label>Nome de usuário<input required name="username" defaultValue={account.username} pattern="\s*[a-zA-Z0-9._\-]{3,40}\s*" title="3 a 40 letras sem acentos, números, ponto, traço ou sublinhado"/></label>
 <label>Função<select name="role" defaultValue={account.role}>{Object.keys(roles).filter(r=>leader||r==='sale').map(r=><option key={r} value={r}>{roles[r]}</option>)}</select></label>
 <label className="enabled"><input type="checkbox" defaultChecked={account.active} name="active"/>Conta ativa</label></>}
 {(create||reset||self)&&<><label>{create?'Senha inicial':'Nova senha'} (mínimo de 10 caracteres)<input required type="password" name="password" autoComplete="new-password" minLength={10}/></label>
 <label>Confirmar senha<input required type="password" name="repeat" autoComplete="new-password"/></label></>}
 {onReset&&<button type="button" disabled={busy} onClick={onReset}><KeyRound size={16}/>Redefinir senha</button>}
 {error&&<p role="alert">{error}</p>}
 <div className="actions"><button type="button" disabled={busy} onClick={close}>Cancelar</button><button className="primary" disabled={busy}>Salvar</button></div>
 </form></dialog>;
}
export function Password({api}){
 const [show,set]=useState(false);
 return <><button title="Alterar minha senha" aria-label="Alterar minha senha" onClick={()=>set(true)}><KeyRound size={16}/></button>
 {show&&<Editor api={api} self account={blank} close={()=>set(false)} saved={()=>{set(false);alert('Senha alterada.')}}/>}</>;
}
export function Accounts({api,user,reload}){
 const [rows,set]=useState(null),[editor,edit]=useState(null),[error,fail]=useState('');
 const [q,search]=useState(''),[role,filter]=useState(''),[status,toggle]=useState('');
 const [filters,setFilters]=useState(false);
 const leader=user.role==='leader';
 function load(){api('users').then(set).catch(e=>fail(e.message))}
 useEffect(load,[]);
 if(!rows)return <p>{error||'Carregando usuários…'}</p>;
 const list=rows.filter(u=>(u.name+' '+u.username).toLowerCase().includes(q.toLowerCase().trim())&&(!role||role===u.role)&&(!status||String(u.active)===status));
 const active=rows.filter(u=>u.active).length;
 return <>
 <div className="page-head users-head">
  <div><h1>Usuários</h1><p>Gerencie contas e permissões</p></div>
  <div className="users-buttons">
   <button aria-label="Filtros" title="Filtros" aria-expanded={filters} onClick={()=>setFilters(!filters)}><SlidersHorizontal size={17}/>{(q||role||status)&&'Filtrado'}</button>
   <button className="primary" onClick={()=>edit({account:blank})}><Plus size={18}/>Novo usuário</button>
  </div>
 </div>
 <section className="card section directory user-list">
 {filters&&<><p>{rows.length} usuários · {active} ativos · {rows.length-active} inativos</p>
 <p>{['Consultores','Administradores','Líderes'].map((label,i)=>label+' '+rows.filter(u=>u.role===Object.keys(roles)[i]).length).join(' · ')}</p>
 <div className="directory-tools"><input type="search" aria-label="Buscar usuário" placeholder="Nome ou usuário" value={q} onChange={e=>search(e.target.value)}/>
 <select aria-label="Função" value={role} onChange={e=>filter(e.target.value)}><option value="">Todas as funções</option>{Object.entries(roles).map(([r,label])=><option value={r} key={r}>{label}</option>)}</select>
 <select aria-label="Situação" value={status} onChange={e=>toggle(e.target.value)}><option value="">Todas as situações</option><option value="true">Ativos</option><option value="false">Inativos</option></select>
 <button onClick={()=>{search('');filter('');toggle('')}}>Limpar filtros</button></div></>}
 {error&&<p role="alert">{error}</p>}
 {!list.length&&<p>Nenhum usuário encontrado.</p>}
 {list.map(u=><article key={u.id}>
  <span className="avatar">{u.name.trim().slice(0,2).toUpperCase()}</span>
  <details><summary>{u.name}</summary><p>@{u.username} · Último acesso {date(u.last)}</p></details>
  <span className="user-role">{roles[u.role]}</span><small>{u.active?'Ativo':'Inativo'}</small>
  {user.id!==u.id&&(leader||u.role==='sale')&&<button onClick={()=>edit({account:u})}><Pencil size={18}/>Editar</button>}
 </article>)}
 {editor&&<Editor key={String(editor.reset)} onReset={editor.account.id&&editor.account.active&&!editor.reset?()=>edit({...editor,reset:true}):undefined} {...editor} api={api} leader={leader} close={()=>edit(null)} saved={()=>{edit(null);load();reload().catch(e=>fail(e.message))}}/>}
 </section></>;
}
export function Audit({api}){
 const [rows,set]=useState([]),[error,fail]=useState('');
 function load(before){api('audit'+(before?'?before='+before:'')).then(next=>set(before?[...rows,...next]:next)).catch(e=>fail(e.message))}
 useEffect(()=>{load()},[]);
 return <section className="card section directory"><h2>Histórico de alterações</h2>{error&&<p>{error}</p>}
 {rows.map(r=>{const [action,...record]=r.entity.split(':');return <details key={r.id}><summary>{date(r.recorded_at)} · {r.name} · {({create:'Criação',edit:'Alteração',reset:'Redefinição de senha',report:'Produção',goal:'Meta'})[action]} · #{record.join(' / ')}</summary>
 <strong>Antes</strong><pre>{JSON.stringify(r.previous,null,2)}</pre><strong>Depois</strong><pre>{JSON.stringify(r.current_value,null,2)}</pre></details>})}
 {rows.length>0&&rows.length%50===0&&<button onClick={()=>load(rows.at(-1).id)}>Ver anteriores</button>}</section>
}
