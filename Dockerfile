# syntax=docker/dockerfile:1
# FinançasApp — imagem única: frontend compilado servido pelo backend.
# Dados nunca entram na imagem: BD/backups vivem no volume /data.

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS backend-deps
# Ferramentas de compilação só neste stage: se faltar prebuild do
# better-sqlite3 para a arquitetura/Node, compila aqui; runtime fica slim.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /build/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    CONTAINER_LOCAL_ONLY=1 \
    DB_PATH=/data/financas.sqlite \
    STATIC_DIR=/app/frontend-dist \
    CORS_ORIGIN=http://localhost:3001
WORKDIR /app/backend
COPY --from=backend-deps /build/backend/node_modules ./node_modules
COPY backend/ ./
COPY --from=frontend-build /build/frontend/dist /app/frontend-dist
RUN mkdir -p /data && chown -R node:node /data /app
# Entrypoint root só para corrigir ownership de volumes antigos/root-owned
# e largar para node (ver docker-entrypoint.sh). A app nunca corre como root.
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# Checkout Windows pode gravar CRLF: shebang com \r falha com
# "exec ...: no such file or directory". Normalizar sempre na imagem.
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
 && chmod +x /usr/local/bin/docker-entrypoint.sh \
 && head -n 1 /usr/local/bin/docker-entrypoint.sh | grep -qx '#!/bin/sh'
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
VOLUME ["/data"]
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
