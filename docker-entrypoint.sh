#!/bin/sh
set -eu

PRISMA="node /app/node_modules/prisma/build/index.js"

case "${1:-start}" in
  start)
    if [ "${MIGRAR_AL_ARRANCAR:-false}" = "true" ]; then
      $PRISMA migrate deploy
    fi
    exec node /app/dist/src/main.js
    ;;
  migrate)
    exec $PRISMA migrate deploy
    ;;
  status)
    exec $PRISMA migrate status
    ;;
  *)
    echo "Modo inválido: $1. Usa start, migrate o status." >&2
    exit 64
    ;;
esac
