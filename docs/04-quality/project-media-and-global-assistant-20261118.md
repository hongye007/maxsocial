# Project image handoff and global assistant continuity — 2026-11-18

Implemented task-scoped project image version pins, authorized binary retrieval, SHA-256/size validation, readable image windows, structured per-file Agent inventory, approved-production handoff and user-material provenance. New image versions cannot enter the old visual-revision shortcut: Runtime requests an updated confirmable draft, and API fences mismatched pins. Narration-only revisions preserve the confirmed Skill/style. Production retains exact input references and validates the returned pins.

The global assistant panel now lives under its root provider rather than route-level shells. Native Web testing across Assets, Analytics and Queue preserved the visible conversation, input draft and caret position. No route-level panel re-mount; closing still restores focus to the current toggle.

Validation passed:
- Shared/API/Web builds; Runtime typecheck.
- Runtime material tests: exact downloads, tampered content, path escape, duplicate pins, per-file/aggregate limits.
- API tests: active task and exact workspace/project/version scopes; unpinned and completed-task rejection.
- Copilot tests: narration-only revisions preserve style; unseen image versions require draft review.
- Runtime runner and creator contract regression tests; focused lint.

Native installation through the global assistant registered JuneYaooo/rea-video commit 538eb3a757db94826cb90c4297279e50c5dd0f83 as an instructions Skill: 11 declared capabilities, no visual assets. Its Python/rea-video CLI, OCR and model requirements remain declared requirements, not a claim of tested execution. Only Node and ffmpeg were probed by this installation path.

The first nine-image runtime downloaded and verified all nine originals and created 15 views. It revealed that the model's visual-revision choice bypassed new-material handoff. That incorrectly queued render was cancelled through Web before delivery; the draft and API guards above were then added. A fresh native run verifies inventory and confirmation behavior.

The final native Copilot draft `cmwm8svh9002jw5tjx0it7lhv` completed with nine exact image pins and nine inventory entries. The user approved its nine-paragraph Chinese narration and Shotcraft「钴蓝参考画板」style, then requested a clearer, firmer voice before production. Full production of this draft has not started.

Project voice auditions now have authenticated Web controls, project-scoped MP3 artifacts, revision checks, selection auditing and a voice pin in production authorization. They do not change the workspace default. Parser/selection/stale-selection tests, focused API/Web lint, and API/Web builds passed. Actual audition synthesis remains unverified: native Web attempts failed during authenticated ElevenLabs catalog retrieval (`AbortError`, no clips created). Smaller catalog pages and v1 fallback also timed out. A verified local HTTP proxy was configured for the local service; authenticated catalog retrieval still timed out after that change. No replacement voice or successful audio generation is claimed, and no new production/publishing was triggered.
