param([switch]$SkipBuild, [string]$ReviewedMigration)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location (Split-Path $PSScriptRoot)
$release=git rev-parse HEAD
if (git status --porcelain) {throw 'Commit changes before deploying'}
if (!$SkipBuild) {
 npm.cmd --prefix client ci
 npm.cmd --prefix server ci
 npm.cmd --prefix server run check
 npm.cmd --prefix server test
 npm.cmd --prefix client test
 npm.cmd --prefix client run build
 npm.cmd --prefix client run test:browser
}
$secret = (Get-Content server/.env | Where-Object {$_ -match '^SUPABASE_SECRET_KEY='}) -replace '^SUPABASE_SECRET_KEY=', ''
if (!$secret) {throw 'Missing local secret for bundle scan'}
foreach ($file in Get-ChildItem client/dist -File -Recurse) {
 $contents=[IO.File]::ReadAllText($file.FullName)
 if ($contents.Contains($secret) -or $contents.Contains('sb_secret_')) {throw 'Secret detected in build'}
}
if ($ReviewedMigration) {
 if ($ReviewedMigration -notmatch '^server/supabase/[a-z0-9_]+\.sql$' -or $ReviewedMigration -match '/(reset_commercial|schema)\.sql$') {throw 'Invalid incremental migration'}
 if ($env:DATA_CONTROL_DATABASE_URL -notmatch 'lntwexedkbcrmayltrwo\.') {throw 'Verify project reference in DATA_CONTROL_DATABASE_URL'}
 $env:PGDATABASE=$env:DATA_CONTROL_DATABASE_URL
 try {psql -X -v ON_ERROR_STOP=1 -f $ReviewedMigration} finally {Remove-Item Env:PGDATABASE}
}
$archive=Join-Path $env:TEMP "data-control-$release.tar.gz"
tar -czf $archive client/dist server/app.ts server/analytics.ts server/package.json server/package-lock.json deploy/activate.sh
scp $archive "alencar-transfers-vps:dc-$release.tar.gz"
ssh alencar-transfers-vps "sudo -n /usr/local/sbin/deploy-alencar-data-control $release"
