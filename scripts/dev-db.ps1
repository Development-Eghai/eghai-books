<#
.SYNOPSIS
  Private PostgreSQL cluster for local development and tests. Does NOT touch any other Postgres on the machine.

.DESCRIPTION
  Cluster data lives in <repo>\.dev\pgdata on port 54329 (127.0.0.1 only). On first run it:
    * initialises the cluster with a random superuser password (stored in .dev\superuser.secret, gitignored)
    * creates the migration role (eghai_migrator, owns the schema) and the runtime role (eghai_app, NO BYPASSRLS)
    * creates the eghai_books_dev and eghai_books_test databases
    * writes backend\.env if it does not exist (random SECRET_KEY and role passwords)

.EXAMPLE
  .\scripts\dev-db.ps1 start     # init (first time) + start + ensure roles/DBs
  .\scripts\dev-db.ps1 status
  .\scripts\dev-db.ps1 stop
#>
param([ValidateSet("start", "stop", "status")][string]$Action = "start")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dev = Join-Path $root ".dev"
$data = Join-Path $dev "pgdata"
$port = 54329
$bin = $env:PG_BIN
if (-not $bin) { $bin = (Get-ChildItem "C:\Program Files\PostgreSQL" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "bin" }) }
if (-not $bin -or -not (Test-Path (Join-Path $bin "pg_ctl.exe"))) { throw "PostgreSQL binaries not found. Set PG_BIN to the folder containing pg_ctl.exe." }

function New-Secret([int]$n = 24) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ([Convert]::ToBase64String($b) -replace '[^A-Za-z0-9]', '') }
function Test-Running { $null -ne (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) }

switch ($Action) {
    "status" { if (Test-Running) { "running on 127.0.0.1:$port" } else { "stopped" }; return }
    "stop" { if (Test-Running) { & "$bin\pg_ctl.exe" -D $data stop -m fast | Out-Null; "stopped" } else { "not running" }; return }
}

New-Item -ItemType Directory -Force -Path $dev, "$dev\tmp" | Out-Null
$secretFile = Join-Path $dev "superuser.secret"
if (-not (Test-Path $data)) {
    $pw = New-Secret
    $pwfile = Join-Path "$dev\tmp" "pw.tmp"
    Set-Content -Path $pwfile -Value $pw -NoNewline -Encoding ascii
    & "$bin\initdb.exe" -D $data -U postgres --auth=scram-sha-256 --pwfile=$pwfile -E UTF8 --locale=C | Out-Null
    Remove-Item $pwfile -Force
    Set-Content -Path $secretFile -Value $pw -NoNewline -Encoding ascii
    "initialised cluster at $data"
}
if (-not (Test-Running)) {
    # Start detached: -w would hang the calling shell because the server inherits its pipes.
    Start-Process -FilePath "$bin\pg_ctl.exe" -ArgumentList @("-D", "`"$data`"", "-o", "`"-p $port -c listen_addresses=127.0.0.1`"", "-l", "`"$dev\postgres.log`"", "start") -WindowStyle Hidden | Out-Null
    for ($i = 0; $i -lt 40 -and -not (Test-Running); $i++) { Start-Sleep -Milliseconds 500 }
    if (-not (Test-Running)) { throw "PostgreSQL did not start. See $dev\postgres.log" }
}
"running on 127.0.0.1:$port"

$env:PGPASSWORD = (Get-Content $secretFile -Raw)
function Psql([string]$sql, [string]$db = "postgres") { & "$bin\psql.exe" -h 127.0.0.1 -p $port -U postgres -d $db -v ON_ERROR_STOP=1 -tAc $sql }
$hasRole = Psql "SELECT 1 FROM pg_roles WHERE rolname='eghai_app'"
$envFile = Join-Path $root "backend\.env"
if (-not $hasRole) {
    $mig = New-Secret; $app = New-Secret; $key = New-Secret 48
    Psql "CREATE ROLE eghai_migrator LOGIN PASSWORD '$mig' NOSUPERUSER NOCREATEROLE" | Out-Null
    Psql "CREATE ROLE eghai_app LOGIN PASSWORD '$app' NOSUPERUSER NOCREATEROLE NOBYPASSRLS" | Out-Null
    foreach ($db in "eghai_books_dev", "eghai_books_test") { Psql "CREATE DATABASE $db OWNER eghai_migrator ENCODING 'UTF8' TEMPLATE template0" | Out-Null }
    if (-not (Test-Path $envFile)) {
        @"
# Local development configuration - DO NOT COMMIT (gitignored). See .env.example for documentation.
APP_ENV=development
SECRET_KEY=$key
DATABASE_URL=postgresql+psycopg://eghai_app:$app@127.0.0.1:$port/eghai_books_dev
MIGRATION_DATABASE_URL=postgresql+psycopg://eghai_migrator:$mig@127.0.0.1:$port/eghai_books_dev
TEST_DATABASE_URL=postgresql+psycopg://eghai_app:$app@127.0.0.1:$port/eghai_books_test
TEST_MIGRATION_DATABASE_URL=postgresql+psycopg://eghai_migrator:$mig@127.0.0.1:$port/eghai_books_test
APP_BASE_URL=http://localhost:3000
EMAIL_BACKEND=console
"@ | Set-Content -Path $envFile -Encoding ascii
        "wrote $envFile"
    } else { "created roles/databases; $envFile already exists (passwords there will not match - recreate the cluster or edit it)" }
}
Remove-Item Env:PGPASSWORD
"ready. Next: cd backend; python -m alembic upgrade head"
