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
  await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/api/pending-reports')return route.fulfill({json:[{day:first,status:'draft'}]});
   if(path==='/api/report'){
    const input=route.request().postDataJSON();
    assert.equal(input.day,first);assert.equal(input.data.sales,0);
    Object.assign(reports[0],{diary:input.diary,version:2});
   }
   await route.fulfill({json:path==='/api/session'?{user}:path==='/api/workspace'?data:{}});
  });
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port);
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
 }finally{await browser?.close();await new Promise(resolve=>server.httpServer.close(resolve));}
});
