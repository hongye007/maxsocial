# Database and managed artifact backup / restore

`pnpm backup:store` creates a consistent logical PostgreSQL backup and copies every database-referenced
managed production artifact and saved offline handoff archive. Restore is to a **new empty database**
and a **new artifact directory**, never in place. The tool does not start API, Runtime, workers,
schedulers, or external delivery.

## Create and verify

Use the application checkout whose Prisma schema matches the database. `DATABASE_URL` and optional
`MAXSOCIAL_SERVER_ARTIFACT_DIR` follow the existing server configuration. PostgreSQL client tools must
be available. For the local Compose database, use its container's PostgreSQL tools instead:

```bash
MAXSOCIAL_PG_CONTAINER=maxsocial-postgres \
  pnpm backup:store create /absolute/private/new-backup-directory
pnpm backup:store verify /absolute/private/new-backup-directory TRUSTED_MANIFEST_SHA256
```

Creation prints a manifest SHA-256. Save it separately from the backup directory. Verification checks
that trusted value, database dump/archive checksums, exact tar entries, every managed file's size and
SHA-256, and rejects links, duplicate entries and unsafe paths. Checksums are not digital signatures.

The bundle contains `database.dump` (custom format, public schema, no original owners/ACL),
`artifacts.tar`, and `manifest.json` (schema `maxsocial.backup.v1`). The manifest includes application
schema hash, PostgreSQL version, row counts for all public tables, applied migration names/checksums,
and the exact managed-file inventory. Auth, membership, review, jobs, lineage, audit and saved export
metadata are in the database dump. Database-referenced historical artifacts/exports are retained;
unreferenced files and temporary partial writes are excluded.

Backups contain sensitive application records. The tool creates private 0700 staging/final directories
and a 0600 database dump/manifest. Keep the whole directory private. Database passwords are passed to
native tools through the child environment, or to Docker through a temporary 0600 env-file that is
removed afterward; they are not placed in argv, backup manifests, or normal output. `.env`, provider
secrets, Runtime tokens/config files, Redis contents and local Runtime project/journal directories are
not part of this server backup. Provision required deployment configuration separately.

## Consistency boundary

A repeatable-read transaction acquires SHARE locks on all public tables and exports a PostgreSQL
snapshot. These locks permit reads but temporarily block table writes. While held, the tool copies
and hashes all committed managed artifact and offline-export references, runs `pg_dump --snapshot`,
and seals the managed archive. Original production hashes/export hashes must match. The final backup
directory appears by atomic rename only after success; errors remove staging data and release locks.

Use an operator maintenance window: API writes may wait while backup runs. Do not run migrations or
manually mutate managed files during backup. Lock acquisition times out after 10 seconds; the overall
transaction is bounded to 20 minutes. This is a local logical backup, not continuous WAL/PITR or a
zero-downtime storage snapshot system.

## Restore into isolation

Provision a fresh PostgreSQL instance/database and an unused artifact directory. Do not run the
application or any writer against the restore target during restoration. Set connection credentials
through the operator's private environment, not command text:

```bash
# MAXSOCIAL_RESTORE_DATABASE_URL: independent target connection
# MAXSOCIAL_RESTORE_ARTIFACT_DIR: absolute unused managed-file directory
# MAXSOCIAL_RESTORE_PG_CONTAINER: optional target container for pg_restore
pnpm backup:store restore /absolute/private/backup-directory TRUSTED_MANIFEST_SHA256
```

Restore requires the trusted manifest hash and matching local Prisma schema hash. It refuses the
source database identity, any existing artifact directory, and databases containing application
objects/custom schemas. It validates the entire backup before importing. A fresh PostgreSQL database
already has an empty `public`; after proving the target is empty, restore removes that empty schema
without CASCADE so the dump can recreate it under strict `pg_restore --exit-on-error` semantics.

Managed files are extracted to a new private staging directory and checked individually. The database
is restored with no original ownership/ACL. Every public table row count and applied migration
checksum must match before publishing the restored artifact directory by rename. A failed import
never reports success: keep that target quarantined and retry with a new empty target. The tool does
not drop a partial database or overwrite existing data to conceal an error.

## Start and accept the recovered application

Set **both** `DATABASE_URL` and `MAXSOCIAL_SERVER_ARTIFACT_DIR` to the recovered targets. Check port
availability and bind an independent API port. Keep Telegram/Slack/Discord/SMTP real-send gates false;
do not start publishing/notification workers or enable platform calls for this drill. Redis is not
restored as authoritative business state. Start Runtime only in a controlled no-execution check when
verifying a completed-work backup.

Verify queue states, current review versions, task/root/retry/artifact lineage, package snapshots,
platform task states, saved export downloads and final media checksums. Download an offline package
and run its verifier in an independent directory. A restored waiting/failed platform job remains
waiting/failed; restoration is not publication evidence. Runtime-local unfinished computation needs
its original journal/inputs or an explicit operator recovery decision; server restoration must not
silently re-run it.

The real two-work drill and its isolation/negative checks are recorded in
[Backup Restore Acceptance](../04-quality/backup-restore-acceptance.md).
