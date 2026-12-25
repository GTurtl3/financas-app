# syntax=docker/dockerfile:1
# FinançasApp — imagem única: frontend compilado servido pelo backend.
# Dados nunca entram na imagem: BD/backups vivem no volume /data.

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
# Allowlist explícita (nunca COPY frontend/ inteiro): só o que o build Vite
# lê. Um ficheiro estranho em frontend/ não entra no contexto (.dockerignore
# também é allowlist) nem na imagem.
COPY frontend/index.html frontend/vite.config.js frontend/tailwind.config.js frontend/postcss.config.js ./
COPY frontend/public ./public
COPY frontend/scripts ./scripts
COPY frontend/src ./src
RUN npm run build

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS backend-deps
# Ferramentas de compilação só neste stage: se faltar prebuild do
# better-sqlite3 para a arquitetura/Node, compila aqui; runtime fica slim.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /build/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    CONTAINER_LOCAL_ONLY=1 \
    DB_PATH=/data/financas.sqlite \
    STATIC_DIR=/app/frontend-dist \
    CORS_ORIGIN=http://localhost:3001
WORKDIR /app/backend
COPY --from=backend-deps /build/backend/node_modules ./node_modules
# Allowlist explícita (nunca COPY backend/ inteiro): runtime só precisa
# disto. Testes, .env.example e qualquer dado local ficam de fora por
# construção, não por denylist.
COPY backend/package.json backend/package-lock.json ./
COPY backend/server.js ./
COPY backend/src ./src
COPY backend/scripts/bootstrap-url.mjs ./scripts/bootstrap-url.mjs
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
