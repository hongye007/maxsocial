# Virtual Team Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add workspace skills and bind them to virtual team roles so MaxSocial can model Multica-style skills on virtual employees.

**Architecture:** Extend the existing `VirtualTeamRole` model instead of creating a separate virtual employee table. Add workspace-scoped `Skill` records and a join table for role bindings, expose minimal API endpoints, and return bound skills in existing channel virtual team responses. Keep runtime skill injection and UI pages as follow-up slices.

**Tech Stack:** Prisma, PostgreSQL, NestJS, Zod shared schemas, Node smoke scripts, pnpm.

---

## Scope

This slice is backend-only. It does not add skill UI, skill versioning, marketplace imports, local runtime injection, or real media adapter execution.

## File Structure

- Modify `packages/db/prisma/schema.prisma`: add `Skill`, `VirtualTeamRoleSkill`, workspace and role relations.
- Create `packages/db/prisma/migrations/20260707143000_virtual_team_skills/migration.sql`.
- Modify `packages/shared/src/index.ts`: add skill input schemas and types.
- Create `apps/api/src/skills/skill.service.ts`: create/list skills, bind skills to role.
- Create `apps/api/src/skills/skill.controller.ts`: expose skill endpoints.
- Modify `apps/api/src/app.module.ts`: register controller/service.
- Modify `apps/api/src/channels/channel.service.ts`: include and serialize role skill bindings.
- Create `scripts/smoke-virtual-team-skills.mjs`: smoke the API contract.
- Modify `package.json`: add `smoke:virtual-team-skills`.
- Modify `docs/01-architecture/local-runtime-plan.md`: record the virtual employee skill binding slice.

## Task 1: Add Failing Smoke

**Files:**
- Create: `scripts/smoke-virtual-team-skills.mjs`
- Modify: `package.json`

- [ ] **Step 1: Write smoke script**

Create a smoke that registers a user, creates a Telegram manual channel, upserts a virtual team, creates a skill, binds the skill to the chief editor role, reloads the channel, and asserts the role has the bound skill.

- [ ] **Step 2: Wire script**

Add:

```json
"smoke:virtual-team-skills": "node scripts/smoke-virtual-team-skills.mjs"
```

- [ ] **Step 3: Run failing smoke**

Run with API running:

```bash
pnpm smoke:virtual-team-skills
```

Expected: fail with `POST /skills returned 404`.

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-virtual-team-skills.mjs package.json
git commit -m "test: add virtual team skills smoke"
```

## Task 2: Add Data Model And Shared Schemas

**Files:**
- Modify: `packages/db/prisma/schema.prisma`
- Create: `packages/db/prisma/migrations/20260707143000_virtual_team_skills/migration.sql`
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: Add Prisma models**

Add `Skill` and `VirtualTeamRoleSkill` models with workspace scoping and cascade deletes.

- [ ] **Step 2: Add SQL migration**

Create tables, indexes, and unique constraints:

- `Skill(workspaceId, slug)` unique
- `VirtualTeamRoleSkill(virtualTeamRoleId, skillId)` unique
- indexes on workspace and skill binding fields

- [ ] **Step 3: Add shared schemas**

Add:

- `skillSourceSchema = z.enum(['workspace'])`
- `createSkillInputSchema`
- `setVirtualTeamRoleSkillsInputSchema`
- `CreateSkillInput`
- `SetVirtualTeamRoleSkillsInput`

- [ ] **Step 4: Generate Prisma client**

Run:

```bash
pnpm db:generate
```

- [ ] **Step 5: Verify**

Run:

```bash
pnpm typecheck
```

- [ ] **Step 6: Commit**

```bash
git add packages/db/prisma/schema.prisma packages/db/prisma/migrations/20260707143000_virtual_team_skills/migration.sql packages/shared/src/index.ts
git commit -m "feat: add virtual team skill models"
```

## Task 3: Add Skill API

**Files:**
- Create: `apps/api/src/skills/skill.service.ts`
- Create: `apps/api/src/skills/skill.controller.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/channels/channel.service.ts`

- [ ] **Step 1: Implement SkillService**

Methods:

- `createSkill(userId, input)`
- `listSkills(userId, workspaceId)`
- `setVirtualTeamRoleSkills(userId, workspaceId, roleId, input)`

- [ ] **Step 2: Implement SkillController**

Routes:

- `POST /skills`
- `GET /workspaces/:workspaceId/skills`
- `POST /workspaces/:workspaceId/virtual-team-roles/:roleId/skills`

- [ ] **Step 3: Register module pieces**

Add controller/service to `AppModule`.

- [ ] **Step 4: Include skills in channel virtual team responses**

Change channel includes and `toVirtualTeamResponse` so each role returns:

```ts
skills: [{ id, workspaceId, name, slug, description, source, tags, createdAt, updatedAt }]
```

- [ ] **Step 5: Verify**

Run:

```bash
pnpm typecheck
```

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/skills/skill.service.ts apps/api/src/skills/skill.controller.ts apps/api/src/app.module.ts apps/api/src/channels/channel.service.ts
git commit -m "feat: add virtual team skill APIs"
```

## Task 4: Smoke, Docs, And Final Verification

**Files:**
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Apply local DB migration**

Run:

```bash
pnpm db:migrate
```

If migration drift blocks non-destructive migration, stop and report. Do not reset the database without explicit approval.

- [ ] **Step 2: Run smoke**

Start API, then run:

```bash
pnpm smoke:virtual-team-skills
```

- [ ] **Step 3: Update docs**

Add a short foundation status sentence describing virtual employee skill binding.

- [ ] **Step 4: Final verification**

Run:

```bash
pnpm typecheck
pnpm test
pnpm smoke:baseline
```

- [ ] **Step 5: Commit**

```bash
git add docs/01-architecture/local-runtime-plan.md
git commit -m "docs: record virtual team skill binding"
```

## Follow-Up Slices

1. Web virtual team skill configuration page.
2. Skill version history and import paths.
3. AgentTask role/skill bundle fields.
4. Runtime task workspace materialization for attached skills.
5. Local runtime CLI skill sync commands.
