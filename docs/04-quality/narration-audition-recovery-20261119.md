# Omilic narration auditions — 2026-11-19

## Scope and result

The user requested two clearer, firmer voices reading the same approved Omilic opening, with voice selection before further production and no publishing. No replacement audio was delivered: a native Web retry failed in catalog retrieval before any synthesis request. The approved draft and style remain unchanged; production is still gated on a selected audition.

The official provider incident was active when checked: [Increased latency and API errors](https://status.elevenlabs.io/united-states/incidents/01M7QMQH05JXV3SKSM1H6PJZD2), affecting Text to Speech and Other APIs. Authenticated catalog, voice detail and account reads timed out; a US endpoint diagnostic also timed out. Anonymous public reads worked in limited cases, but the public endpoint did not expose sufficient suitable candidates, and restricted filters required authentication. No credential or provider change was made.

## Local fixes

- Browser request budget now exceeds the two catalog reads plus two bounded synthesis requests. The old 135-second client budget could expire before the server's 150-second provider budget.
- A failed POST reconciles persisted audition state. Pending state polls through completion after a transport timeout or reload, and disables duplicate generation and production controls.
- Errors distinguish catalog, synthesis and storage; catalog timeout explicitly says synthesis has not started. Permission/authentication errors do not retry the legacy catalog endpoint.
- Candidate ranking requires Chinese language evidence and excludes metadata identifying soft, breathy, whispering or soothing delivery. It does not silently substitute English voices or force a pair when fewer than two suitable voices exist. Word boundaries avoid rejecting “software narration”. Timbre is still subject to listening approval.

## Validation

- Focused API tests passed: candidate language/tone filtering, software-name boundary, provider-page parsing, stale/unknown selection rejection and actionable failure messages.
- API and Web production builds passed.
- Focused API/Web lint passed.
- Native Web confirmed generation disables production; final state shows a catalog timeout with zero audition clips. No full production or publish action was triggered.

Remaining external blocker: provider recovery is required before authenticating the voice catalog and generating the requested audio. This record does not claim automatic unattended provider recovery or successful synthesis.

## Subsequent user decision: retain the original voice

The user deferred alternate voices and authorized production using the previous voice. A native “沿用原音色” action now reads a validated voice ID/name from narration audit events belonging to completed renders of this project, pins the source task, and audits the explicit choice. It checks the current draft/revision and active tasks. This does not change the workspace voice or reuse audio from a different script.

Native Web selected Xiao Fan - Natural Chinese (`TOqw2KMUcZIpRjRBCzgG`, source task `cmwm6y29g00a1w57t9a9b9t4h`), then approved the existing final draft. New task `cmwmedxpa000dw575469lwpk3` is bound to this voice, Shotcraft, nine image pins and nine inventory records. Full synthesis succeeded: 114.72 seconds, 47 timestamped subtitle cues. Thus the observed catalog failure did not prevent this later known-voice synthesis; the earlier failure is not evidence that every TTS call is unavailable. Rendering and review are still in progress at this checkpoint.

Retained-voice metadata validation and existing Remotion approval tests passed, along with API/Web builds and focused lint.

### Native review and transport recovery

The first video rendered and its independent Agent review rejected three issues: reference/effect-image role confusion, parameter highlights not following narration, and unsupported same-person continuity. Native material recovery captured more Chinese official pages, then the read-only Codex app-server call failed with a TLS WebSocket handshake error. The task ended failed and was not delivered as a passed final.

Recovery changes:

- Read-only Codex transport failures get at most two reconnect attempts, respecting cancellation. Mutating Agent calls are not automatically replayed.
- An explicitly restarted creative task may recover source code and the latest rejected review only when parent task, workspace, project, revision, runtime, grant, input digest and creative inputs match. Recovery rejects symlinks and enforces file/count/aggregate bounds. Media is materialized again from its pins; previous videos are not imported as new finals.
- Failed supplementary research does not discard the whole editable film: the author may try existing verified materials, followed by another independent acceptance gate. Missing material is not silently accepted.

The Web “再次运行” action created child task `cmwmfaugl00asw575isa1wcdd`. It successfully recovered the original editable project and three findings. The current narration was synthesized again with the same pinned voice (114.80 seconds, 47 cues); this is not a claim of reuse of the earlier audio bytes. The Agent rewrote the relevant visual timing and material roles, and the revised film is rendering.

Hermetic recovery tests cover transport retry limits, cancellation, non-transport error rejection, authorization mismatches, and actual source/review recovery in a temporary directory. Runtime typecheck, focused lint and runner regression tests passed.

### Final delivery

Child task `cmwmfaugl00asw575isa1wcdd` completed and imported a passed final into Web review. Its first review additionally rejected a static opening, a missing input-to-effect relationship and an empty use-case ending. MaxSocial automatically captured more Chinese official material and repaired those visual issues without changing narration or regenerating this child's voice. The next review passed with no findings.

Final: 114.80 seconds, 1440×1800 H.264 with AAC audio, 10 scenes and 47 subtitle cues; voice remains Xiao Fan. Candidate SHA-256 `7d88f3e14b12f36f981e0dd458837bbfe7f2fc0e13ce2ea002f64a3faa3fd29a` matches the delivered local final. Native Web shows “成片待审”, production completed and review current; playback reached readyState 4, duration 114.8 and no media error. Publishing approval was not clicked.

Proof: `tmp/skill-packages-proof/omilic-original-voice-ready-20261119.jpg`; preview and full-resolution copies are alongside it with `omilic-original-voice-*-20261119.mp4` names.
