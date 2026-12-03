# Backup and restore (server with Docker)

Customers' data lives in one PostgreSQL database. Back it up every night and test a restore once.

## Backup

```
sh docker/backup.sh
```

Creates `backups/hykon_iot_<date>_<time>.sql.gz` and keeps the newest 14. The `backups/` folder is
never committed to Git.

Every night at 2 AM (server cron, `crontab -e`):

```
0 2 * * *  cd /opt/hykon && sh docker/backup.sh >> backups/backup.log 2>&1
```

**Also copy the files off the server** (another machine or cloud storage), otherwise a lost server
loses the backups too.

## Restore

```
sh docker/restore.sh backups/hykon_iot_20260101_020000.sql.gz
```

It asks you to type `YES`, because it replaces the current data. It stops the backend, rebuilds the
database from the file, and starts the backend again.

## Test it once (important)

A backup you never restored is not a backup. On a spare copy of the project, make a backup, change
or delete something, restore, and check the data is back.
