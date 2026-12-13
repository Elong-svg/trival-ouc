$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
docker info --format '{{.ServerVersion}}' 2>$null
if ($LASTEXITCODE) {
    docker desktop start
    if ($LASTEXITCODE) { throw '请先启动 Docker Desktop，再重试。' }
}
if (!(Test-Path '.env.campus')) {
    $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    "YX_DB_PASSWORD=$password`nYX_DEMO=1" | Set-Content -Encoding ascii .env.campus
}
docker compose --env-file .env.campus up -d --wait
if ($LASTEXITCODE) { throw '请先启动 Docker Desktop，再重试。' }
