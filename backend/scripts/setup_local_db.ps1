# Local setup on Windows PostgreSQL 18: one user `hub`, a dev and a test database, both migrated,
# and the ignored backend/.env and backend/.env.test. Safe to re-run (resets the hub password).
# Run: powershell -ExecutionPolicy Bypass -File backend\scripts\setup_local_db.ps1
$ErrorActionPreference = "Stop"
$psql = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$backend = Split-Path $PSScriptRoot -Parent
$secure = Read-Host "Password of the local 'postgres' superuser" -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))

function Invoke-Super([string]$sql) {
    $out = & $psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt -c $sql
    if ($LASTEXITCODE -ne 0) { throw "psql failed" }
    $out
}

Push-Location $backend
try {
    $password = (uv run python -c "import secrets; print(secrets.token_urlsafe(32))").Trim()
    $secret = (uv run python -c "import secrets; print(secrets.token_urlsafe(48))").Trim()
    $verb = if (Invoke-Super "SELECT 1 FROM pg_roles WHERE rolname = 'hub'") { "ALTER" } else { "CREATE" }
    Invoke-Super "$verb ROLE hub LOGIN PASSWORD '$password'" | Out-Null
    foreach ($db in "icrisat_data_hub", "icrisat_data_hub_test") {
        if (-not (Invoke-Super "SELECT 1 FROM pg_database WHERE datname = '$db'")) {
            Invoke-Super "CREATE DATABASE $db OWNER hub ENCODING 'UTF8' TEMPLATE template0" | Out-Null
        }
        Invoke-Super "ALTER DATABASE $db OWNER TO hub" | Out-Null
        & $psql -h 127.0.0.1 -U postgres -d $db -v ON_ERROR_STOP=1 -q -c "ALTER SCHEMA public OWNER TO hub"
        $file = if ($db.EndsWith("_test")) { ".env.test" } else { ".env" }
        [IO.File]::WriteAllLines("$backend\$file", @(  # no BOM, no quotes
            "DATABASE_URL=postgresql+psycopg://hub:$password@127.0.0.1:5432/$db",
            "HUB_AUTH_SECRET=$secret"))
        $env:DATABASE_URL = "postgresql+psycopg://hub:$password@127.0.0.1:5432/$db"
        uv run alembic upgrade head
        if ($LASTEXITCODE -ne 0) { throw "Migrating $db failed" }
    }
    Write-Host "Done: both databases migrated; backend/.env and backend/.env.test written."
}
finally {
    Remove-Item Env:PGPASSWORD, Env:DATABASE_URL -ErrorAction SilentlyContinue
    Pop-Location
}
