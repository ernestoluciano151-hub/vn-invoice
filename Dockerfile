# Imagem de produção do VN INVOICE (Fase 8). Guia oficial do Next.js «Self-hosting» e `output: "standalone"`.
#
#   docker build --target app   -t vn-invoice-app   .   → servidor Next.js mínimo (node server.js)
#   docker build --target tools -t vn-invoice-tools .   → migrações (prisma migrate deploy) e scripts de operação
#
# Nenhum segredo entra na imagem: tudo chega em tempo de execução, por Docker secrets (`<NOME>_FILE`, lidos em
# src/instrumentation.ts) ou variáveis públicas. O .dockerignore deixa de fora .env*, backups e chaves.

ARG NODE_IMAGE=node:24-bookworm-slim

# Base das fases que correm o Prisma CLI (gerar o cliente e migrar). A imagem slim não traz o OpenSSL; sem ele o
# Prisma não sabe que versão usar, avisa («Prisma failed to detect the libssl/openssl version») e descarrega o
# motor de migrações para o OpenSSL 1.1. Com o pacote, descarrega o do OpenSSL 3, que precisa da libssl.so.3 em
# tempo de execução: por isso a construção (onde o motor é descarregado) e as ferramentas (onde corre) partem
# ambas desta base. A aplicação não usa motores do Prisma (adaptador pg) e fica sem o pacote. Ensaiado a 24/11/2026.
FROM ${NODE_IMAGE} AS prisma-base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

# Dependências (inclui as de desenvolvimento, precisas para o build e para o Prisma CLI).
FROM prisma-base AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# Sem o postinstall (prisma generate): o gerador corre no build, com o código todo.
RUN npm ci --no-audit --no-fund --ignore-scripts

# Build. O cliente do Prisma é gerado em src/generated (postinstall), por isso volta a gerar-se com o código.
FROM deps AS build
# DSN do Sentry para o browser (público; o Next.js grava as variáveis NEXT_PUBLIC_ no código do browser).
# Vazio: o Sentry do browser fica desligado. Nenhum segredo entra por aqui.
ARG NEXT_PUBLIC_SENTRY_DSN=""
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}
# Versão (APP_VERSION do app.env): nome da release no Sentry, o mesmo que o servidor usa em tempo de execução.
ARG APP_VERSION=""
COPY . .
# O prisma.config.ts pede DATABASE_URL mesmo para gerar o cliente. Endereço fictício, só neste passo: o build
# não liga à base e o valor não fica na imagem final.
# Source maps no Sentry: o token chega como segredo de construção (BuildKit, `--mount=type=secret`), só existe
# durante este RUN e nunca fica numa camada. Com ele, o plugin do Sentry envia os mapas e apaga-os a seguir
# (next.config.ts); sem ele (ficheiro vazio ou ausente), não há mapas nem envio. No fim apaga-se qualquer mapa
# que tenha ficado em .next/static (servido ao público): o Sentry já os tem, e o browser nunca os deve ver.
RUN --mount=type=secret,id=sentry_auth_token,required=false \
    export DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" SENTRY_RELEASE="${APP_VERSION}" \
 && if [ -s /run/secrets/sentry_auth_token ]; then export SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token)"; fi \
 && npx prisma generate \
 && npm run build \
 && find .next/static -name '*.map' -print -delete

# Ferramentas: migrações e scripts de operação, com o node_modules completo. Corre só quando é chamado
# (perfil «tools» no compose), nunca fica a correr.
FROM prisma-base AS tools
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 NPM_CONFIG_UPDATE_NOTIFIER=false
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/prisma.config.ts ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src ./src
COPY deploy/production/tools-entrypoint.sh /usr/local/bin/tools-entrypoint
RUN chmod 755 /usr/local/bin/tools-entrypoint
USER node
ENTRYPOINT ["tools-entrypoint"]
CMD ["migrate"]

# Aplicação: só o que o `next build` copiou para .next/standalone, mais os ficheiros estáticos.
FROM ${NODE_IMAGE} AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 TZ=UTC
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
