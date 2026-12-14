# MaxSocial Agent Instructions

These instructions are for coding agents working in this repository.

## Read First

Before implementation work, read:

1. `docs/README.md`
2. `docs/00-product/creation-system.md`
3. `docs/00-product/current-state-and-productivity-plan.md`
4. `docs/00-product/maxsocial-2.0-blueprint.md`
5. `docs/01-architecture/architecture.md`
6. Relevant domain or frontend docs for the task

(`mvp-plan.md`, `mvp-backlog.md` and `roadmap.md` are superseded delivery history.)

## Product Guardrails

- MaxSocial is a commercial social content operating system, not a demo scheduler.
- MVP must prove the core loop: workspace -> channel and virtual team -> trend/inspiration -> topic -> content project -> variants -> review/validation -> publish package or publish job -> audit/notifications.
- Do not expand into fully autonomous agents, browser automation publishing, full billing, or a plugs marketplace. The local Runtime CLI and desktop app exist but must remain optional; the core SaaS flow must not depend on them.
- Postiz and Multica are references only. Do not copy AGPL source code.
- Codex, Claude Code, OpenCode, Antigravity and similar CLI runtimes are optional local providers, never hard dependencies.

- Let users start with a rough idea and observe the workflow. The AI should propose the audience, format, duration, material approach, and production route as editable assumptions. Ask users only when a missing decision materially changes the result, required material is unavailable, or an action needs authorization.

## UI Guardrails

- Follow `docs/03-frontend/ui-implementation-plan.md`.
- Implement UI through tokens, primitives, patterns, feature components, and routes.
- Do not hard-code colors, spacing, typography, shadows, or radii in business pages.
- Keep Figma/OpenDesign output replaceable by mapping it into tokens, primitives, and patterns.
- Product UI should be calm, consistent, and work-focused. Avoid decorative gradients, glass panels, hero dashboards, nested cards, and AI-flavored visual clutter.

## Prototype Rules

- Put experiments under `prototypes/`.
- Do not treat prototype code as production code.
- Each prototype should include a README with purpose, status, how to run, related docs, and decision.
- Promote adopted ideas into docs and production components before using them in `apps/`.

## Development Rules

- Preserve workspace scoping and server-side permission checks.
- Secrets must be protected and never returned in plaintext.
- High-risk actions require explicit confirmation and audit events.
- Keep tests and smoke focused on the core chain; new smokes must be hermetic (no local paths or real media) and be added to `scripts/run-smoke-suite.mjs`.
- Check for port conflicts before starting local or remote services.

## Git Rules

- Keep commits focused.
- Do not revert user changes unless explicitly requested.
- Prefer small, verifiable steps with clear commit messages.
