# Contributing to MaxSocial

Thank you for your interest in contributing to **MaxSocial**!

## Development Setup

### Prerequisites
- Node.js `22+`
- pnpm `11+` (`corepack enable`)
- Docker & Docker Compose (for PostgreSQL, Redis, and MinIO)
- Optional: `ffmpeg` (for local video rendering & audio mastering)

### Quick Start
```bash
git clone <your-fork-url>
cd maxsocial
cp .env.example .env
docker compose up -d postgres redis minio
pnpm install
pnpm --filter @maxsocial/db exec prisma migrate dev --schema prisma/schema.prisma
pnpm dev
```

## Guardrails & Engineering Standards
1. **Workspace Scoping & Permissions**: Every API route must enforce workspace membership and role-based access control on the server.
2. **Secret Hygiene**: Never commit `.env` files, real API keys, private domains, or server IPs. Never return credentials in plaintext from API endpoints.
3. **UI Tokens**: Build UI using design tokens (`apps/web/src/design/tokens/`), primitives, and patterns. Avoid hard-coding colors or spacing in feature pages.
4. **Hermetic Tests**: Keep tests deterministic and hermetic (no local absolute paths, no required external network calls).

## Verification Before Opening a PR
```bash
pnpm --filter @maxsocial/shared test
pnpm --filter @maxsocial/api typecheck
pnpm --filter @maxsocial/web typecheck
pnpm --filter @maxsocial/runtime-cli typecheck
```

## Submitting a Pull Request
1. Fork the repository and create a focused branch (`feat/...`, `fix/...`, `docs/...`).
2. Keep commits small, clear, and scoped to one change.
3. Describe the problem, your solution, and how you tested it in the PR template.

By submitting a contribution, you agree that it will be licensed under the **Apache License 2.0**.
