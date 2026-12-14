# Alencar Motors · Sales Intelligence

React + Vite em `client`. API HTTP Node.js em TypeScript em `server`. O banco principal é o Postgres do projeto Supabase existente, referência `lntwexedkbcrmayltrwo`.

## Executar localmente

Use Node.js 24 ou superior. Copie `server/.env.example` para `server/.env` e preencha `SUPABASE_SECRET_KEY` com uma chave de servidor do projeto. Mantenha a chave somente no ambiente da API.

Em terminais separados, usando PowerShell:

```powershell
cd server
npm.cmd ci
npm.cmd run dev
```

```powershell
cd client
npm.cmd ci
npm.cmd run dev
```

Abra `http://localhost:5175`. O Vite encaminha `/api` para `127.0.0.1:3001`. Em implantação HTTPS, configure um proxy de mesma origem para `/api` e habilite `SECURE_COOKIE=1`. As sessões atuais expiram junto com o token do Supabase e são mantidas em memória na instância da API.

## Acesso da equipe

Crie ou convide cada usuário pelo Supabase Auth com o e-mail de trabalho confirmado. Associe o UUID autenticado ao ID correspondente em `sales_intelligence.employees`, após conferir a identidade. O papel e o status ativo são conferidos no banco em cada operação.

```sql
insert into sales_intelligence.accounts (auth_id, employee_id)
values ('<UUID do usuário Auth>', <ID do colaborador>);
```

## Diário comercial e relatórios

A base vigente usa o esquema privado `sales_intelligence`. Para ativar o diário em um ambiente com essa base, aplique uma vez [report_diary.sql](server/supabase/report_diary.sql) no SQL Editor do projeto, antes de atualizar a API e o cliente. Esse arquivo contém a transação completa. Os arquivos `schema.sql` e `reset_commercial.sql` registram etapas anteriores. Reexecutar o reset apagaria dados comerciais.

O diário fica no próprio relatório, com até 4.000 caracteres por campo. Rascunho, envio e correção usam a mesma versão e a mesma transação dos indicadores. O banco guarda o histórico de alterações. A migração preserva relatórios existentes e mantém a tabela anterior de diários.

Na matriz, selecione uma data ou um valor para abrir o relatório diário. O PDF mensal e o CSV usam os relatórios enviados ou reenviados do período. O PDF diário também permite consultar um rascunho autorizado e mostra sua situação. Marque a opção de diários para incluir os textos. A geração do PDF ocorre no navegador com os dados autorizados pela API. O calendário atual considera segunda a sexta como dias úteis.

## Verificação

- Em `server`, execute `npm.cmd run check` e `npm.cmd test`. O teste de integração usa PostgreSQL local em memória.
- Em `client`, execute `npm.cmd test`, `npm.cmd run build` e `npm.cmd run test:browser`. O teste de navegador usa Chrome instalado, a compilação local e dados de teste.

