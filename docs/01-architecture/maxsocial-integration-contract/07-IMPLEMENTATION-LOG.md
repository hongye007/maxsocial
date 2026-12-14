# P0 Implementation Log

Implementation branch: `codex/p0-business-integration`

Baseline: `main@3177c058`

Concentrated acceptance branch: `codex/p0-acceptance-fixes`

Concentrated acceptance baseline: `main@6f445b0d`

No production migration, deployment, paid model invocation or real publishing is permitted in this implementation series.

## Status

| Stage | Status | Scope | Verification |
| --- | --- | --- | --- |
| P0-01 | Implemented | Shared `ProjectWorkspaceV1`, API/Web shared vocabulary and Web decoder | shared/API/Web typecheck, lint and contract tests |
| P0-02 | Implemented | Deterministic compatibility projector with explicit grouping and quarantine modes | API typecheck, lint and projector tests |
| P0-03 | Implemented | Pure ReleaseSnapshot / PublishAttempt / Publication / ChannelPost semantic projector | API/shared tests, typecheck and lint |
| P0-04 | Implemented | Workspace aggregate GET with authorization, consistent read, bounded collections and ETag | API/shared/Web tests, typecheck and lint |
| P0-05 | Implemented | Shared cross-layer fixture corpus and schema/API/Web contract gates | shared/API/Web test suites, typecheck and lint |
| P0-06 | Implemented | Read-only bounded migration inventory with JSON/Markdown reports | deterministic fixture tests, DB-operation source gate and local read-only smoke |

## P0-01 Notes

- Added strict Zod schemas for Project, Content, ContentRevision, exact file references, execution lineage, approvals, ChannelPost, PublishAttempt and Publication.
- Public IDs remain opaque strings; no consumer may derive entity meaning from an ID format.
- The Web client imports the shared response type and validates unknown HTTP data before use.
- Existing Creator Context and Prisma models are unchanged. The aggregate endpoint is introduced in P0-04.
- Web Turbopack resolves the built shared ESM entry so NodeNext `.js` specifiers remain valid in both API runtime and production Web builds.

## P0-02 Notes

- A single legacy `ContentProject` maps to one logical Project and Content with `legacy_1to1` provenance.
- Multiple Contents require an explicit stable grouping. Same titles never create a relationship.
- Duplicate IDs, cross-workspace input and missing head revisions are quarantined as `orphaned`; unresolved multi-record inputs are `ambiguous`.
- Projection output is ordered by stable IDs so view digests and contract snapshots remain deterministic.

## P0-03 Notes

- `PublishPackage` is projected only as an internal ReleaseSnapshot and never used as Content identity.
- `PublishJob` history remains append-only as PublishAttempts with root/retry lineage preserved.
- Publication requires a successful attempt, exact ContentRevision/ContentVersion pins, a valid HTTPS URL or external ID, a published timestamp and verified `operator_reported` or live adapter audit evidence.
- Controlled Mock, dry-run, mock-run and safe-skip audit outcomes never create Publication facts.
- ChannelPost state is derived independently for each stable variant/channel identity; republishing retains old Publication receipts and metrics bound to their source attempts.

## P0-04 Notes

- Added `GET /workspaces/:workspaceId/projects/:projectId/workspace` and kept legacy `ContentProject.id` as the compatibility-period Project/Content identity.
- Workspace membership is checked before the aggregate query; the primary read executes in one Prisma transaction and scopes every relation by workspace/project IDs.
- Sources, files, tasks, per-task events/artifacts, approvals, packages, jobs, audit evidence, metrics and validations all have explicit query/DTO limits.
- Exact FileVersion references and task/run/artifact lineage are resolved server-side. Publish package pins use stable production task and artifact relationships when available; unresolved legacy pins remain warnings and never become Publication facts.
- `viewDigest` excludes `generatedAt` and temporary delivery details, drives a quoted `ETag`, and supports conditional `304` responses.

## P0-05 Notes

- Added a fixed two-Content/two-Channel fixture corpus consumed unchanged by the shared Zod schema, API parser and Web decoder.
- The corpus proves independent channel progress: one platform has a receipt-backed Publication and bound Metrics while another remains publishing; a second Content remains in Brief.
- API and Web reject unknown schema versions; strict schema parsing rejects client-side business joins or unversioned extra fields.
- Projector suites cover same-title isolation, Mock/dry-run receipt rejection, manual/live receipts, retry lineage, republish history and unresolved version pins.
- Aggregate tests cover permission-before-query, fixed collection limits, stable business ETags, `304` behavior and a first-view response-size budget.

## P0-06 Notes

- Added `pnpm inventory:project-workspace -- --workspace-id <id> --output-dir <directory>`; the command only exposes bounded Prisma `findMany` operations and never executes raw SQL or mutations.
- The inventory emits versioned JSON plus Markdown, classifies every Package and Job as `mapped / ambiguous / orphaned`, preserves stable IDs and retry lineage, and reports reason codes instead of inferring relationships from titles.
- Output files use exclusive creation and never overwrite an existing report. Record and per-job metric limits fail loudly instead of silently truncating inventory.
- Determinism tests prove input ordering/report timestamps do not change the digest, and package/job classification counts are conservative.
- A local development database read-only smoke (9 packages, 21 jobs) completed without writes. All 9 packages were correctly quarantined because exact revision pins and/or legacy package item schemas were unavailable; all 21 jobs remained ambiguous rather than being promoted to Publication facts.

## Concentrated P0 Acceptance - 2026-11-08

### GitHub Actions Static gate

- Failed run: `42414334947`, job `128529044134`, commit `6f445b0d9babacda6c034ac80e77f0080a800b7d`.
- Full failed log and check-run annotations identify the first failure as `packages/db/src/index.ts(1,37): error TS2305: Module '"@prisma/client"' has no exported member 'AgentTaskStatus'.` The remaining Lint, Test and Build steps were skipped after Typecheck exited with code 2.
- Root cause: a clean GitHub runner installed dependencies but did not run `prisma generate`; the local generated client concealed this missing CI prerequisite.
- The workflow now runs `pnpm db:generate` immediately after the frozen install. Checkout, pnpm setup and Node setup actions were advanced to their current major versions to remove the reported Node 20 action-runtime warning.
- Local clean-prerequisite reproduction passed: `pnpm db:generate`, followed by the complete workspace typecheck, lint, test and build gates.

### Multi-Content compatibility and identity

- `ContentSeries.id` is the only existing explicit stable grouping during the no-migration compatibility period. It is projected as the canonical Project ID with `derived` provenance; each member `ContentProject.id` remains the stable Content ID and can resolve as an alias to the same canonical Project.
- A standalone `ContentProject` remains `legacy_1to1`. Titles, timestamps and semantic similarity never create or merge a relationship.
- The aggregate now reads all members of an explicit series in stable ID order, with a hard limit of 100 Contents. A 101st result fails with `PROJECT_WORKSPACE_QUERY_LIMIT_EXCEEDED` instead of being silently truncated.
- Tests use two Contents with the same title and prove stable canonical grouping, alias resolution, deterministic ordering and per-Content isolation for files, Task/Run/Artifact lineage, approvals, ChannelPosts, Publications and Metrics.
- Cross-Content FileVersion and PublishPackage variant pins are rejected by negative tests with `PROJECT_WORKSPACE_BINDING_INVALID`.

### Publishing, history and metrics

- Existing projector tests pass for two independent channels on one Content, receipt-backed manual and live-adapter Publications, Mock/dry-run/safe-skip rejection, retry lineage and republish history.
- Republish tests retain both old and new Publications; metrics remain bound to the source PublishAttempt and old version pins are not overwritten.
- The multi-Content aggregate test additionally proves that a Publication, release version and metric snapshot for one Content cannot appear under the other Content.
- Package task, asset, ContentRevision, ContentVersion, FileVersion and variant relationships are checked by stable IDs and workspace ownership. A `published` status without exact pins plus valid operator/live-adapter receipt evidence still cannot create a Publication.

### Permissions, bounds and ETag

- Workspace membership remains the first operation; a denied membership test proves no aggregate transaction is opened.
- Viewer output remains read-only. Every aggregate and per-Content collection has an explicit bound; sources, task events/artifacts and per-job metrics query one extra row and fail closed on overflow.
- File references now verify that the pinned FileVersion belongs to the referenced File, workspace and Content revision. Task artifacts, approval subjects and release items receive equivalent ownership checks.
- `viewDigest` remains stable when only `generatedAt` changes. Controller tests pass quoted ETag emission and conditional `304` behavior.

### Isolated read-only inventory

- A new isolated PostgreSQL database was restored from a local MaxSocial development snapshot. No production database was connected, migrated or modified.
- Inventory ran through a dedicated login with only schema usage/SELECT grants and `default_transaction_read_only=on`.
- Before and after counts were identical: PublishPackage 9, PublishJob 21, AgentTask 0, Asset 0, AuditEvent 136 and PublishMetricSnapshot 1.
- Result: packages `mapped=0 / ambiguous=0 / orphaned=9`; jobs `mapped=0 / ambiguous=21 / orphaned=0`; input digest `a1b5eb0c4af377bbee3f5b1421ec38ba82167548159a89c90f500c6397e64301`.
- Package reason counts: `CONTENT_REVISION_PIN_MISSING=9`, `PACKAGE_ITEMS_INVALID=9`, `RELEASE_ITEM_UNRESOLVED=8`, `RELEASE_SNAPSHOT_INVALID=8`. Job reason counts: `RELEASE_ITEM_UNRESOLVED=21`, `RELEASE_SNAPSHOT_INVALID=11`.
- The isolated database and read-only role were removed after verification. Raw reports remained temporary and were not committed because they contain legacy stable IDs.

### Verification results

| Command | Actual result |
| --- | --- |
| `pnpm db:generate` | Passed; Prisma Client 6.19.3 generated from the repository schema |
| shared typecheck / lint / test | Passed; 7 tests, 0 failures |
| API typecheck / lint / test / build | Passed; all 18 scripted suites/contract checks and TypeScript build completed |
| Web typecheck / lint / test / build | Passed; all 8 scripted tests and Next.js production build completed; 32 routes generated |
| `pnpm typecheck` | Passed across 8 workspace projects |
| `pnpm lint` | Passed across 8 workspace projects with zero warnings |
| `pnpm test` | Passed across local port guards, shared, API, Web, Runtime and desktop suites |
| `pnpm build` | Passed across shared/config/db/API/worker/Web/desktop; desktop Runtime bundle and Web production build completed |

No database migration, production-data write, deployment, paid model invocation or real publishing occurred during this acceptance pass.
