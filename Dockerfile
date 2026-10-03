# syntax=docker/dockerfile:1

# ---------- build ----------
FROM node:24-bookworm-slim AS build

WORKDIR /app

RUN corepack enable

# OpenSSL debe estar ANTES de `prisma generate`: sin él, Prisma detecta mal la versión de libssl
# y genera el Query Engine para debian-openssl-1.1.x, que luego no carga en un runtime con
# OpenSSL 3 ("Prisma Client could not locate the Query Engine").
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm prisma generate && pnpm build

# ---------- runtime ----------
FROM node:24-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production

# Prisma detecta que bookworm-slim no trae libssl y cae a un default (openssl-1.1.x) que puede no
# funcionar; el motor de consultas lo pide explícitamente.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# En runtime no se instala ningún package manager. El CMD anterior usaba `pnpm exec prisma
# migrate deploy`, y pnpm 12 en un node_modules copiado desde la etapa de build decide que el
# estado no coincide e intenta un `pnpm install` completo: el contenedor se pasaba la vida
# descargando dependencias, necesitaba red para arrancar y, con el usuario aqi, moría con EACCES
# sobre el store. Se invoca el CLI de Prisma directamente con node.

# El proceso antes corría como root (el usuario por defecto de la imagen node), así que un
# RCE en la API daba control de todo el contenedor. Se crea un usuario sin privilegios y se le
# da escritura únicamente en el directorio de actas, que es el único volumen que se monta.
RUN groupadd --system --gid 1001 aqi \
 && useradd --system --uid 1001 --gid aqi --no-create-home --shell /usr/sbin/nologin aqi \
 && mkdir -p /var/lib/aqi-assesflow/storage \
 && chown -R aqi:aqi /var/lib/aqi-assesflow/storage \
 && chmod 755 /var/lib/aqi-assesflow

COPY --from=build --chown=aqi:aqi /app/package.json ./package.json
COPY --from=build --chown=aqi:aqi /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=build --chown=aqi:aqi /app/node_modules ./node_modules
COPY --from=build --chown=aqi:aqi /app/dist ./dist
COPY --from=build --chown=aqi:aqi /app/prisma ./prisma

# Las migraciones se ejecutan con el schema engine de Prisma, que se baja aparte; el CMD ya
# invoca `pnpm exec prisma`, y ese binario vive en node_modules/.pnpm.
USER aqi

EXPOSE 3000

CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && exec node dist/src/main.js"]