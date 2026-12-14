# Offline handoff bundles and persistent storage

An offline bundle is an immutable snapshot of a current, reviewed publish package. It does not
publish content, authorize publication, or change platform job status. Previous exports remain
historical snapshots after edits; preparing a new current export requires the review gates again.

## Operator flow

From the work's manual handoff panel, choose **导出离线交接包 / Export offline handoff bundle**.
Saved snapshots remain visible after reload and service restart. Download a snapshot from the
history and preserve its manifest SHA-256 separately. Extract the `.tar` into an empty directory:

```bash
tar -xf maxsocial-EXPORT_ID.tar -C /absolute/empty-directory
node /absolute/empty-directory/verify.mjs /absolute/empty-directory TRUSTED_MANIFEST_SHA256
```

The verifier uses Node.js built-ins only; no MaxSocial server, database, Runtime, original project,
package installation or network access is required. Exit 0 means file inventory, byte sizes and
SHA-256 values match. Missing/extra files, symlinks, traversal names, duplicate checksum paths,
same-size corruption and a different trusted manifest digest fail with a nonzero exit code.
Checksums are corruption checks, not digital signatures. A separately trusted manifest checksum is
needed to detect replacement of both content and the checksum list.

## Contents

- `manifest.json`: schema `maxsocial.offline-handoff.v1`, work/package/current task IDs, exact copy
  versions, asset approvals, recipe versions, task attempts and review audit lineage, file inventory.
- `media/ASSET_ID/final.mp4`: current approved final only. Preview media is excluded.
- `platforms/PLATFORM/title.txt`, `body.txt`, `handoff.json`: exact package copy, checklist and
  independent job state at export time, including waiting/failure/cancellation and existing evidence.
- `evidence/ASSET_ID/`: current production's script, source episode manifest and QA report. These
  supporting documents retain their own roles; they are not mislabelled as approved publish media.
- `README.txt`, `verify.mjs`, `SHA256SUMS`.

Snapshots contain explicit metadata fields, not Runtime tokens, channel settings/credentials, full
provider responses or local execution configuration. Editorial content and operator notes remain
operator-owned content. An export is not a full database backup and is not an import route for
manufacturing approvals or successful release receipts.

## API and gates

`POST /workspaces/:workspaceId/publish-packages/:packageId/offline-exports` with `{requestKey}`
requires owner/admin/editor/operator. The package must be ready and match current review versions,
current approved final, required platforms and content validation. All supporting managed evidence
must exist and match its production checksum. Export requests serialize within the workspace;
replaying the same key returns the original immutable snapshot, while reuse for another package
returns 409. A deliberate fresh snapshot uses a new key.

`GET /workspaces/:workspaceId/offline-exports/:exportId/content` requires workspace membership.
The saved archive is verified against persisted audit metadata before streaming; unavailable or
corrupt bytes return 409. Responses are private/no-store and include `X-Content-SHA256` and
`X-Manifest-SHA256`. The handoff read API exposes the latest 20 saved snapshots for that package.
Historical downloads remain available; they do not imply that their versions are still current.

## Persistence and recovery boundary

Managed production bytes and exports use `MAXSOCIAL_SERVER_ARTIFACT_DIR`, defaulting to
`~/.maxsocial/server-artifacts`. Export directories are
`WORKSPACE_ID/offline-exports/EXPORT_ID/handoff.tar`. Paths are derived from validated database IDs,
not request-supplied paths. Builds use private staging directories, copy and verify source bytes,
then atomically rename the complete export; only successful exports receive an audit record.
Failures clean staging/final output created by the failed transaction.

Persist PostgreSQL **and** this server storage root together across deployment/restart. Mount a
durable volume when deploying containers; a Runtime journal, application checkout or `/tmp` is not
a replacement. Export records use existing audit storage, so this slice adds no database migration.
Downloads and fresh exports depend on managed server bytes, not the original Runtime directory.

The acceptance checks API/Web process restart and a new Runtime process with the original Runtime
engineering/journal directories hidden. It does not claim database disaster recovery, machine power
loss/fsync guarantees, or replacement of a deployment backup/restore procedure.
