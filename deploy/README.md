# Data Control no Runstack

A primeira versão em produção é a9a0d23d66dfc6ad829c08e9cc4a98fd483c5a20. O serviço usa uma cópia dedicada de Node 24.24.0. O Node padrão da VPS é 20. A API usa apenas módulos nativos em produção. A instalação offline pelo npm do sistema pode emitir EBADENGINE.

## Atualizar

Em PowerShell 7.3 ou superior, na raiz de um checkout limpo em main, com Node 24+, Chrome e server/.env configurado:

```powershell
git status -sb
ssh alencar-transfers-vps 'readlink /srv/alencar-data-control/current'
./deploy/release.ps1
```

Guarde o SHA anterior. A rotina usa os lockfiles, valida o projeto local, envia a compilação e as fontes necessárias, ativa o link current atomicamente e reinicia apenas alencar-data-control. Se a validação local da API ou do Nginx falhar, retorna ao link anterior. A primeira instalação não tem versão anterior.

Para uma migração incremental já revisada, confira o histórico de sales_intelligence no projeto lntwexedkbcrmayltrwo. Aplique somente o SQL pendente pelo Supabase, registre sua versão e execute a rotina acima. Alternativamente, com psql e DATA_CONTROL_DATABASE_URL apontando para o projeto via TLS, use ./deploy/release.ps1 -ReviewedMigration server/supabase/nome_revisado.sql. Nesse modo o psql executa o arquivo diretamente e o registro da versão deve ser feito separadamente. Nunca reaplique os arquivos históricos de criação e reset.

## Reverter versão

```powershell
ssh alencar-transfers-vps 'ls /srv/alencar-data-control/releases'
$sha = 'a9a0d23d66dfc6ad829c08e9cc4a98fd483c5a20'
ssh alencar-transfers-vps "sudo bash /srv/alencar-data-control/releases/$sha/deploy/activate.sh $sha"
curl.exe -fsS https://alencarmotorsdatacontrol.com/api/session
curl.exe -fsS https://alencarmotorstransfers.com/
```

Substitua o SHA pela versão desejada. O rollback da aplicação preserva o banco. O ambiente fica em /etc/alencar-data-control/api.env, fora das versões. As sessões em memória expiram ao reiniciar a API. Os lembretes são consultados pelo painel, sem tarefas agendadas. Staging e produção compartilham o serviço e os dados.

## Referência para reversão de DNS

Antes da publicação, o domínio raiz tinha quatro registros A sem proxy para 185.199.108.153, 185.199.109.153, 185.199.110.153 e 185.199.111.153. O www era CNAME sem proxy para joaovicpugliesi.github.io. Todos usavam TTL automático. Staging não existia. O registro api é independente. Em caso de reversão de DNS, restaure somente esses destinos e remova apenas as três rotas do Data Control no túnel, mantendo as regras do Transfers e o fallback 404. A configuração remota passou da versão 3 à 5.
