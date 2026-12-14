# Manual Platform Handoff And Release Evidence

Status: P0.4 first two-platform operator path verified, 2026-11-04.

## Scope

An approved work and ready publish package can be handed off independently to each target platform.
This path prepares copy/media and records an operator's actions. It never invokes a posting adapter,
uploads to an external platform, or claims to have independently verified a release URL.

The initial acceptance uses YouTube and TikTok. Other platforms can use a configured HTTPS native
destination. Default portals are account-entry surfaces; operators must confirm the signed-in account
and final native preview before posting. Public references checked on 2026-11-04:
[YouTube upload help](https://support.google.com/youtube/answer/57407) and
[TikTok Studio announcement](https://newsroom.tiktok.com/helping-creators-bring-creativity-to-life-with-tiktok-studio?lang=en).
No platform API publishing rule is inferred from a successful local handoff test.

## Operator flow

1. Approve variants and final media, then prepare/rebuild the publish package.
2. Open publish handoff from the work list. This replaces the old one-click mock-success action.
3. Choose one workspace account per required platform; prepare all platform tasks together.
4. Copy each package's exact title/body, download approved final media and open the native entry.
5. Explicitly record handoff started. Native navigation does not change task state.
6. Record failure with a reason, or record success with an HTTP(S) release URL and required note;
   the native post ID is optional. This records an operator report and sends nothing externally.
7. A failed handoff can explicitly restart on the same task; prior decisions remain in audit history.
   A published task can update its evidence, but cannot silently revert to waiting/failed.

A ready package has immutable copy/media snapshots. Preparation rechecks current variant approval,
asset approval/project ownership, downloadable final roles, account/workspace/platform match and
active work/package status. Preview/report assets cannot enter this path. A platform with missing
copy must get a reviewed variant and a rebuilt package first. Existing draft packages retain the
P0.3 rebuild action.

## Data and permissions

Each new `PublishJob` has `provider=manual_handoff`, a platform, account label and native-entry
snapshot, in addition to channel/package identity. These snapshots survive later channel renames or
deletions; changing destination requires a new package. First version: one account/task per platform
per package. Preparation is serialized on the package row and idempotent for the same account set.
Each selected platform is prepared independently so one channel can start while another remains
unprepared. A request is still atomic for the targets it contains: invalid targets create no new
tasks and never remove already prepared channel history.

Owner/admin/editor/operator may prepare and record handoff. Workspace members may view and download.
State changes are serialized per job, require explicit request confirmation and record actor/time,
previous/new status, failure reason, URL, external ID, note and `evidenceSource=operator_reported` in
audit. Result changes also produce existing in-app notifications. The generic job-update/retry and
external-delivery endpoints reject manual-handoff jobs so they cannot bypass this contract.

```text
scheduled -> publishing -> published (requires release URL)
                        -> failed -> publishing
published -> published (explicit evidence correction)
```

## Overall completion

Required platform coverage is the union of the work topic's targets and package variant platforms.
All non-cancelled jobs must be successful, every required platform must be represented, and manual
jobs need release evidence. One success with a missing/waiting/failed/cancelled required target is
incomplete. Duplicate success on one platform cannot satisfy another. Failed is a terminal outcome,
but is not release success.

The same helper drives work detail, work-list release state and content inventory. Each target still
has its own failure/evidence regardless of the aggregate. The detail polls changes; list and inventory
refresh when job status or release evidence changes. The work advances to the release stage after
the first channel is prepared, but is release-complete only after every required platform has
successful evidence.

Legacy jobs without platform/channel identity do not establish required-platform coverage. Legacy
package/job history is retained; prepare a fresh package for the explicit manual-target contract.
P0.5 now preserves structured adapter retry supersession, reserves each delivery once, and quarantines unknown transport outcomes. Runtime cancellation and durable artifact recovery are documented in [Runtime Recovery](runtime-recovery.md). No live external publishing was performed.

## End-to-end acceptance

With API/Web already running and ports checked, supply a real MP4 from P0.3:

```bash
MAXSOCIAL_HANDOFF_TEST_VIDEO=/absolute/path/to/real-p03-final.mp4 pnpm smoke:manual-handoff
```

The smoke creates dedicated test users/workspaces/accounts, imports the existing real file through
Runtime artifact upload (with SHA-256 and FFprobe validation), approves it and packages two variants.
It does not pretend to perform a new render. Chromium verifies exact clipboard content, real download
checksum, native navigation intercepted by a local response, preparation, independent state changes,
receipt persistence after reload and complete/partial aggregate states in detail, list and inventory.
It verifies RBAC, atomic invalid-target rejection, concurrent preparation, missing evidence and the
external-adapter rejection gate.

Evidence uses reserved `evidence.invalid` URLs and `SIMULATED` notes/IDs. Published states in this
isolated fixture represent simulated operator reports, never real public posts. Browser requests to
external origins are fulfilled locally. No external account is logged into, uploaded to or posted on.
Test records/audits remain for inspection; `/tmp/maxsocial-p04-acceptance.json` and
`/tmp/maxsocial-p04-handoff.png` hold the latest local evidence without login tokens.
