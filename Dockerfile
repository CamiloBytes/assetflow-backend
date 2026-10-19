# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:24.22.0-bookworm-slim

# ---------- build ----------
FROM ${NODE_IMAGE} AS build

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
FROM ${NODE_IMAGE} AS runtime

WORKDIR /app
ENV NODE_ENV=production

# Prisma detecta que bookworm-slim no trae libssl y cae a un default (openssl-1.1.x) que puede no
# funcionar; el motor de consultas lo pide explícitamente.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# En runtime no se instala ningún package manager. El entrypoint invoca el CLI de Prisma
# directamente con node, evitando que pnpm intente modificar el store de dependencias.

# El proceso antes corría como root (el usuario por defecto de la imagen node), así que un
# RCE en la API daba control de todo el contenedor. Se crea un usuario sin privilegios y se le
# da escritura únicamente en el directorio de actas, que es el único volumen que se monta.
RUN groupadd --system --gid 1001 aqi \
 && useradd --system --uid 1001 --gid aqi --no-create-home --shell /usr/sbin/nologin aqi \
 && mkdir -p /var/lib/aqi-assesflow/storage \
 && chown -R aqi:aqi /var/lib/aqi-assesflow/storage \
 && chmod 755 /var/lib/aqi-assesflow

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh

USER aqi

EXPOSE 3000

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["start"]