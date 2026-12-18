#!/bin/sh
# Arranque do contentor: corrige ownership do volume de dados e larga
# privilégios para o utilizador node antes de arrancar a app.
#
# Porquê: volumes criados/copiados por versões antigas (ou `docker cp`)
# podem ter ficheiros root-owned; com USER node + cap_drop ALL a app abria
# a BD só de leitura ("attempt to write a readonly database"). O
# entrypoint corre como root só para o chown (caps CHOWN/SETUID/SETGID no
# compose) e executa a app como node. Dados nunca são apagados aqui.
set -eu

DATA_DIR="${FINANCAS_DATA_DIR:-/data}"
APP_USER="${FINANCAS_APP_USER:-node}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  if find "$DATA_DIR" ! -user "$APP_USER" -print -quit | grep -q .; then
    echo "[Finanças] A corrigir permissões do volume de dados (ficheiros de outro utilizador)..."
    if ! chown -R "$APP_USER:$APP_USER" "$DATA_DIR"; then
      echo "[Finanças] ERRO: não foi possível corrigir as permissões de $DATA_DIR." >&2
      echo "[Finanças] Atualiza o compose (cap_add CHOWN/SETUID/SETGID) e recria o contentor:" >&2
      echo "[Finanças]   docker compose pull && docker compose up -d --force-recreate" >&2
      echo "[Finanças] ERROR: could not fix permissions on $DATA_DIR. Update the compose file (cap_add CHOWN/SETUID/SETGID) and recreate the container. Your data was not deleted." >&2
      exit 1
    fi
  fi
  exec setpriv --reuid="$APP_USER" --regid="$APP_USER" --clear-groups "$@"
fi

exec "$@"
