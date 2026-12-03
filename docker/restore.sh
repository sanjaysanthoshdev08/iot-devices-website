#!/bin/sh
# Restores a backup made by docker/backup.sh. THIS REPLACES THE CURRENT DATABASE CONTENT.
# Usage:   sh docker/restore.sh backups/hykon_iot_20260101_020000.sql.gz
set -e
cd "$(dirname "$0")/.."
FILE="$1"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage: sh docker/restore.sh backups/<file>.sql.gz" >&2
  exit 1
fi
printf "This will REPLACE the current database with %s. Type YES to continue: " "$FILE"
read -r ANSWER
[ "$ANSWER" = "YES" ] || { echo "Cancelled."; exit 1; }
docker compose stop backend
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
gunzip -c "$FILE" | docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q'
docker compose start backend
echo "Restore finished."
