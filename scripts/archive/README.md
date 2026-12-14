# Archived scripts

Milestone acceptance and smoke scripts retired on 2026-11-15. They are kept for history and as
reference when writing new tests, but they are **not** part of `pnpm smoke:suite` / `pnpm e2e:core`
and are not expected to pass on a clean checkout.

Why they were retired:

| Group | Scripts | Reason |
|---|---|---|
| Fixture-bound acceptance | `smoke-p0-e2e`, `smoke-p1-*`, `smoke-production-recipe`, `smoke-preparation-preflight`, `smoke-queue-operations`, `smoke-work-review`, `smoke-runtime-recovery`, `smoke-manual-handoff`, `smoke-feedback-*`, `smoke-candidate`, `smoke-backup-recovery`, `smoke-operator-trial`, `smoke-offline-handoff` | Need real MP4s / prepared project directories (`MAXSOCIAL_*_TEST_*`), output of a previous run, or manual service restarts |
| MS2.0 / VS milestone runs | `smoke-ms20-*`, `verify-ms20-*`, `accept-vs01-*`, `accept-vs02-*`, `smoke-desktop`, `verify-candidate.py` | Hard-coded `/Users/admin/...` paths, ports and sessions; several write evidence back into `docs/` |
| Outdated UI selectors | `smoke-creator-release`, `smoke-work-production`, `smoke-web-settings`, `smoke-web-agent-progress` | Target UI copy and regions removed in the creator workspace redesign |
| Retired pages | `smoke-web-virtual-teams`, `smoke-web-agent-attachments` | Virtual Team and standalone `/agents` pages were retired (redirects); the attachment API is still covered by `smoke:agent-input-attachments` |

Relative imports were rewritten for the new location, so a script can still be run manually, e.g.

```bash
pnpm --filter @maxsocial/runtime-cli exec tsx ../../scripts/archive/smoke-p1-chain.mts
```

When a flow is still valuable, port it into a hermetic smoke (no local paths, seeded fixtures,
`API_URL`/`WEB_URL` driven) and add it to `scripts/run-smoke-suite.mjs` instead of reviving it here.
