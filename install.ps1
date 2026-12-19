# FinançasApp — instalador 1 clique (Windows)
# Uso: duplo clique em Instalar-Financas.bat, ou:
#   powershell -ExecutionPolicy Bypass -File install.ps1
# Idempotente: correr outra vez atualiza a app; os dados (volume
# financas-data) nunca são apagados.
param([switch]$DryRun, [string]$InstallDir = "$env:USERPROFILE\FinancasApp")
$ErrorActionPreference = "Stop"
function Say($m) { Write-Host $m }
Say "FinançasApp — a instalar/atualizar em $InstallDir"

# 1. Docker no PATH (o instalador do Docker Desktop nem sempre atualiza
#    janelas já abertas — lição real de 2026-12-18)
$dockerBin = "C:\Program Files\Docker\Docker\resources\bin"
if ((Test-Path $dockerBin) -and ($env:Path -notlike "*$dockerBin*")) { $env:Path += ";$dockerBin" }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Say "Docker não encontrado. A tentar instalar o Docker Desktop (winget)..."
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    if (-not $DryRun) { winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements }
    Say "Docker Desktop instalado. Abre-o uma vez (aceita os termos), espera ficar verde e corre este instalador outra vez."
  } else {
    Say "Instala o Docker Desktop em https://www.docker.com/products/docker-desktop/ e corre este instalador outra vez."
  }
  exit 1
}

# 2. Engine a correr?
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Say "A abrir o Docker Desktop..."
  $desktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  if ((Test-Path $desktop) -and (-not $DryRun)) { Start-Process $desktop }
  $ok = $false
  foreach ($i in 1..60) { Start-Sleep 2; docker info *> $null; if ($LASTEXITCODE -eq 0) { $ok = $true; break } }
  if (-not $ok) { Say "O Docker não arrancou. Abre o Docker Desktop, espera 'Engine running' e repete. Se o download falhar, verifica firewall/VPN (Docker Hub)."; exit 1 }
}

# 3. Pasta + compose (imagem publicada, sem compilar)
if (-not $DryRun) { New-Item -ItemType Directory -Force $InstallDir | Out-Null }
# ACL: pasta de instalação só para o utilizador atual (dados vivem no
# volume Docker, mas compose/.env locais também são sensíveis).
if (-not $DryRun) { icacls $InstallDir /inheritance:r /grant:r "$env:USERNAME`:(OI)(CI)F" | Out-Null }
$compose = @"
services:
  financas:
    image: ghcr.io/gturtl3/financas-app:${FINANCAS_TAG:-latest}
    container_name: financas-app
    restart: unless-stopped
    cap_drop: [ALL]
    # Só para o entrypoint corrigir ownership do volume e largar para node
    cap_add: [CHOWN, DAC_READ_SEARCH, SETUID, SETGID]
    security_opt: ["no-new-privileges:true"]
    read_only: true
    tmpfs: ["/tmp"]
    ports:
      - "127.0.0.1:3001:3001"
    volumes:
      - financas-data:/data
    environment:
      API_TOKEN: "${API_TOKEN:-}"
      BACKUP_PASSPHRASE: "${BACKUP_PASSPHRASE:-}"
      ALLOWED_HOSTS: "${ALLOWED_HOSTS:-}"
      ALLOWED_ORIGIN: "${ALLOWED_ORIGIN:-}"
      TRUST_PROXY: "${TRUST_PROXY:-}"
      CORS_ORIGIN: "${CORS_ORIGIN:-http://localhost:3001}"
volumes:
  financas-data:
"@
if ($DryRun) { Say "[dry-run] escreveria $InstallDir\compose.release.yml"; Say $compose; exit 0 }
Set-Content -Path "$InstallDir\compose.release.yml" -Value $compose -Encoding UTF8
Push-Location $InstallDir
try {
  Say "A descarregar a imagem (primeira vez demora)..."
  docker compose -f compose.release.yml pull
  if ($LASTEXITCODE -ne 0) {
    Say "Download falhou. Causas comuns: firewall/VPN a bloquear o Docker Hub, ou imagem ainda privada (nesse caso: docker login ghcr.io)."
    exit 1
  }
  docker compose -f compose.release.yml up -d --force-recreate
  Say "A esperar a app ficar pronta..."
  $ready = $false
  foreach ($i in 1..45) {
    try { $r = Invoke-WebRequest "http://localhost:3001/api/health" -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}
    Start-Sleep 2
  }
  if ($ready) {
    $bootUrl = (docker exec financas-app node scripts/bootstrap-url.mjs 2>$null | Select-Object -First 1)
    if (-not $bootUrl) { $bootUrl = "http://localhost:3001" }
    Say "Pronto! A abrir a app (sessão de uso único)..."
    Start-Process $bootUrl
  }
  else { Say "A app demorou a responder. Vê os logs: docker compose -f compose.release.yml logs" }
  Say "Atualizar no futuro: corre este instalador outra vez (dados ficam). Parar: docker compose -f compose.release.yml down"
} finally { Pop-Location }
