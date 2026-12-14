# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MaxSocial is a commercial social content operating system for creators and content teams. It orchestrates the workflow: workspace → channels/virtual teams → trend discovery → topics → content projects → variants → review → publishing → analytics.

**Important:** This is MVP-stage commercial software, not a demo scheduler. Follow the staged rollout plan and avoid expanding into unplanned features like full autonomous agents, browser automation publishing, full billing systems, or marketplace features.

## Required Reading

Before implementing features, read in this order:

1. `docs/README.md` - Documentation index
2. `docs/00-product/creation-system.md` - Current product and creation-system design
3. `docs/00-product/current-state-and-productivity-plan.md` - Implemented and verified scope
4. `docs/01-architecture/architecture.md` - Technical architecture
5. `docs/01-architecture/data-model.md` - Database schema
6. `docs/03-frontend/ui-implementation-plan.md` - UI implementation rules
7. Relevant domain docs for your specific task

## Common Commands

### Development

```bash
# First-time setup
cp .env.example .env
pnpm install
pnpm ports                    # Check for port conflicts
docker compose up -d postgres redis
pnpm db:generate
pnpm db:migrate

# Start all services
pnpm dev                      # API + Web + Worker in parallel

# Start individual services
pnpm dev:api                  # NestJS API on port 3001
pnpm dev:web                  # Next.js web on port 3000
pnpm dev:worker              # Temporal workers
pnpm dev:desktop             # Desktop app

# Database operations
pnpm db:generate             # Generate Prisma client
pnpm db:migrate              # Run migrations
pnpm db:studio               # Open Prisma Studio
```

### Build and Quality

```bash
pnpm build                   # Build all packages
pnpm typecheck               # TypeScript checks across workspace
pnpm lint                    # ESLint across workspace
pnpm test                    # Run all tests
```

### Testing

```bash
# Core validation - run after changes
pnpm smoke:baseline          # Current execution baseline (MVP + Post-MVP AI console)
pnpm smoke:mvp              # Full MVP smoke suite
pnpm smoke:web-mvp          # Full Web UI smoke suite

# Individual smoke tests
pnpm smoke:health           # Health checks
pnpm smoke:auth             # Authentication flows
pnpm smoke:workspaces       # Workspace and member management
pnpm smoke:channels         # Channel management
pnpm smoke:core             # Core product loop
pnpm smoke:permissions      # Permission boundaries
pnpm smoke:projects         # Content projects and variants
pnpm smoke:publishing       # Publishing workflow
pnpm smoke:notifications    # Notification system
pnpm smoke:ai-console       # AI provider console
pnpm smoke:runtime-cli      # Local runtime (optional)
pnpm smoke:google           # Google auth (mocked)

# Web-specific smoke tests
pnpm smoke:web-auth
pnpm smoke:web-channels
pnpm smoke:web-virtual-teams
pnpm smoke:web-trend-radar
pnpm smoke:web-topics
pnpm smoke:web-projects
pnpm smoke:web-publishing
pnpm smoke:web-calendar
pnpm smoke:web-settings
pnpm smoke:web-ai-console

# Telegram live tests (opt-in, sends real messages)
pnpm smoke:telegram-live-readiness  # Readiness checks
pnpm smoke:telegram-live            # Actually sends to Telegram
```

### Utilities

```bash
pnpm seed:local              # Seed local development data
pnpm runtime:cli             # Run local runtime CLI
```

## Architecture

### Monorepo Structure

```
apps/
  api/          NestJS API - business logic, auth, workspace RBAC
  web/          Next.js frontend - operator UI
  worker/       Temporal workers - durable workflows
  runtime-cli/  Optional local agent runtime (post-MVP)
  desktop/      Desktop app (future)

packages/
  db/           Prisma schema and database client
  shared/       DTOs, schemas, constants, platform types
  platforms/    Social platform provider adapters
  ai/           AI provider routing, prompts, task runs
  media/        Asset management, rendering, FFmpeg
  config/       Environment and runtime configuration

docs/           Product and technical documentation
prototypes/     UI and workflow experiments (not production code)
scripts/        Smoke tests and utilities
```

### Core Services

- **API (NestJS)**: Authentication, workspace management, channels, virtual teams, content projects, publishing, admin settings, audit events
- **Web (Next.js)**: Dashboard, channels, teams, trend radar, topics, projects, publishing, calendar, AI console, settings
- **Workers (Temporal)**: Content generation, media rendering, publishing, metrics sync, review workflows

### Key Patterns

**Provider Abstractions**: Auth providers, platform providers, AI providers, and render providers all follow consistent interfaces. See `docs/01-architecture/architecture.md` for contracts.

**Workspace Scoping**: All private records MUST be scoped by `workspaceId`. Server-side permission checks are mandatory.

**Secret Protection**: Secrets must be encrypted at rest and never returned in plaintext. Use redacted credential posture patterns.

**Audit Events**: Important actions (publishing, deletions, admin changes) must write audit events.

## Frontend Rules

**Critical**: UI must be implemented through the token → primitive → pattern → feature component hierarchy. Do NOT hard-code colors, spacing, typography, shadows, or radii in feature pages.

### UI Layer Boundaries

```
design/tokens/       Visual values (colors, spacing, typography)
ui/primitives/       Reusable controls (Button, Input, Dialog)
ui/patterns/         Layout patterns (AppShell, PageHeader)
features/            MaxSocial business components
app/                 Route pages (thin orchestration only)
```

### Token Usage

Always use semantic tokens:

```css
/* Good */
background: var(--color-surface);
padding: var(--space-4);
border-radius: var(--radius-md);

/* Bad */
background: #ffffff;
padding: 17px;
border-radius: 12px;
```

### Component Guidelines

- Pages should be thin - load data, check permissions, compose features
- Feature components are product concepts: `ChannelList`, `TopicCandidateList`, `ProjectWorkbench`
- Shared primitives must support: variants, sizes, loading, disabled, focus, keyboard, ARIA
- All user-facing text uses i18n keys from the start
- Support light and dark mode through semantic tokens
- See `docs/03-frontend/ui-implementation-plan.md` for complete rules

## Database Workflows

### Schema Changes

1. Edit `packages/db/prisma/schema.prisma`
2. Run `pnpm db:generate` to update Prisma client
3. Run `pnpm db:migrate` to create and apply migration
4. Commit both schema and migration files

### Common Prisma Patterns

```typescript
// Always scope by workspace
const items = await prisma.item.findMany({
  where: { workspaceId: workspace.id }
});

// Use transactions for multi-step operations
await prisma.$transaction(async (tx) => {
  await tx.item.create({ data: {...} });
  await tx.auditEvent.create({ data: {...} });
});
```

## Testing Strategy

**Philosophy**: Protect the core commercial chain without slowing product learning. Focus on correctness, permissions, workflow state, and the happy path.

### Test Priorities

1. **Status transitions** - Workflow state machines
2. **Workspace isolation** - Permission boundaries
3. **Provider contracts** - Platform validation rules
4. **AI provider routing** - Model selection and cost tracking
5. **Core product loop** - Topic → Project → Publish

### Running Tests

- Unit tests: `tsx src/path/to/file.test.ts` (each package defines its own test script)
- Integration: Smoke tests verify end-to-end flows
- Always run `pnpm smoke:baseline` before committing changes to core flows

### What NOT to Over-Test Early

- Copy changes and UI polish
- Visual snapshots of every page
- Huge mocked platform matrices
- External provider behavior (use contracts and smoke tests)

## Security and Productization

**Non-negotiable rules:**

1. All private records scoped by `workspaceId`
2. All admin actions require server-side role checks
3. Secrets encrypted at rest, never returned in plaintext
4. High-risk actions (publishing, deletion, billing) require explicit confirmation
5. Agent/AI workflows use controlled tools, never direct data mutation
6. Important changes write audit events

### Permission Patterns

```typescript
// Check workspace access
const workspace = await workspaceService.findByIdForUser(
  workspaceId,
  userId
);

// Reject based on role
if (!['owner', 'admin'].includes(member.role)) {
  throw new ForbiddenException();
}
```

### Secret Handling

```typescript
// Always redact secrets in responses
return {
  ...channel,
  credentials: {
    hasCredentials: !!channel.credentials,
    lastRefreshed: channel.credentialsRefreshedAt,
    // Never include actual token/secret
  }
};
```

## AI Provider Integration

AI providers are configured at runtime through the AI Console, not hard-coded. Each provider tracks:

- Base URL, model, enabled status
- Redacted secret posture
- Usage limits (daily runs, monthly cost)
- Cost ledger and task run history
- Provider routes (capability → model mapping)

When implementing AI generation:

1. Resolve provider configuration from backend
2. Check provider health and limits
3. Create task run record before invocation
4. Log cost and usage after completion
5. Handle dry-run vs. real-invocation gates

See `pnpm smoke:ai-console` for expected behavior.

## Publishing System

Publishing follows a multi-stage workflow:

1. **Content validation** - Check platform requirements
2. **Publish package** - Group variants for coordinated release
3. **Publish job** - Scheduled or immediate delivery
4. **Provider preflight** - Validate before external delivery
5. **Adapter execution** - Dry-run → real delivery with rollout gates
6. **Result tracking** - Release URL, external ID, metrics

### Rollout Gates

External delivery requires explicit rollout enablement:

```bash
# Example: Telegram real delivery
MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED=true
MAXSOCIAL_TELEGRAM_BOT_TOKEN=<token>
```

Default: All providers stay in dry-run mode. See `docs/02-domain/publishing-real-delivery-rollout.md`.

## Agent Runtime (Optional, Post-MVP)

The local runtime CLI (`apps/runtime-cli`) is an **optional** post-MVP feature for power users. MVP uses API-based AI providers only.

If working on runtime features:

- Runtime registration and heartbeat must redact tokens
- Provider configuration uses env references, never plaintext secrets
- Support bundles must redact all sensitive data
- See `pnpm smoke:runtime-cli` for expected boundaries

## Common Pitfalls

1. **Hard-coding visual values** - Use tokens, not magic numbers
2. **Skipping workspace permission checks** - Always validate access server-side
3. **Returning plaintext secrets** - Use redacted posture patterns
4. **Expanding MVP scope** - Follow the staged plan in `docs/00-product/mvp-backlog.md`
5. **Breaking UI layer boundaries** - Features should not define primitives
6. **Skipping audit events** - Important actions need audit trails
7. **Testing external providers in CI** - Use contracts and opt-in smoke tests

## Port Assignments

Default local development ports:

- `3000` - Web frontend
- `3001` - API
- `5432` - PostgreSQL
- `6379` - Redis
- `7233` - Temporal server
- `8233` - Temporal web UI

Run `pnpm ports` before starting services to check for conflicts.

## Git Workflow

- Keep commits focused and atomic
- Don't revert user changes unless explicitly requested
- Prefer small, verifiable steps with clear commit messages
- Follow the attribution rules in `.claude/AGENTS.md` for co-authoring

## Reference Projects

- **Postiz**: Channel/provider patterns, auth provider abstraction, notification inspiration
- **Multica**: Agent task lifecycle, runtime abstraction, progress streaming

**Important**: Borrow architecture ideas only. Do NOT copy AGPL source code.

## Getting Help

- Documentation root: `docs/README.md`
- MVP scope questions: `docs/00-product/mvp-backlog.md`
- UI questions: `docs/03-frontend/ui-implementation-plan.md`
- Testing questions: `docs/04-quality/testing-smoke.md`
- Architecture questions: `docs/01-architecture/architecture.md`
