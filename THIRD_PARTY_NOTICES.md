# Third-Party Notices

MaxSocial is licensed under the Apache License, Version 2.0 (`LICENSE`).
It relies on the following open-source libraries, assets, and optional runtime tools:

## Built-in Skills & HTML Motion Runtime
- `skills/maxsocial-motion` (including `html-runtime/maxsocial-kit.js` and `maxsocial-kit.css`): MIT License (see `skills/LICENSE`).
- MaxSocial uses its own pure-MIT HTML5 / Canvas2D / WebGL2 / optional Apple Metal rendering runtime (`maxsocial-html`) and does **not** depend on Remotion or HyperFrames.

## Core Framework & Infrastructure Dependencies
- **Next.js & React** (MIT)
- **NestJS** (MIT)
- **Prisma** (Apache-2.0)
- **Playwright Core** (Apache-2.0)
- **Lucide Icons** (ISC)
- **Zod** (MIT)
- **PostgreSQL** (PostgreSQL License), **Redis** (BSD / RSALv2 / SSPLv1 depending on image), **MinIO** (AGPL-3.0, run as an external unmodified S3-compatible service container)

## Optional Local Media & CLI Tools (Not Bundled)
- **FFmpeg** (LGPL/GPL depending on system build) — invoked as an external CLI binary when installed by the user.
- **Optional Local AI CLIs** (Codex, Claude Code, OpenCode, etc.) — optional user-installed local providers, never hard dependencies.
