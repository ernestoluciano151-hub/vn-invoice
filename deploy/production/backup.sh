#!/usr/bin/env bash
# Cópia de segurança diária da base de produção, cifrada e enviada para fora do servidor (Fase 8).
# Procedimento e restauro: docs/infra/deploy-producao.md §6.
#
#   1. pg_dump (formato próprio) dentro do contentor «db», sem passar por disco sem cifra;
#   2. cifra com age para a chave PÚBLICA em /srv/vn-invoice/secrets/backup_recipient.txt (a privada fica
#      só fora do servidor, com o responsável: quem entrar no servidor não lê as cópias);
#   3. SHA-256 do ficheiro cifrado ao lado;
#   4. rclone envia os dois para o destino «offsite:» (configuração em /srv/vn-invoice/secrets/rclone.conf);
#   5. guarda as últimas 7 no servidor.
#
# Cron do utilizador deploy (03:15 UTC = 04:15 em Luanda):
#   15 3 * * * /srv/vn-invoice/code/deploy/production/backup.sh >> /srv/vn-invoice/backups/backup.log 2>&1
set -euo pipefail
umask 077

APP_DIR=/srv/vn-invoice/code/deploy/production
BACKUP_DIR=/srv/vn-invoice/backups
SECRETS=/srv/vn-invoice/secrets
RECIPIENT="$SECRETS/backup_recipient.txt"
RCLONE_CONFIG="$SECRETS/rclone.conf"
REMOTE="${BACKUP_REMOTE:-offsite:vn-invoice-backups}"
KEEP=7

[ -s "$RECIPIENT" ] || { echo "$(date -u +%FT%TZ) falta a chave pública em $RECIPIENT" >&2; exit 2; }
command -v age >/dev/null || { echo "$(date -u +%FT%TZ) falta o age (apt install age)" >&2; exit 2; }

stamp="$(date -u +%Y%m%d-%H%M%S)"
file="$BACKUP_DIR/vn-invoice-$stamp.dump.age"

docker compose -f "$APP_DIR/compose.yaml" --env-file "$APP_DIR/app.env" exec -T db \
  pg_dump -U vninvoice -d vninvoice --format=custom --no-owner \
  | age -R "$RECIPIENT" -o "$file"

( cd "$BACKUP_DIR" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256" )
size="$(stat -c %s "$file")"
[ "$size" -gt 1024 ] || { echo "$(date -u +%FT%TZ) cópia suspeita ($size bytes)" >&2; exit 1; }

if [ -s "$RCLONE_CONFIG" ]; then
  rclone --config "$RCLONE_CONFIG" copy "$file" "$REMOTE/"
  rclone --config "$RCLONE_CONFIG" copy "$file.sha256" "$REMOTE/"
  echo "$(date -u +%FT%TZ) cópia $stamp ($size bytes) enviada para $REMOTE"
else
  echo "$(date -u +%FT%TZ) cópia $stamp ($size bytes) só no servidor: falta $RCLONE_CONFIG (destino fora do servidor por decidir)" >&2
fi

# Só as últimas $KEEP no servidor (o destino externo tem a sua própria retenção).
ls -1t "$BACKUP_DIR"/vn-invoice-*.dump.age 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  rm -f -- "$old" "$old.sha256"
done
