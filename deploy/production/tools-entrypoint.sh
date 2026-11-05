#!/bin/sh
# Ferramentas de operação (imagem «tools»). A ligação à base vem do Docker secret, nunca do ambiente nem da
# imagem; o Prisma CLI e os scripts lêem-na de DATABASE_URL só dentro deste processo.
#   migrate                      → prisma migrate deploy (só migrações já revistas; nunca migrate dev)
#   status                       → prisma migrate status
#   bootstrap --email E --name N → primeiro PLATFORM_ADMIN do backoffice (scripts/platform-bootstrap.ts)
set -eu

if [ -n "${DATABASE_URL_FILE:-}" ]; then
  DATABASE_URL="$(cat "$DATABASE_URL_FILE")"
  export DATABASE_URL
fi
[ -n "${DATABASE_URL:-}" ] || { echo "Falta DATABASE_URL_FILE." >&2; exit 2; }

command="${1:-migrate}"
[ "$#" -gt 0 ] && shift
case "$command" in
  migrate) exec npx prisma migrate deploy ;;
  status) exec npx prisma migrate status ;;
  bootstrap) exec node scripts/platform-bootstrap.ts "$@" ;;
  *) echo "Comando desconhecido: $command (migrate, status, bootstrap)" >&2; exit 2 ;;
esac
