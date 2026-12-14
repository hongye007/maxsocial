# Chat attachment limits — 2026-11-18

Non-video conversation attachments now accept up to 20 MiB per file. Video retains its separate 50 MiB binary upload path. The existing three attachments per message limit is unchanged.

The shared contract supplies the decoded-byte limit and base64 envelope limit to Web and API. Only POST /workspaces/:workspaceId/agent-input-attachments accepts a 32 MiB JSON envelope; other JSON routes retain 1 MiB. The service verifies decoded bytes after membership authorization. Base64 validation avoids repeated groups on large screenshots.

Validation:
- Web attachment tests: 2 MiB image, exact 20 MiB limit, oversized rejection, malformed base64.
- API service tests: 2 MiB and exact 20 MiB accepted, limit + 1 byte rejected, membership checks retained.
- Shared/API/Web builds and API/Web typechecks passed; focused Web/API lint passed.
- Live local endpoint: synthetic 2 MiB attachment request reaches authorization (401); unrelated JSON route still rejects 2 MiB (413).
- Native Web: the supplied 18,402,891-byte screenshot was sent through the chat attachment endpoint and persisted as an agent_input asset. All nine user-supplied originals were also uploaded through Project Files.

The existing Omilic Lemo production completed automatic repair and review and reached review-ready without publishing. It predates the nine new uploads. A follow-up project Copilot request revealed a separate gap: project library image discovery filters by the graphic renderer size and the conversation path does not pass image content to the model. This change does not claim that the new originals were visually analyzed or included in that completed film.
