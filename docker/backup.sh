#!/bin/sh
# Saves the whole database into backups/hykon_iot_<date-time>.sql.gz and keeps the newest 14 files.
# Run from the project folder on the server:   sh docker/backup.sh
# Schedule it every night (cron):   0 2 * * *  cd /opt/hykon && sh docker/backup.sh
set -e
cd "$(dirname "$0")/.."
mkdir -p backups
FILE="backups/hykon_iot_$(date +%Y%m%d_%H%M%S).sql.gz"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$FILE"
# an empty or tiny file means the dump failed
if [ "$(wc -c < "$FILE")" -lt 200 ]; then
  rm -f "$FILE"
  echo "Backup FAILED (empty dump). Is the database container running?" >&2
  exit 1
fi
echo "Backup saved: $FILE ($(wc -c < "$FILE") bytes)"
# keep only the newest 14 backups
ls -1t backups/hykon_iot_*.sql.gz | tail -n +15 | while read -r old; do rm -f "$old"; done
