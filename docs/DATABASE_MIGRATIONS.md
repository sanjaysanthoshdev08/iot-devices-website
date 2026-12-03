# Database migrations (Flyway)

Every change to the database structure is a **numbered SQL file**. Flyway runs the files it has not
run yet, in order, every time the backend starts, and remembers them in the `flyway_schema_history` table.
So a server update can never forget a database change, and nobody edits tables by hand.

Files live in `backend/src/main/resources/db/migration/`.

## How it works here

| Database | What happens at backend start |
|---|---|
| **New, empty** (new server) | Runs `V1__baseline_schema.sql` (the complete structure as of migration 015) and then every later file. |
| **Existing** (made before Flyway, such as your local database) | Flyway records it as "already at version 15" and runs only files `V16` and higher. Your data is untouched. |

## Adding a change (example)

1. Create `backend/src/main/resources/db/migration/V16__add_device_location.sql`:
   ```sql
   ALTER TABLE devices ADD COLUMN location varchar(150);
   ```
2. Start the backend. Flyway applies it once and records it.

Rules:
- The name is `V<next number>__short_words.sql` (two underscores). Numbers only go up.
- **Never edit a file that has been applied**, not even `V1`. Make a new file instead.
- If the change adds a field to a Java entity, add the SQL file in the same commit.
- Always take a backup first on a real server: `sh docker/backup.sh`.

## Settings (`application.properties`)

- `spring.flyway.baseline-version=15` and `baseline-on-migrate=true`: the rule for existing databases above.
- `FLYWAY_ENABLED=false` (environment variable) switches it off if ever needed.
- Automated tests switch Flyway off and build their own temporary database.

## The old numbered scripts

`backend/sql/001...015` are the history before Flyway and are already contained in `V1`. Docker still
runs `docker/apply-migrations.sh`, which skips everything that already exists, so it does no harm.
