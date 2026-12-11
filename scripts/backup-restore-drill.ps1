<#
.SYNOPSIS
  A REAL backup and restore drill (acceptance TEST N). It does not just take a dump: it restores it into a scratch
  database and proves the restored data is complete and the audit hash chains still verify.

.DESCRIPTION
  1. pg_dump -Fc of the source database (custom format, compressed)
  2. SHA-256 of the dump file recorded next to it
  3. createdb <scratch>; pg_restore into it
  4. Compare row counts of every table with the source (must match exactly)
  5. Run `python -m app.cli verify-audit` against the RESTORED database (tamper evidence survives backup/restore)
  6. Drop the scratch database
  Exit code 0 only if every check passed.

  Dev/Windows drill. Production uses deploy/backup.sh (encrypted, uploaded off-host, retention-pruned) and the SAME
  restore + verification steps. A backup that has never been restored is not considered a backup.

.EXAMPLE
  .\scripts\backup-restore-drill.ps1                       # dev database
  .\scripts\backup-restore-drill.ps1 -Source eghai_books_test
#>
param(
    [string]$Source = "eghai_books_dev",
    [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "backups"),
    [string]$HostName = "127.0.0.1", [int]$Port = 54329
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$bin = $env:PG_BIN
if (-not $bin) { $bin = (Get-ChildItem "C:\Program Files\PostgreSQL" -Directory | Sort-Object Name -Descending | Select-Object -First 1 | ForEach-Object { Join-Path $_.FullName "bin" }) }
$env:PGPASSWORD = (Get-Content (Join-Path $root ".dev\superuser.secret") -Raw)
$scratch = "eghai_restore_drill_" + (Get-Date -Format "yyyyMMddHHmmss")
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$dump = Join-Path $OutDir ("{0}_{1}.dump" -f $Source, (Get-Date -Format "yyyyMMdd_HHmmss"))
$ok = $true
function Psql([string]$db, [string]$sql) { & "$bin\psql.exe" -h $HostName -p $Port -U postgres -d $db -v ON_ERROR_STOP=1 -tAc $sql }

try {
    "1/6 dumping $Source ..."
    & "$bin\pg_dump.exe" -h $HostName -p $Port -U postgres -Fc -f $dump $Source
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
    $hash = (Get-FileHash $dump -Algorithm SHA256).Hash
    Set-Content -Path "$dump.sha256" -Value "$hash  $(Split-Path $dump -Leaf)" -Encoding ascii
    "2/6 dump {0:N0} KB  sha256={1}" -f ((Get-Item $dump).Length / 1KB), $hash.Substring(0, 16)

    "3/6 restoring into scratch database $scratch ..."
    Psql "postgres" "CREATE DATABASE $scratch" | Out-Null
    # roles are cluster-level objects; privileges/policies are restored from the dump (owner/ACLs kept)
    & "$bin\pg_restore.exe" -h $HostName -p $Port -U postgres -d $scratch --exit-on-error $dump
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed" }

    "4/6 comparing row counts ..."
    $tables = Psql $Source "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1"
    $bad = @()
    foreach ($t in $tables) {
        $a = Psql $Source "SELECT count(*) FROM public.$t"
        $b = Psql $scratch "SELECT count(*) FROM public.$t"
        if ($a -ne $b) { $bad += "$t source=$a restored=$b" }
    }
    if ($bad) { throw ("row count mismatch: " + ($bad -join "; ")) }
    "    {0} tables identical" -f @($tables).Count
    $rls = Psql $scratch "SELECT count(*) FROM pg_class WHERE relkind='r' AND relnamespace='public'::regnamespace AND relforcerowsecurity"
    "    FORCE ROW LEVEL SECURITY preserved on $rls tables"
    if ([int]$rls -lt 20) { throw "row level security settings were not restored" }

    "5/6 verifying audit hash chains on the RESTORED database ..."
    $be = Join-Path $root "backend"
    $envLines = Get-Content (Join-Path $be ".env") | Where-Object { $_ -match '^DATABASE_URL=' }
    $url = ($envLines -replace '^DATABASE_URL=', '') -replace '/[^/]+$', "/$scratch"
    $env:DATABASE_URL = $url
    $env:TEMP = Join-Path $root ".dev\tmp"; $env:TMP = $env:TEMP; $env:PYTHONDONTWRITEBYTECODE = "1"
    Push-Location $be
    & ".\.venv\Scripts\python.exe" -m app.cli verify-audit
    $audit = $LASTEXITCODE
    Pop-Location
    Remove-Item Env:DATABASE_URL
    if ($audit -ne 0) { throw "audit chain verification FAILED on the restored database" }
}
catch { $ok = $false; Write-Host "DRILL FAILED: $_" -ForegroundColor Red }
finally {
    "6/6 dropping scratch database ..."
    try { Psql "postgres" "DROP DATABASE IF EXISTS $scratch WITH (FORCE)" | Out-Null } catch { Write-Host "could not drop $scratch : $_" }
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
if ($ok) { Write-Host "RESTORE DRILL PASSED  ($dump)" -ForegroundColor Green; exit 0 } else { exit 1 }
