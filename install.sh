#!/usr/bin/env bash
# FinançasApp — instalador 1 clique (Linux/macOS)
# Uso: ./install.sh   (idempotente; correr outra vez atualiza, dados ficam)
set -euo pipefail
DRY_RUN="${1:-}"
INSTALL_DIR="${FINANCAS_DIR:-$HOME/FinancasApp}"
echo "FinançasApp — a instalar/atualizar em $INSTALL_DIR"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker não encontrado."
  if [ "$(uname)" = "Darwin" ]; then
    echo "Instala o Docker Desktop: https://www.docker.com/products/docker-desktop/"
  else
    echo "Instala o Docker Engine: https://docs.docker.com/engine/install/"
    echo "(Debian/Ubuntu: curl -fsSL https://get.docker.com | sh)"
  fi
  echo "Depois corre este instalador outra vez."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "O Docker não está a correr. Arranca o Docker Desktop/serviço e repete."
  echo "Se o download falhar, verifica firewall/VPN (Docker Hub)."
  exit 1
fi

COMPOSE_CONTENT=$(cat <<'COMPOSE'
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
COMPOSE
)
if [ "$DRY_RUN" = "--dry-run" ]; then echo "[dry-run] nada foi escrito. Compose que seria usado em $INSTALL_DIR:"; printf '%s\n' "$COMPOSE_CONTENT"; exit 0; fi
mkdir -p "$INSTALL_DIR"
chmod 700 "$INSTALL_DIR" 2>/dev/null || true
# Não perder edições do utilizador sem rasto.
if [ -f "$INSTALL_DIR/compose.release.yml" ] && ! printf '%s\n' "$COMPOSE_CONTENT" | cmp -s - "$INSTALL_DIR/compose.release.yml"; then
  cp "$INSTALL_DIR/compose.release.yml" "$INSTALL_DIR/compose.release.yml.bak"
  echo "Compose anterior guardado em compose.release.yml.bak"
fi
printf '%s\n' "$COMPOSE_CONTENT" > "$INSTALL_DIR/compose.release.yml"

cd "$INSTALL_DIR"
echo "A descarregar a imagem (primeira vez demora)..."
if ! docker compose -f compose.release.yml pull; then
  echo "Download falhou. Causas comuns: firewall/VPN a bloquear o Docker Hub,"
  echo "ou imagem ainda privada (nesse caso: docker login ghcr.io)."
  exit 1
fi
docker compose -f compose.release.yml up -d --force-recreate
echo "A esperar a app ficar pronta..."
for i in $(seq 1 45); do
  if curl -fsS http://localhost:3001/api/health >/dev/null 2>&1; then
    echo "Pronto! http://localhost:3001"
    BOOT_URL="$(docker exec financas-app node scripts/bootstrap-url.mjs 2>/dev/null || echo http://localhost:3001)"
    (command -v xdg-open >/dev/null && xdg-open "$BOOT_URL") || (command -v open >/dev/null && open "$BOOT_URL") || true
    echo "Atualizar no futuro: corre este instalador outra vez (dados ficam)."
    exit 0
  fi
  sleep 2
done
echo "A app demorou a responder. Logs: docker compose -f compose.release.yml logs"
exit 1
