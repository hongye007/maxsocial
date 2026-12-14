# Versioned Production Recipes And Artifact Review

Status: first real GitHub Trending V2 integration, 2026-11-04.

## Remotion project video

`remotion-project-video@1.0.0` starts from a confirmed project draft and a registered template.
Approval pins the draft revision, template archive checksum, and current official sources.
A template change from the current completed production can reuse the archived narration and character timestamps
after validating their hashes and matching the approved script. This upgrade has no paid voice grant.
A connected Runtime unpacks the trusted template, collects official images, calls the workspace's configured ElevenLabs voice,
and binds captions and shot boundaries to the returned character timestamps. It stages a template episode, renders it in Remotion,
and validates both video files before upload.

The project conversation records approval, preparation, capture, synthesis, timeline, render and QA. Successful output includes
the script, source checksums, audio, SRT, character timing, timeline and QA alongside the final video and preview. The result enters
review only when the approved project revision and conversation still match. Earlier assets remain available under Project files.

New Remotion runs add an editorial check after media validation. The visual reviewer compares the rendered frames, SRT,
material bindings and motion cues. A main-picture hold of four seconds is a hint for inspection. Readable static diagrams
and intentional holds can pass. The review report includes time ranges, overlapping subtitles, observations and suggested fixes.
The API requires a pass bound to the candidate video checksum before attaching a new video to human review. For revision or an
unavailable visual reviewer, the Runtime retains the candidate locally and uploads only the supporting files and review report.
On a revision verdict, the Agent receives the actual findings, locked narration, subtitle anchors and verified image assets.
For the engineering template it can replace affected scene ranges with guided official screenshots or source-attributed,
animated explanatory steps. The Runtime validates references, cue phrases, time order and non-overlap, renders again and
reviews the new candidate. Up to three automatic revision rounds are recorded with their edit decisions and review results.
Resuming a rejected candidate on the original Runtime verifies its video checksum and reuses the archived audio and sources.
Only a passing final review can attach a newly rendered video to human review.
Visual-only feedback in the project conversation can request a real revision of the current production. The assistant chooses
the visual-revision action, and the API validates the source task, conversation, editor and current confirmed revision before
queuing a render with the original voice. The Runtime rechecks official linked documentation for demonstrations, stages the
verified candidate footage and lets the Agent choose the affected scenes and source intervals. The final visual review receives
the user's exact request, so a request for real operation and result footage cannot pass on static controls or a diagram alone.

Executable video templates: 截图动效 (`product-capture-promo`, packed from `templates/remotion/product-capture-promo/` with
`node scripts/pack-product-capture-template.mjs`), 浅蓝工程榜单 · Remotion and 漫画式. The comic and blue engineering grid templates are
imported from tagged source in `maxsocial-video-templates` with
`node scripts/import-remotion-templates.mjs ../maxsocial-video-templates`. The importer verifies the release commits and records the archive hashes.
The episode carries template-specific layouts while preserving the approved narration and caption intervals.

## Conversation narration review — 2026-11-13

Generated narration and audition cards expose an explicit approval action bound to the exact
audio FileVersion in the current conversation branch and sample video. Approval persists on the
assistant message and writes an audit event through the existing workspace command/idempotency
boundary. It does not approve the final video or publish any content.

Only explicit modification feedback targeting that audio version, replacement narration or a
changed sample closes approval of the older card. Ordinary questions and “continue” preserve it.
This also applies to targeted feedback accepted while synthesis is running, so a late response cannot become a
fresh approval candidate. Refreshing the conversation derives the same state on the server;
the approval endpoint rejects stale versions. Project locking serializes approval, messages and
narration reservation/completion. Archived projects, viewers and other workspaces cannot approve.

Confirmed narration plans expose **Run now** in both the conversation and plan drawer. This starts
the existing full-narration command with the current default voice settings. Failed plan confirmation
stops execution. The resulting audio remains subject to review; the button does not claim to have
completed video alignment or final publishing.

### Approved narration → aligned review video

Full narration exposes **Approve and generate revised video**. After persisting the exact audio
approval, it queues `conversation_alignment_v1` through the existing Runtime task/grant boundary.
“Continue” on a confirmed plan advances to alignment, and after completion focuses the revised video.
Repeated starts reuse the active/completed task for that narration and project revision.

The Mac Runtime needs FFmpeg/FFprobe, Python with Whisper, and a cached `~/.cache/whisper/base.pt`.
It performs local word timestamp recognition against the approved audio, matches the original SRT
text without rewriting it, and rejects insufficient matches. It retimes each original subtitle's
video interval to the corresponding narration interval, preserving the existing visuals and burned
captions. It reuses the approved audio; no TTS, paid request, model download or publishing occurs.

Each task downloads three task-pinned, workspace-scoped inputs with byte-count/SHA-256 validation.
Outputs are immutable final video, preview, aligned SRT, original script, sources and QA report.
The final MP4 also carries a nondefault subtitle track. Completion replaces the conversation sample
only while the branch, revision, sample and voice approval remain current; otherwise results remain
historical. The new video always awaits its own review. Original video/audio versions are retained.

`scripts/smoke-conversation-alignment.mts` exercises isolated real local speech and FFmpeg rendering,
approval/permission gates, concurrent start deduplication, pinned input access, six imported artifacts,
exact voice provenance and the pending review state. Fixture records remain for inspection.

`pnpm smoke:conversation-voice-review` uses `API_URL` and `DATABASE_URL` for a local test deployment.
It creates isolated fixture accounts/workspaces and synthetic audio/video, validates approval,
feedback invalidation, permissions and idempotency, then exercises external MP4 import, draft
restoration and atomic package/job creation. It performs no paid model calls or external publishing.
Fixture records remain in their isolated workspaces for inspection. Run this only against a test
deployment. `MAXSOCIAL_SMOKE_SESSION_FILE`, when supplied, writes the fixture login/session with
mode 0600 for follow-up inspection; keep that file outside source control.

## Contract

`ContentProject` remains the production spine. The typed registry in `packages/shared/src/index.ts`
is the first versioned recipe registry; there is no separate project or autonomous workflow engine.

`github-trending-video@1.0.0` wraps the installed `github-trending-video/video` V2 validator and
builder. It snapshots recipe identity/version, Skill reference, script checksums, provider, dimensions,
required artifact roles, timeout and retry policy into the project-bound task input. Installed script
fingerprints must match; upgrading a Skill implementation requires a new recipe version. Every run
creates new task/artifact/asset identities and retains earlier outputs and approvals.

### Input boundary

This version consumes an **already prepared, trusted V2 episode project**: locked facts, official
media, narration/SRT, timeline, motion plan, template, script and provenance. It is a render-and-review
recipe, not automatic trend research, script authoring or paid TTS. The project must pass the existing
Skill validator. The existing five-to-seven-project episode requirement is preserved.

Configure the local Runtime before dispatch:

```bash
export MAXSOCIAL_RECIPE_PROJECT_ROOT=/absolute/path/to/trusted/episodes
# Optional when the installed Skill is outside the standard location:
export MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR=/absolute/path/to/github-trending-video
pnpm runtime:cli -- --help
```

Use the repository's actual Runtime startup mode/configuration as appropriate (`runtime --help`).
The standard Skill location is `~/.codex/skills/github-trending-video`. The Runtime advertises
`recipe_github_trending_v1` only when the trusted-project root is configured. API preflight requires
this marker and a fresh online HyperFrames-capable Runtime. It cannot verify filesystem contents
remotely; the executor checks real paths and rejects outside-root inputs and symbolic links.
The authorized root is for trusted prepared projects, not arbitrary uploaded HTML/JavaScript.

Local dependencies: Python 3, Node/npx, pinned `hyperframes@0.8.46`, FFmpeg and FFprobe. The API also
needs FFprobe to validate uploaded video bytes. No cloud renderer or paid generation is invoked.
Usage quota is unknown for this pinned CLI (its `usage` command is unavailable).

## Runtime outputs

The executor copies the prepared project into an isolated task workspace, invokes the pinned Skill
validator/builder, checks the composition, renders real delivery-quality video, and derives a
full-length 480×640 preview. There is no dry-run fallback for this recipe.

Required roles: `preview`, `final_video`. Additional artifacts: locked `script`, `sources`, `qa_report`.
Each artifact carries recipe ID/version, role, SHA-256 and `dryRun=false`; video entries require
width, height and duration. QA checks native 1440×1920 final size, duration against the locked
composition, audio/video tracks, HyperFrames checks and sustained black frames. Long silences are
recorded for human review. The original source engineering assets remain in the Runtime task copy.

The Runtime uploads each binary through an authenticated task-owned endpoint. The API checks byte
count, SHA-256 and video dimensions/duration with FFprobe. Files go to API-managed storage beneath
`MAXSOCIAL_SERVER_ARTIFACT_DIR` (default `~/.maxsocial/server-artifacts`). The API never serves an
arbitrary Runtime `file://` path. Task completion requires uploaded real preview and final artifacts,
matching recipe identity, final dimensions and durations; dry-run or incomplete completion is rejected.
The API persists the canonical manifest from actual artifact records, rather than trusting a caller's
result summary.

## Review and packaging

Completion imports assets with explicit role, recipe identity/version, task/artifact lineage and
`reviewStatus=pending`. The Runtime cannot approve its own output.

Workspace members may fetch media; only owner/admin/editor/operator can approve/reject a final
video, with a required review note. Every decision records actor, time, previous status and audit
metadata. Previews/reports cannot be approved for publishing. Approved asset versions are immutable;
replacements require a new production run. Rejected versions can be explicitly reconsidered.

Work detail loads authenticated media as browser Blob URLs, supports playback/download and revokes
URLs when unmounted. It shows preview and final separately and refreshes review state without
clearing the reviewer note or production inputs.

New publish packages select only approved final video assets. For video destinations the latest
approved final is selected; previews, reports, pending/rejected and unclassified legacy outputs are
excluded. Managed files use manual-upload delivery; no private media becomes a public URL. Existing
package snapshots are not rewritten by this additive migration; regenerate older packages before
using the new media-review chain. Historical assets default to pending/unclassified and are not
automatically trusted. Non-video final roles/classification remain a subsequent extension.

## Acceptance

```bash
MAXSOCIAL_RECIPE_TEST_PROJECT=/absolute/path/to/prepared/v2/project pnpm smoke:production-recipe
```

Requires local API/Web and Chromium. Creates a dedicated historical acceptance workspace, starts the
recipe from the browser and runs the production `runRuntimeTick` implementation against the real API.
It renders the full video, uploads all artifacts, checks preview playback and final dimensions, tests
pending/rejected exclusion and browser approval, then verifies a ready package contains the final
asset ID and never the preview. It tests workspace/role boundaries, invalid version, incomplete or
dry-run completion and a fake MP4 upload. No platform publishing or paid TTS occurs.

The acceptance leaves the work, package, audit and generated media for inspection. The later negative
case deliberately leaves a failed task alongside the successful run. A locally rendered historical
fixture proves the integration, not the freshness or publication rights of a new episode. A new
public episode still needs its own current facts, content review and explicit publishing instruction.

The work list refreshes when detail artifacts/review/packages change. A draft package exposes the
prepare action again so an operator can rebuild it after approval; older drafts remain as snapshots.

## Work preparation preflight — 2026-11-04

The work production panel now exposes **工程准备清单**. Enter the Runtime-local V2 directory and
request inspection before starting. API requests do not read local files on the API host and do not
execute uploaded/project-authored JavaScript. `POST .../content-projects/:id/preparation-checks`
creates an idempotent `prepared_project_check` task. The trusted Runtime advertises this capability
with the recipe marker; it uses the existing task lease, run fencing, cancellation and result/audit
transport. Inspection creates no content assets and does not advance the production stage.

A version-1 structured report groups all detected problems into:

- Documents: episode/motion/timeline/audio metadata, native canvas metadata, locked script, facts
  and sources; placeholders are not current narration.
- Resources: declared official media/logo files, local paths, fonts, GSAP, recipe SFX, narration and
  provider timestamp sidecar. Missing/empty/unreadable files are collected; symlinks and outside-root
  directories are rejected. Narration is probed with FFprobe against the locked audio duration.
- Subtitles: parseable ordered SRT, complete ordered scenes, composition/audio bounds, media and
  highlight anchors in a single cue and the correct scene, duplicate/ambiguous anchors, outro anchors.
- Recipe: V2 template/canvas invariants and installed pinned Skill fingerprints.

The inspection reads local trusted inputs, not remote content. It does not perform new research,
paid narration or rendering. A successful check is a technical preparation result, not creative or
publication approval. The existing pinned Skill validator and composition/media QA still run during
production; preflight does not replace final visual/audio review.

Only the latest successful completed check for the **same workspace, work, exact directory and
Runtime** may authorize single-work creation, batch enrollment or restart. Entry checks expire after
15 minutes. An explicit superseded check ID, wrong-work ID, incomplete/failed/pending check or absent
check receives `409 PREPARATION_REQUIRED`. The generic task endpoint cannot create recipe requests
that bypass this gate. Batch validation stays atomic: one unchecked item rolls back the whole batch.
Operators inspect each work first, then supply those same directories to the batch view.

Production snapshots the check task ID, Runtime ID, timestamp and SHA-256 input-tree fingerprint.
Claims are restricted to that inspected Runtime. An offline machine can resume with the same Runtime
identity; a replacement Runtime must inspect its own local copy. At execution the Runtime reads the
inputs again and compares their fingerprint, then checks the staged copy before the pinned builder
runs. Changed inputs stop before rendering, with the original failed task retained. This deliberately
cannot guarantee that a remote file stays unchanged between a browser click and task creation;
the execution fence handles that interval. Waiting queued jobs retain their snapshot and undergo
fresh local validation on execution. Checkpoint recovery delivers already computed outputs without
re-rendering; explicit restarts require a current preparation check.

The fingerprint excludes `.git`, `node_modules`, `.hyperframes`, `renders`, `snapshots` and `final-qa`.
Inspection reports remain on their task/run; they are not imported as preview/final/source assets or
selected as the work's latest production attempt. Browser polling failures disable starting and
preserve the directory input. Changing the directory requires a matching check; newer checks replace
older displayed results. This stricter contract means old historical fixtures without facts, sources
or current audio must be completed before reusing the recipe.

Validation: [Preparation Preflight Acceptance](../04-quality/preparation-preflight-acceptance.md).

## Current-version review and package preparation — 2026-11-04

The queue's review action opens the same work with `workSection=review`. The work review panel shows
current production, current final, required platforms, exact current copy/version, and actionable
blockers. There is no bulk approval. Each copy needs an explicit acknowledgement, note, submit and
approve action; a version change remounts that review form so old acknowledgement cannot approve a
new version. Read failures retain notes but disable mutations. Asset playback/download remains in
the artifact panel, with a direct link to the current final; historical assets remain readable.

`GET .../content-projects/:id/review-readiness` derives a canonical snapshot from the latest production
attempt, latest copy per required platform and current final. A new pending/failed attempt does not
fall back to an older approved final. An incomplete or rejected current final, unapproved or missing
required copy, duplicate/superseded selected copy, or blocked current platform validation prevents
ready preparation. Imported existing final files can be reviewed without claiming a new render.

The review UI sends `expectedVersionId` for copy decisions and `expectedTaskId` for production asset
review. Mismatches return 409. Editing, reviewing and package creation use the same project row lock,
so approval cannot race an edit and leave a different version approved. Copy edits append a version,
reset variant/project to editing and retain older approvals in audit. Existing API callers may omit
the optional expected-version field to act on the transaction's current record; the new console
always binds the displayed version. Owner/admin/editor/operator may edit/review/prepare; viewers
can read but cannot mutate these records.

Preparing from the console sends `reviewDigest` plus a project-scoped `requestKey`. Creation rereads
and recomputes the current snapshot under the project lock; stale or incomplete snapshots return
409 without a package. Same-key replay returns the same package, changed input conflicts. The key,
digest, production task and copy version IDs are saved with the package-created audit event in the
same transaction; no new database model is required. Direct historical package creation can still
produce a draft, but cannot quietly select older approved assets or superseded copy as a ready pack.

Package items now retain `variantVersionId` and `productionTaskId` in addition to frozen text and
media identity. Platform validation is recomputed against the exact current text, rather than reusing
a possibly stale validation from a previous edit. Old package records are not rewritten. After a
new edit or production attempt, queue/work stages return to review instead of treating an older ready
package as current. Historical published evidence is retained separately from current readiness.

Manual handoff preparation and start recheck current copy version/text and final identity. The handoff
read API exposes `snapshotCurrent`; stale snapshots show a warning and disable copy, native entry and
starting a new handoff. Historical files and already-reported evidence remain readable. Legacy
packages without explicit version IDs still compare frozen title/body and current approved media.

Package preparation itself creates no publish jobs, approves no content and makes no platform calls.
Release evidence recording remains an operator report, not platform verification. Acceptance:
[Work Review And Package Preparation](../04-quality/work-review-acceptance.md).

Stale waiting/failed manual handoffs can be explicitly cancelled with a required note through the
manual evidence endpoint (`action=cancel`), including when their snapshot is no longer current.
Cancellation is idempotent, retains the job and audit, and does not authorize a new send. Publishing
or published jobs cannot be cancelled through this action; actual reported publication is not erased.
All-cancelled required targets still do not satisfy release completion.
