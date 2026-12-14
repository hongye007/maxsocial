# rea-video native Web verification — 2026-11-19

Status: **EP020 analysis complete; waiting for the user's extraction-plan confirmation.** Sample rendering, comparison acceptance, registration and reuse have implementation/contract coverage, but have not yet been claimed as a completed real reference run.

## Real execution evidence

- Initially uploaded `apps/web/public/template-samples/capability-card-roundup.mp4` through the first reference-entry prototype in Fresh Web. That standalone entry has since been removed in favor of the global assistant, per product feedback. The existing analysis was preserved.
- Workspace: `cmwimw00v0002w58nschz0m3x`.
- Canonical project: `cmwn4pvnf0005w5naql4gaqrb`.
- Extraction: `cmwn4r9gl0003w5bu5d0sy7h5`.
- Installed upstream: JuneYaooo/rea-video, commit `538eb3a757db94826cb90c4297279e50c5dd0f83`.
- Runtime provisioned its own Python 3.13 / OCR environment under Fresh `runtime/tools/rea-video/<commit>`; ran actual `decompose`, `review`, CLI visual inspection and `apply-review`.
- Original duration: 25.002667 seconds; three detected shots. Coverage explicitly excludes ASR and source separation. The Agent inspected storyboard, contact sheets and temporal strips; it did not claim to recover original source code.
- Final analyzed computation: `cmwn56bbk0005w50mexxe6e2n`; checkpoint-only delivery recovery: `cmwn5jcij0003w5gq88mnu1ll`. The latter completed without another analysis/model execution.
- Web imported four real, hash-verified files: breakdown.json, storyboard.jpg, review_answers.json and proposal.json.
- Proposal digest: `95d8f84de1eb1331af804fb125b3f5848fa2613161ad5b6522847e94c4041453`.
- AI-selected proposal: one shallow-blue editorial style; one project-detail layout; capability card sequence → grid summary; fixed demo-window content switching. Exact segment evidence and uncertainty appear in the Web proposal.
- Before confirmation, no sample-generation task or VisualAssetVersion was registered. No publishing endpoint is part of this workflow.

## Integration gaps found and corrected

1. Upstream `decompose` does not create review_tasks: call `review` explicitly.
2. A style hold exceeded the bounded sample contract: give explicit bounds and return validation errors to the Agent for bounded self-correction.
3. Existing Runtime delivery only uploaded `metadata.production`, and its additional-artifacts list could omit the primary output. Add a separate bounded reference manifest, checksum/binary upload/media probe support, and retain the primary report.
4. Reuse durable computed outputs after delivery interruption through an authenticated, scoped checkpoint-recovery task; do not rerun paid/creative work.
5. Canonical FileReference constraints require project ownership. Keep `ownerKind=project` / `ownerKey=project:<id>`, and distinguish extraction/visual uses with scoped roles and immutable provenance. Do not relax existing file ownership checks.

## Validation

- `pnpm smoke:reference-extraction`: confirmation/digest/time bounds, stale task/run fencing, rejected QA, real-content hash import checks, canonical project file mapping, exact reusable-version/bundle pins and adapter compatibility.
- Runtime composition test: multiple approved assets generate valid JSX roots and exact frame durations.
- Runtime runner test: reference manifests upload real bytes, including the primary report; checkpoint upload recovery preserves lineage without execution replay.
- Project Copilot and runtime executor tests pass; API tests pass.
- Shared build, API/Web builds and API/Runtime/Web typechecks pass.
- Reference UI focused lint passes.

Web proof: `tmp/reference-extraction-proof/`. This is development verification; the actual EP020 sample/QA/library acceptance must be appended after the user confirms the proposal.

## Global conversation verification (same day)

- Removed the Asset Library reference tab and standalone uploader/workbench. Accepted assets remain under style/template/motion with provenance/source filtering.
- Added a persistent workspace + user global Agent conversation, using the same canonical message records, summary rendering, progress and input-adjacent decision pattern as work conversations. Its projectId is null; utility file containers stay out of normal works lists.
- Native Web request: “把已有 EP020 能力卡网格原片的拆解结果接到这段全局对话，保留已生成的四项方案供我确认。不要重新拆解，暂不制作样片、不发布。”
- Real global task `cmwn758gu0007w59c2n58yrek` completed. Audits record `inspect_workspace` followed by Agent-selected `adopt_extraction`; no analysis/render replay.
- Global conversation `cmwn752f30001w59cf9bve9ao` now contains the actual four-item proposal and a current confirmation dock. The original digest and extraction generation (3) are unchanged; approvedDigest is still null; VisualAssetVersion count is zero.
- Follow-up task `cmwn77a6v001nw59ceouyk8yu` completed after “这四项里风格、模板和动效分别怎么用？我还没有确认制作，先说明它们如何配合。” The Agent explained all four from context in a table and retained the waiting-for-confirmation state.
- Navigation from Assets to Settings and back retained the same open assistant and conversation. No specific publishing work was selected.
- Hermetic global tests cover workspace/actor ownership, forbidden self-approval/publishing, active run identity, exact existing proposal adoption, duplicate prevention and stale refinement rejection. Shared smoke includes these tests. API suite, runtime runner, typechecks and Web build pass.
- Skill install → bounded Agent continuation and attachment/PDF ingestion have implementation/contract coverage; this real validation used existing installed rea-video and adopted EP020. No claim is made that a fresh install or a new reference render was executed in this validation.

Global Web proof: `tmp/reference-extraction-proof/ep020-global-assistant-20261119.jpg` (four unchanged proposal items, current action above composer). Fresh Web was rebuilt/restarted and persisted history was read again after reload.
