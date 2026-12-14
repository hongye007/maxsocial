# Reference video → reusable visual assets

The entry is the **global assistant conversation**, available across Web navigation. Users upload a reference video and describe what they want to learn; the Agent selects the installed Skill and arranges the task. There is no separate “reference extraction” tab/workbench in the Asset Library. The library only displays accepted style, template and motion versions.

Global conversations use canonical AgentConversation/AgentConversationMessage records with `agentId=workspace-assistant`, no publishing-project binding, and workspace + actor ownership. They reuse AssistantReply summaries, TaskProgressTimeline and the shared composer decision dock. Proposal information stays in history; only the current confirmation appears above the input, and confirmation becomes a persisted user message.

Attachments use canonical pinned FileVersions in an internal `workspace_utility` file container, omitted from normal works lists. This is storage reuse, not a user-facing content production project. A ReferenceExtraction can bind once to its owner's global conversation; workspace/project/source/Skill version integrity and file authorization still apply. Existing results can be adopted unchanged rather than rerunning analysis.

## Execution and confirmation

1. Accept a real MP4, at most 32 MiB and ten minutes. Pin its FileVersion, SHA-256, installed rea-video SkillVersion/commit/entry hash, target Runtime and selected CLI.
2. Runtime provisions an isolated Python 3.13 / OCR environment outside the immutable Skill checkout, using uv and the pinned upstream source. The initial visual-review adapters support Codex and Claude; other CLIs are not advertised as working visual reviewers. It records the resolved dependency inventory. No per-agent reinstallation is needed.
3. Actually execute `rea-video decompose --no-vlm --no-stems --no-asr --no-speakers --lang zh`, then `review`. OCR, cut detection, layers and signal evidence come from the tool. The current CLI views chronological contact sheets, fills review_answers and runs `apply-review`. Audio transcription/separation are explicitly unverified in this visual-asset workflow.
4. Return a concise proposal with **style / template / motion** items, exact original time intervals, visual evidence, purpose, variable inputs, mechanism, appearance, trigger/enter/hold/exit rules and limitations. Invalid structured results are returned to the Agent for up to three attempts. Nothing is rendered yet.
5. User confirms the current proposal digest and selected item IDs. Refinement produces a new proposal and clears approval. Confirmation creates a task-scoped capability grant for internal sample production, with publishing disabled.
6. Creative Agent rebuilds editable Remotion components in the pinned Shotcraft environment, using neutral content. It creates one main playable sample per asset and a separate variable-content test. Original reference pixels, people, logos and audio are excluded from the reusable bundle.
7. Runtime renders/probes actual files and creates a synchronized original-left / sample-right comparison. Independent visual review checks fidelity to the approved mechanism, targets, order, timing, readability, continuous motion and reuse with changed content. Failed renders/reviews return to the author, at most three rounds. Failed QA cannot register an asset.
8. Import accepted previews, comparisons, variation tests, QA and editable source into canonical project files; create immutable VisualAssetVersions with one public-facing sample each. Keep the original source and uncertainty in provenance.

The Skill describes the analysis workflow. It is not a visual asset. A style owns appearance, a template owns layout/content slots, and a motion owns action/targets/timing with appearance inherited from the work. They have separate library categories and a reference-video source filter.

## Global Agent tool loop

The default CLI actually reasons over conversation history, current attachments, live workspace counts, installed Skill capabilities and existing extraction records. Task-scoped server tools support fresh workspace inspection, Skill instruction reads, GitHub Skill installation, adoption/analysis/refinement of reference videos; the Runtime also performs actual website research and text/PDF reads. Each call checks the active task run/lease, current actor permissions and tool budget, is idempotent and audited. A generic task or generic conversation endpoint cannot impersonate this scoped Agent or approve a production grant.

A queued installation releases the Runtime worker, then returns its registered result to one bounded continuation of the original request. Ordinary analysis/OCR/research Skills are registered by their actual capabilities; visual assets are not mandatory. Reading a Skill does not mean every possible external tool described by it is implemented: actual execution is restricted to supported adapters and scoped tools. Unsupported operations must be reported honestly. Settings outside this tool set remain links to the existing settings UI, not claimed changes.

The Agent cannot approve samples or publish. The separate confirmation contract pins the current proposal digest and selected IDs; edits invalidate approval. Current and recent conversation attachments are available by verified pins, so follow-up messages can refer to previous files without re-uploading.

## Creative Agent consumption

The project Copilot receives accepted visual-asset candidates alongside production Skill candidates. It may choose `videoDraft.reusableVisualAssets=[{versionId,reason}]` when the story benefits. These selections appear in the narration/style confirmation card. The API resolves immutable configurations and bundle hashes, pins project file references and includes them in the revision, grant and task digest.

Runtime downloads only exact grant-scoped bundles, verifies byte size/hash, reads only the component/guide entries and stages them under `src/reusable-assets/<versionId>`. The creative Agent must import the actual component and declare its used versions in timed shots. Delivery checks the same version pins; editorial review checks the approved behavior in the rendered story. Initial executable compatibility is **Remotion / Shotcraft**; Lemo HTML does not execute these React components.

## Integrity and recovery

- Membership and operator permissions apply to the workspace; source versions require project references.
- Database triggers reject cross-workspace reference/asset bindings, unaccepted versions and version mutation.
- Confirmation/refinement serialize on the extraction row. Generation/task/run/digest checks fence stale delivery.
- Existing task leases, cancellation, binary uploads and finalization remain authoritative.
- Errors preserve source/proposal files. Pre-proposal failure exposes retry; failed production can retry the same confirmed proposal. An extraction in progress blocks uninstall of its pinned Skill; completed references retain provenance.
- The local provider is optional for the SaaS. Other providers can implement the same task/output contract; this adapter advertises capability only where its bootstrap is available.

Hermetic smoke: `pnpm smoke:reference-extraction` (also registered in the smoke suite). Real reference acceptance still requires actual rendered comparison and variable-content review; a passing contract test does not claim those samples exist.
