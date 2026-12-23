# Recovering if the snapshots drift

1. Verify the TS schema still matches the migration chain, **on a scratch
   database only**: apply the chain to DB A, generate a baseline into a temp
   directory, apply that to DB B, then diff `information_schema.columns`,
   `pg_indexes`, `pg_constraint`, and `pg_extension` between them.
2. If they match, squash: delete every `.sql` file and every
   `meta/*_snapshot.json`, reset `meta/_journal.json` to an empty `entries`
   array, and run `db:generate --name=baseline` (writes `0000_baseline.sql`).
3. Confirm `db:generate` then prints _"No schema changes, nothing to migrate"_.
4. On every database that already ran the old chain, replace the old ledger rows:

   ```sql
   DELETE FROM drizzle.__drizzle_migrations;
   INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
   VALUES ('<sha256 of 0000_baseline.sql>', <0000's "when" from _journal.json>);
   ```

   The hash is a plain SHA-256 of the migration file's full contents; `created_at`
   is the `when` value from `meta/_journal.json`.

Never run `drizzle-kit push` against a real database, and never use
`generate --custom` to repair snapshots — it writes the _previous_ snapshot's
contents under a new id, freezing the drift permanently.
