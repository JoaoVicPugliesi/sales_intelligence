import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {preview} from 'vite';

test('consultor salva o diário e consulta o relatório pelo histórico',async()=>{
 const server=await preview({configFile:false,preview:{host:'127.0.0.1',port:0}});
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage();
  const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',month:'2-digit',year:'numeric'}).format(new Date());
  const first=month+'-01',second=month+'-02';
  const user={id:1,name:'Ana Silva',role:'consultant'};
  const reports=[{user:1,day:first,status:'draft',data:{sales:0},version:1,diary:{summary:'Primeiro contato'}}];
  const days=[first,second].map(day=>({day,working:true}));
  const data={today:second,people:[user],ranking:[{...user,totals:{},missing:1,target:null}],totals:{},metrics:[{id:'sales',name:'Vendas',group:'Vendas'}],goals:[],days,series:days.map(({day})=>({day,actual:null,planned:null})),workingDays:2,elapsed:2,missing:1,reports};
  let signedIn=false;
  await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/api/login'){
    assert.deepEqual(route.request().postDataJSON(),{username:'ana.s-1_',password:'fixture'});
    signedIn=true;
    return route.fulfill({json:{user}});
   }
   if(path==='/api/users')return route.fulfill({json:[{...user,username:'ana',active:true}]});
   if(path==='/api/pending-reports')return route.fulfill({json:[{day:first,status:'draft'}]});
   if(path==='/api/report'){
    const input=route.request().postDataJSON();
    assert.equal(input.day,first);assert.equal(input.data.sales,0);
    Object.assign(reports[0],{diary:input.diary,version:2});
   }
   await route.fulfill({json:path==='/api/session'?{user:signedIn?user:null}:path==='/api/workspace'?data:{}});
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port);
  await page.getByText('Entre com seu usuário e senha.').waitFor();
  for(const [width,height] of [[1366,637],[1280,600],[375,667],[390,844]]){
   await page.setViewportSize({width,height});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight&&document.documentElement.scrollWidth<=innerWidth),width+'x'+height);
  }
  await page.setViewportSize({width:1366,height:637});
  await page.getByLabel('Usuário',{exact:true}).fill(' Ana.S-1_ ');
  await page.locator('input[name=password]').fill('fixture');
  await page.getByRole('button',{name:'Mostrar senha'}).click();
  assert.equal(await page.locator('input[name=password]').getAttribute('type'),'text');
  await page.getByRole('button',{name:'Entrar'}).click();
  await page.getByRole('button',{name:'Alterar minha senha'}).click();
  const save=page.locator('.account-dialog .primary');
  assert.ok(await save.evaluate(el=>el.offsetHeight>=42&&getComputedStyle(el).color==='rgb(255, 255, 255)'));
  await page.getByRole('button',{name:'Cancelar'}).click();
  await page.getByRole('button',{name:'Revisar e enviar'}).click();
  await page.getByLabel('Resumo do dia').waitFor();
  await page.getByRole('button',{name:'Meu histórico'}).click();
  const header=page.getByRole('button',{name:'Visualizar relatório de '+first+' com diário comercial'});
  await header.click();
  const drawer=page.getByRole('dialog',{name:'Relatório diário'});
  await drawer.getByText('Primeiro contato').waitFor();
  await drawer.getByRole('button',{name:'Próximo'}).click();
  await drawer.getByText('Nenhum registro no diário comercial para esta data.').waitFor();
  assert.equal(await drawer.getByRole('button',{name:'Próximo'}).isDisabled(),true);
  await drawer.getByRole('button',{name:'Fechar relatório'}).click();
  assert.equal(await header.evaluate(el=>document.activeElement===el),true);
  await page.locator('.matrix tbody td button').first().click();
  await drawer.locator('.selected').getByText('Vendas').waitFor();
  await drawer.getByRole('button',{name:'Editar produção'}).click();
  await page.getByLabel('Resumo do dia').fill('Nova visita\nRetorno amanhã');
  await page.getByRole('button',{name:'Salvar rascunho'}).click();
  await page.getByText('Rascunho salvo.').waitFor();
  await page.getByRole('button',{name:'Meu histórico'}).click();
  await header.click();await drawer.getByText('Nova visita Retorno amanhã').waitFor();
  await drawer.getByRole('button',{name:'PDF diário'}).click();
  const pdf=page.getByRole('dialog',{name:'Exportar relatório em PDF'});
  assert.equal(await pdf.getByRole('checkbox').isChecked(),false);
  await pdf.getByRole('checkbox').check();
  const download=page.waitForEvent('download');
  await pdf.getByRole('button',{name:'Baixar PDF'}).click();
  assert.match((await download).suggestedFilename(),/ana-silva.*\.pdf$/);
  assert.equal(await page.getByRole('button',{name:'Usuários'}).count(),0);
  user.role='admin';
  reports[0].status='submitted';
  await page.reload();
  await page.getByRole('button',{name:'Relatórios',exact:true}).click();
  await page.getByLabel('Filtrar consultor').selectOption('1');
  await header.click();
  await drawer.getByText('Nova visita Retorno amanhã').waitFor();
  await drawer.getByRole('button',{name:'Solicitar correção'}).click();
  assert.equal(await page.getByLabel('Resumo do dia').isDisabled(),true);
  await page.getByLabel('Motivo da correção').fill('Conferir as informações do dia.');
  assert.equal(await page.getByRole('button',{name:'Solicitar correção'}).isEnabled(),true);
  await page.getByRole('button',{name:'Usuários'}).click();
  assert.equal(await page.getByRole('button',{name:'Auditoria'}).count(),0);
  await page.getByText('Novo usuário').click();
  assert.equal(await page.locator('dialog option').count(),1);
  user.role='leader';user.active=false;data.ranking[0].active=false;
  await page.reload();
  await page.getByRole('button',{name:'Usuários'}).waitFor();assert.equal(await page.getByRole('button',{name:'Auditoria'}).count(),0);
  await page.locator('.account').getByText('Líder').waitFor();
  await page.getByRole('heading',{name:'Performance comercial'}).waitFor();
  await page.getByRole('button',{name:'Usuários'}).click();
  await page.getByText('Novo usuário').click();
  assert.equal(await page.locator('dialog option').count(),3);
 }finally{await browser?.close();await new Promise(resolve=>server.httpServer.close(resolve));}
});
