# Local Runtime Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first testable MaxSocial local runtime control-plane slice: runtime registration, heartbeat, task creation, task claim, event append, artifact metadata, and completion with a mock local executor.

**Architecture:** MaxSocial API remains the control plane and stores runtime/task/run/event state in PostgreSQL. A future local daemon will call pull-based API endpoints, but this slice proves the contract with smoke scripts and mock payloads before adding a real CLI process or media provider. Runtime tasks are workspace-scoped and cannot bypass existing workspace membership checks.

**Tech Stack:** NestJS, Prisma, PostgreSQL, Zod shared schemas, Node smoke scripts, pnpm workspace scripts.

---

## Scope

This plan intentionally implements only the foundation contract. It does not add a packaged `maxsocial` local binary, Keychain storage, Doubao Voice, HyperFrames rendering, OpenMontage orchestration, WebSocket wake-ups, or a desktop UI. Those depend on this control-plane contract.

## File Structure

- Modify `packages/db/prisma/schema.prisma`: add enums and models for local runtimes, tasks, runs, events, and artifacts.
- Create `packages/db/prisma/migrations/20260707110000_local_runtime_foundation/migration.sql`: SQL migration matching the Prisma schema.
- Modify `packages/shared/src/index.ts`: add Zod schemas and TypeScript types for runtime registration, heartbeat, task creation, claim, event append, artifact append, and completion.
- Create `apps/api/src/local-runtime/local-runtime.service.ts`: own all runtime/task business logic.
- Create `apps/api/src/local-runtime/local-runtime.controller.ts`: expose user-authenticated task creation/list endpoints and runtime-token endpoints.
- Modify `apps/api/src/app.module.ts`: register the controller and service.
- Create `scripts/smoke-local-runtime.mjs`: exercise the complete mock flow.
- Modify `package.json`: add `smoke:local-runtime`.
- Modify `docs/01-architecture/local-runtime-plan.md`: add a short implementation status note after this slice lands.

## Data Model Shape

Add these enum values and models:

```prisma
enum AgentRuntimeStatus {
  online
  offline
  disabled
}

enum AgentTaskStatus {
  pending
  claimed
  running
  completed
  failed
  cancelled
}

enum AgentRunStatus {
  running
  completed
  failed
  cancelled
}

enum AgentEventLevel {
  info
  warning
  error
}

model AgentRuntime {
  id             String             @id @default(cuid())
  workspaceId    String
  name           String
  provider       String
  status         AgentRuntimeStatus @default(offline)
  capabilities   Json
  tokenHash      String             @unique
  lastHeartbeatAt DateTime?
  disabledAt     DateTime?
  createdAt      DateTime           @default(now())
  updatedAt      DateTime           @updatedAt

  workspace      Workspace          @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  tasks          AgentTask[]
  runs           AgentRun[]

  @@index([workspaceId, status])
  @@index([workspaceId, lastHeartbeatAt])
}

model AgentTask {
  id            String          @id @default(cuid())
  workspaceId   String
  projectId     String?
  runtimeId     String?
  kind          String
  status        AgentTaskStatus @default(pending)
  input         Json
  result        Json?
  failureReason String?
  claimedAt     DateTime?
  startedAt     DateTime?
  completedAt   DateTime?
  createdAt     DateTime        @default(now())
  updatedAt     DateTime        @updatedAt

  workspace     Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project       ContentProject? @relation(fields: [projectId], references: [id], onDelete: SetNull)
  runtime       AgentRuntime?   @relation(fields: [runtimeId], references: [id], onDelete: SetNull)
  runs          AgentRun[]
  events        AgentEvent[]
  artifacts     AgentArtifact[]

  @@index([workspaceId, status])
  @@index([workspaceId, createdAt])
  @@index([runtimeId, status])
}

model AgentRun {
  id            String         @id @default(cuid())
  workspaceId   String
  taskId        String
  runtimeId     String
  status        AgentRunStatus @default(running)
  startedAt     DateTime       @default(now())
  completedAt   DateTime?
  failureReason String?

  workspace     Workspace      @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  task          AgentTask      @relation(fields: [taskId], references: [id], onDelete: Cascade)
  runtime       AgentRuntime   @relation(fields: [runtimeId], references: [id], onDelete: Cascade)

  @@index([workspaceId, startedAt])
  @@index([taskId, status])
}

model AgentEvent {
  id          String          @id @default(cuid())
  workspaceId String
  taskId      String
  runId       String?
  level       AgentEventLevel @default(info)
  message     String
  metadata    Json?
  createdAt   DateTime        @default(now())

  workspace   Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  task        AgentTask       @relation(fields: [taskId], references: [id], onDelete: Cascade)

  @@index([workspaceId, createdAt])
  @@index([taskId, createdAt])
}

model AgentArtifact {
  id          String    @id @default(cuid())
  workspaceId String
  taskId      String
  runId       String?
  kind        String
  filename    String
  contentType String
  byteSize    Int
  storageUrl  String?
  metadata    Json?
  createdAt   DateTime  @default(now())

  workspace   Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  task        AgentTask @relation(fields: [taskId], references: [id], onDelete: Cascade)

  @@index([workspaceId, createdAt])
  @@index([taskId, kind])
}
```

Also add relations to `Workspace` and `ContentProject`:

```prisma
agentRuntimes AgentRuntime[]
agentTasks    AgentTask[]
agentRuns     AgentRun[]
agentEvents   AgentEvent[]
agentArtifacts AgentArtifact[]
```

```prisma
agentTasks AgentTask[]
```

## Task 1: Add Prisma Models And Migration

**Files:**
- Modify: `packages/db/prisma/schema.prisma`
- Create: `packages/db/prisma/migrations/20260707110000_local_runtime_foundation/migration.sql`

- [ ] **Step 1: Add Prisma enums**

Add the four enums after `AiTaskRunStatus`:

```prisma
enum AgentRuntimeStatus {
  online
  offline
  disabled
}

enum AgentTaskStatus {
  pending
  claimed
  running
  completed
  failed
  cancelled
}

enum AgentRunStatus {
  running
  completed
  failed
  cancelled
}

enum AgentEventLevel {
  info
  warning
  error
}
```

- [ ] **Step 2: Add Workspace and ContentProject relations**

In `model Workspace`, add:

```prisma
  agentRuntimes AgentRuntime[]
  agentTasks AgentTask[]
  agentRuns AgentRun[]
  agentEvents AgentEvent[]
  agentArtifacts AgentArtifact[]
```

In `model ContentProject`, add:

```prisma
  agentTasks AgentTask[]
```

- [ ] **Step 3: Add models**

Add the `AgentRuntime`, `AgentTask`, `AgentRun`, `AgentEvent`, and `AgentArtifact` models from the "Data Model Shape" section before `model PublishJob`.

- [ ] **Step 4: Add migration SQL**

Create `packages/db/prisma/migrations/20260707110000_local_runtime_foundation/migration.sql` with:

```sql
CREATE TYPE "AgentRuntimeStatus" AS ENUM ('online', 'offline', 'disabled');
CREATE TYPE "AgentTaskStatus" AS ENUM ('pending', 'claimed', 'running', 'completed', 'failed', 'cancelled');
CREATE TYPE "AgentRunStatus" AS ENUM ('running', 'completed', 'failed', 'cancelled');
CREATE TYPE "AgentEventLevel" AS ENUM ('info', 'warning', 'error');

CREATE TABLE "AgentRuntime" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "status" "AgentRuntimeStatus" NOT NULL DEFAULT 'offline',
  "capabilities" JSONB NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "lastHeartbeatAt" TIMESTAMP(3),
  "disabledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentRuntime_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentTask" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT,
  "runtimeId" TEXT,
  "kind" TEXT NOT NULL,
  "status" "AgentTaskStatus" NOT NULL DEFAULT 'pending',
  "input" JSONB NOT NULL,
  "result" JSONB,
  "failureReason" TEXT,
  "claimedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentTask_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentRun" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "runtimeId" TEXT NOT NULL,
  "status" "AgentRunStatus" NOT NULL DEFAULT 'running',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "failureReason" TEXT,
  CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentEvent" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "runId" TEXT,
  "level" "AgentEventLevel" NOT NULL DEFAULT 'info',
  "message" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentArtifact" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "runId" TEXT,
  "kind" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "storageUrl" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgentArtifact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentRuntime_tokenHash_key" ON "AgentRuntime"("tokenHash");
CREATE INDEX "AgentRuntime_workspaceId_status_idx" ON "AgentRuntime"("workspaceId", "status");
CREATE INDEX "AgentRuntime_workspaceId_lastHeartbeatAt_idx" ON "AgentRuntime"("workspaceId", "lastHeartbeatAt");
CREATE INDEX "AgentTask_workspaceId_status_idx" ON "AgentTask"("workspaceId", "status");
CREATE INDEX "AgentTask_workspaceId_createdAt_idx" ON "AgentTask"("workspaceId", "createdAt");
CREATE INDEX "AgentTask_runtimeId_status_idx" ON "AgentTask"("runtimeId", "status");
CREATE INDEX "AgentRun_workspaceId_startedAt_idx" ON "AgentRun"("workspaceId", "startedAt");
CREATE INDEX "AgentRun_taskId_status_idx" ON "AgentRun"("taskId", "status");
CREATE INDEX "AgentEvent_workspaceId_createdAt_idx" ON "AgentEvent"("workspaceId", "createdAt");
CREATE INDEX "AgentEvent_taskId_createdAt_idx" ON "AgentEvent"("taskId", "createdAt");
CREATE INDEX "AgentArtifact_workspaceId_createdAt_idx" ON "AgentArtifact"("workspaceId", "createdAt");
CREATE INDEX "AgentArtifact_taskId_kind_idx" ON "AgentArtifact"("taskId", "kind");

ALTER TABLE "AgentRuntime" ADD CONSTRAINT "AgentRuntime_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_runtimeId_fkey" FOREIGN KEY ("runtimeId") REFERENCES "AgentRuntime"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_runtimeId_fkey" FOREIGN KEY ("runtimeId") REFERENCES "AgentRuntime"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentEvent" ADD CONSTRAINT "AgentEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentEvent" ADD CONSTRAINT "AgentEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentArtifact" ADD CONSTRAINT "AgentArtifact_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentArtifact" ADD CONSTRAINT "AgentArtifact_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [ ] **Step 5: Generate Prisma client**

Run:

```bash
pnpm db:generate
```

Expected: Prisma client generation completes without schema errors.

- [ ] **Step 6: Commit**

```bash
git add packages/db/prisma/schema.prisma packages/db/prisma/migrations/20260707110000_local_runtime_foundation/migration.sql
git commit -m "feat: add local runtime data model"
```

## Task 2: Add Shared Runtime Schemas

**Files:**
- Modify: `packages/shared/src/index.ts`

- [ ] **Step 1: Add schemas**

Add after the AI/provider schemas:

```ts
export const agentRuntimeProviderSchema = z.enum([
  'local-mock',
  'local-codex-cli',
  'local-claude-cli',
  'local-opencode-cli',
  'local-gemini-cli'
]);

export const agentRuntimeStatusSchema = z.enum(['online', 'offline', 'disabled']);
export const agentTaskStatusSchema = z.enum(['pending', 'claimed', 'running', 'completed', 'failed', 'cancelled']);
export const agentRunStatusSchema = z.enum(['running', 'completed', 'failed', 'cancelled']);
export const agentEventLevelSchema = z.enum(['info', 'warning', 'error']);

export const registerAgentRuntimeInputSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  provider: agentRuntimeProviderSchema,
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(20)
});

export const heartbeatAgentRuntimeInputSchema = z.object({
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(20).optional()
});

export const createAgentTaskInputSchema = z.object({
  workspaceId: z.string().min(1),
  projectId: z.string().min(1).optional(),
  kind: z.enum(['mock_media_render', 'voiceover', 'render', 'media_pipeline']),
  input: z.record(z.string(), z.unknown())
});

export const claimAgentTaskInputSchema = z.object({
  capabilities: z.array(z.string().trim().min(1).max(80)).min(1).max(20).optional()
});

export const appendAgentEventInputSchema = z.object({
  runId: z.string().min(1).optional(),
  level: agentEventLevelSchema.default('info'),
  message: z.string().trim().min(1).max(2000),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const appendAgentArtifactInputSchema = z.object({
  runId: z.string().min(1).optional(),
  kind: z.enum(['audio', 'video', 'image', 'subtitle', 'report', 'mock']),
  filename: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(120),
  byteSize: z.number().int().nonnegative(),
  storageUrl: z.string().trim().url().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const completeAgentTaskInputSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('completed'),
    runId: z.string().min(1),
    result: z.record(z.string(), z.unknown()).default({})
  }),
  z.object({
    status: z.literal('failed'),
    runId: z.string().min(1),
    failureReason: z.string().trim().min(1).max(2000)
  })
]);

export type AgentRuntimeProvider = z.infer<typeof agentRuntimeProviderSchema>;
export type AgentRuntimeStatus = z.infer<typeof agentRuntimeStatusSchema>;
export type AgentTaskStatus = z.infer<typeof agentTaskStatusSchema>;
export type AgentRunStatus = z.infer<typeof agentRunStatusSchema>;
export type AgentEventLevel = z.infer<typeof agentEventLevelSchema>;
export type RegisterAgentRuntimeInput = z.infer<typeof registerAgentRuntimeInputSchema>;
export type HeartbeatAgentRuntimeInput = z.infer<typeof heartbeatAgentRuntimeInputSchema>;
export type CreateAgentTaskInput = z.infer<typeof createAgentTaskInputSchema>;
export type ClaimAgentTaskInput = z.infer<typeof claimAgentTaskInputSchema>;
export type AppendAgentEventInput = z.infer<typeof appendAgentEventInputSchema>;
export type AppendAgentArtifactInput = z.infer<typeof appendAgentArtifactInputSchema>;
export type CompleteAgentTaskInput = z.infer<typeof completeAgentTaskInputSchema>;
```

- [ ] **Step 2: Typecheck shared package**

Run:

```bash
pnpm --filter @maxsocial/shared typecheck
```

Expected: TypeScript exits successfully.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/index.ts
git commit -m "feat: add local runtime shared schemas"
```

## Task 3: Implement Runtime Service

**Files:**
- Create: `apps/api/src/local-runtime/local-runtime.service.ts`
- Modify: `apps/api/src/app.module.ts`

- [ ] **Step 1: Create service skeleton**

Create `apps/api/src/local-runtime/local-runtime.service.ts`:

```ts
import { ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type {
  AppendAgentArtifactInput,
  AppendAgentEventInput,
  ClaimAgentTaskInput,
  CompleteAgentTaskInput,
  CreateAgentTaskInput,
  HeartbeatAgentRuntimeInput,
  RegisterAgentRuntimeInput
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

function hashRuntimeToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function createRuntimeToken(): string {
  return `mrt_${randomBytes(32).toString('base64url')}`;
}

@Injectable()
export class LocalRuntimeService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}
}
```

- [ ] **Step 2: Add user-authenticated runtime registration**

Add inside `LocalRuntimeService`:

```ts
  async registerRuntime(userId: string, input: RegisterAgentRuntimeInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin']);

    const token = createRuntimeToken();
    const runtime = await this.prisma.agentRuntime.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name,
        provider: input.provider,
        status: 'online',
        capabilities: input.capabilities,
        tokenHash: hashRuntimeToken(token),
        lastHeartbeatAt: new Date()
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'agent_runtime.registered',
        entityType: 'AgentRuntime',
        entityId: runtime.id,
        metadata: { provider: input.provider, capabilities: input.capabilities }
      }
    });

    return { runtime, token };
  }
```

- [ ] **Step 3: Add runtime token lookup**

Add:

```ts
  async requireRuntime(token: string) {
    if (!token.startsWith('mrt_')) {
      throw new UnauthorizedException('Runtime token is invalid.');
    }

    const runtime = await this.prisma.agentRuntime.findUnique({
      where: { tokenHash: hashRuntimeToken(token) }
    });

    if (!runtime || runtime.disabledAt || runtime.status === 'disabled') {
      throw new UnauthorizedException('Runtime token is not active.');
    }

    return runtime;
  }
```

- [ ] **Step 4: Add heartbeat and list methods**

Add:

```ts
  async heartbeat(token: string, input: HeartbeatAgentRuntimeInput) {
    const runtime = await this.requireRuntime(token);
    return this.prisma.agentRuntime.update({
      where: { id: runtime.id },
      data: {
        status: 'online',
        lastHeartbeatAt: new Date(),
        ...(input.capabilities ? { capabilities: input.capabilities } : {})
      }
    });
  }

  async listRuntimes(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.prisma.agentRuntime.findMany({
      where: { workspaceId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }]
    });
  }
```

- [ ] **Step 5: Add task creation and listing**

Add:

```ts
  async createTask(userId: string, input: CreateAgentTaskInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);

    if (input.projectId) {
      const project = await this.prisma.contentProject.findFirst({
        where: { id: input.projectId, workspaceId: input.workspaceId },
        select: { id: true }
      });
      if (!project) {
        throw new NotFoundException('Content project not found.');
      }
    }

    const task = await this.prisma.agentTask.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        kind: input.kind,
        input: input.input
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'agent_task.created',
        entityType: 'AgentTask',
        entityId: task.id,
        metadata: { kind: input.kind, projectId: input.projectId ?? null }
      }
    });

    return task;
  }

  async listTasks(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.prisma.agentTask.findMany({
      where: { workspaceId },
      include: {
        runs: { orderBy: { startedAt: 'desc' }, take: 1 },
        events: { orderBy: { createdAt: 'desc' }, take: 5 },
        artifacts: { orderBy: { createdAt: 'desc' } }
      },
      orderBy: { createdAt: 'desc' }
    });
  }
```

- [ ] **Step 6: Add claim method**

Add:

```ts
  async claimNextTask(token: string, input: ClaimAgentTaskInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.prisma.agentTask.findFirst({
      where: {
        workspaceId: runtime.workspaceId,
        status: 'pending',
        ...(input.capabilities?.length
          ? {
              kind: {
                in: input.capabilities.includes('mock_media_render') ? ['mock_media_render'] : input.capabilities
              }
            }
          : {})
      },
      orderBy: { createdAt: 'asc' }
    });

    if (!task) {
      return { task: null, run: null };
    }

    const now = new Date();
    const claimed = await this.prisma.agentTask.update({
      where: { id: task.id },
      data: {
        status: 'running',
        runtimeId: runtime.id,
        claimedAt: now,
        startedAt: now
      }
    });

    const run = await this.prisma.agentRun.create({
      data: {
        workspaceId: runtime.workspaceId,
        taskId: task.id,
        runtimeId: runtime.id,
        status: 'running',
        startedAt: now
      }
    });

    await this.prisma.agentEvent.create({
      data: {
        workspaceId: runtime.workspaceId,
        taskId: task.id,
        runId: run.id,
        level: 'info',
        message: `Runtime ${runtime.name} claimed task ${task.id}.`,
        metadata: { runtimeId: runtime.id }
      }
    });

    return { task: claimed, run };
  }
```

- [ ] **Step 7: Add event, artifact, and complete methods**

Add:

```ts
  async appendEvent(token: string, taskId: string, input: AppendAgentEventInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    return this.prisma.agentEvent.create({
      data: {
        workspaceId: runtime.workspaceId,
        taskId: task.id,
        runId: input.runId,
        level: input.level,
        message: input.message,
        metadata: input.metadata
      }
    });
  }

  async appendArtifact(token: string, taskId: string, input: AppendAgentArtifactInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    return this.prisma.agentArtifact.create({
      data: {
        workspaceId: runtime.workspaceId,
        taskId: task.id,
        runId: input.runId,
        kind: input.kind,
        filename: input.filename,
        contentType: input.contentType,
        byteSize: input.byteSize,
        storageUrl: input.storageUrl,
        metadata: input.metadata
      }
    });
  }

  async completeTask(token: string, taskId: string, input: CompleteAgentTaskInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const now = new Date();

    await this.prisma.agentRun.update({
      where: { id: input.runId },
      data: {
        status: input.status,
        completedAt: now,
        failureReason: input.status === 'failed' ? input.failureReason : null
      }
    });

    return this.prisma.agentTask.update({
      where: { id: task.id },
      data: {
        status: input.status,
        completedAt: now,
        result: input.status === 'completed' ? input.result : undefined,
        failureReason: input.status === 'failed' ? input.failureReason : null
      },
      include: { artifacts: true, events: true, runs: true }
    });
  }

  private async requireRuntimeTask(runtimeId: string, workspaceId: string, taskId: string) {
    const task = await this.prisma.agentTask.findFirst({
      where: { id: taskId, workspaceId, runtimeId }
    });
    if (!task) {
      throw new ForbiddenException('Runtime cannot access this task.');
    }
    return task;
  }
```

- [ ] **Step 8: Register service in app module**

Modify `apps/api/src/app.module.ts`:

```ts
import { LocalRuntimeController } from './local-runtime/local-runtime.controller.js';
import { LocalRuntimeService } from './local-runtime/local-runtime.service.js';
```

Add `LocalRuntimeController` to `controllers` and `LocalRuntimeService` to `providers`.

- [ ] **Step 9: Typecheck API**

Run:

```bash
pnpm --filter @maxsocial/api typecheck
```

Expected: TypeScript exits successfully. If Prisma types are missing, rerun `pnpm db:generate`.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/local-runtime/local-runtime.service.ts apps/api/src/app.module.ts
git commit -m "feat: add local runtime service"
```

## Task 4: Add Runtime Controller

**Files:**
- Create: `apps/api/src/local-runtime/local-runtime.controller.ts`

- [ ] **Step 1: Create controller**

Create:

```ts
import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  appendAgentArtifactInputSchema,
  appendAgentEventInputSchema,
  claimAgentTaskInputSchema,
  completeAgentTaskInputSchema,
  createAgentTaskInputSchema,
  heartbeatAgentRuntimeInputSchema,
  registerAgentRuntimeInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { LocalRuntimeService } from './local-runtime.service.js';

function requireRuntimeToken(request: Request): string {
  const authorization = request.header('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    return '';
  }
  return authorization.slice('Bearer '.length);
}

@Controller()
export class LocalRuntimeController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(LocalRuntimeService) private readonly localRuntimeService: LocalRuntimeService
  ) {}

  @Post('agent-runtimes')
  async registerRuntime(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.registerRuntime(
      session.userId,
      parseBody(registerAgentRuntimeInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-runtimes')
  async listRuntimes(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listRuntimes(session.userId, workspaceId);
  }

  @Post('agent-tasks')
  async createTask(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createTask(
      session.userId,
      parseBody(createAgentTaskInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-tasks')
  async listTasks(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listTasks(session.userId, workspaceId);
  }

  @Post('runtime/heartbeat')
  async heartbeat(@Req() request: Request, @Body() body: unknown) {
    return this.localRuntimeService.heartbeat(
      requireRuntimeToken(request),
      parseBody(heartbeatAgentRuntimeInputSchema, body)
    );
  }

  @Post('runtime/tasks/claim')
  async claimTask(@Req() request: Request, @Body() body: unknown) {
    return this.localRuntimeService.claimNextTask(
      requireRuntimeToken(request),
      parseBody(claimAgentTaskInputSchema, body)
    );
  }

  @Post('runtime/tasks/:taskId/events')
  async appendEvent(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.appendEvent(
      requireRuntimeToken(request),
      taskId,
      parseBody(appendAgentEventInputSchema, body)
    );
  }

  @Post('runtime/tasks/:taskId/artifacts')
  async appendArtifact(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.appendArtifact(
      requireRuntimeToken(request),
      taskId,
      parseBody(appendAgentArtifactInputSchema, body)
    );
  }

  @Post('runtime/tasks/:taskId/complete')
  async completeTask(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.completeTask(
      requireRuntimeToken(request),
      taskId,
      parseBody(completeAgentTaskInputSchema, body)
    );
  }
}
```

- [ ] **Step 2: Typecheck API**

Run:

```bash
pnpm --filter @maxsocial/api typecheck
```

Expected: TypeScript exits successfully.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/local-runtime/local-runtime.controller.ts apps/api/src/app.module.ts
git commit -m "feat: expose local runtime API"
```

## Task 5: Add Smoke Test And Script

**Files:**
- Create: `scripts/smoke-local-runtime.mjs`
- Modify: `package.json`

- [ ] **Step 1: Create smoke script**

Create `scripts/smoke-local-runtime.mjs`:

```js
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }

  return body;
}

async function register() {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Local Runtime Smoke',
      email: `local-runtime-${id}@example.com`,
      password,
      workspaceName: 'Local Runtime Workspace'
    })
  });
}

const owner = await register();
const ownerHeaders = { authorization: `Bearer ${owner.token}` };

const runtimeRegistration = await request('/agent-runtimes', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    name: 'Smoke Local Runtime',
    provider: 'local-mock',
    capabilities: ['mock_media_render']
  })
});

if (!runtimeRegistration.token?.startsWith('mrt_')) {
  throw new Error('runtime registration did not return a runtime token');
}

console.log('registered local runtime');

const runtimeHeaders = { authorization: `Bearer ${runtimeRegistration.token}` };

const heartbeat = await request('/runtime/heartbeat', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (heartbeat.status !== 'online') {
  throw new Error('runtime heartbeat did not mark runtime online');
}

console.log('runtime heartbeat accepted');

const task = await request('/agent-tasks', {
  method: 'POST',
  headers: ownerHeaders,
  body: JSON.stringify({
    workspaceId: owner.workspaceId,
    kind: 'mock_media_render',
    input: {
      brief: 'Create a mock vertical short asset for smoke testing.',
      expectedOutput: 'mock-report.json'
    }
  })
});

if (task.status !== 'pending') {
  throw new Error('created task was not pending');
}

console.log('created mock media task');

const claim = await request('/runtime/tasks/claim', {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({ capabilities: ['mock_media_render'] })
});

if (claim.task?.id !== task.id || !claim.run?.id) {
  throw new Error('runtime did not claim the expected task');
}

console.log('runtime claimed task');

await request(`/runtime/tasks/${task.id}/events`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    level: 'info',
    message: 'Mock executor rendered metadata.',
    metadata: { step: 'mock-render' }
  })
});

console.log('runtime appended event');

const artifact = await request(`/runtime/tasks/${task.id}/artifacts`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    kind: 'mock',
    filename: 'mock-report.json',
    contentType: 'application/json',
    byteSize: 42,
    metadata: { renderer: 'local-mock' }
  })
});

if (artifact.filename !== 'mock-report.json') {
  throw new Error('artifact metadata was not recorded');
}

console.log('runtime appended artifact');

const completed = await request(`/runtime/tasks/${task.id}/complete`, {
  method: 'POST',
  headers: runtimeHeaders,
  body: JSON.stringify({
    runId: claim.run.id,
    status: 'completed',
    result: {
      summary: 'Mock render complete.',
      artifacts: [artifact.id]
    }
  })
});

if (completed.status !== 'completed' || completed.artifacts.length !== 1) {
  throw new Error('completed task did not include artifact');
}

console.log('runtime completed task');

const tasks = await request(`/workspaces/${owner.workspaceId}/agent-tasks`, {
  headers: ownerHeaders
});

if (!tasks.some((item) => item.id === task.id && item.status === 'completed')) {
  throw new Error('workspace task list did not expose completed runtime task');
}

console.log('workspace task list includes completed task');
console.log('\nLocal runtime smoke passed.');
```

- [ ] **Step 2: Add package script**

In `package.json`, add near other smoke scripts:

```json
"smoke:local-runtime": "node scripts/smoke-local-runtime.mjs",
```

- [ ] **Step 3: Run smoke with API started**

Run:

```bash
pnpm smoke:local-runtime
```

Expected:

```text
registered local runtime
runtime heartbeat accepted
created mock media task
runtime claimed task
runtime appended event
runtime appended artifact
runtime completed task
workspace task list includes completed task

Local runtime smoke passed.
```

- [ ] **Step 4: Commit**

```bash
git add scripts/smoke-local-runtime.mjs package.json
git commit -m "test: add local runtime smoke"
```

## Task 6: Document Slice Status

**Files:**
- Modify: `docs/01-architecture/local-runtime-plan.md`

- [ ] **Step 1: Add status note**

After the "First Implementation Slice" section, add:

```markdown
### Foundation Slice Status

The first implementation slice adds the server-side runtime control plane:

- local runtime registration
- runtime heartbeat
- task creation
- pull-based claim
- event append
- artifact metadata append
- task completion

This slice intentionally uses a mock executor contract. Doubao Voice,
HyperFrames, OpenMontage, local secret storage, and a packaged `maxsocial`
runtime CLI remain follow-up slices.
```

- [ ] **Step 2: Commit**

```bash
git add docs/01-architecture/local-runtime-plan.md
git commit -m "docs: record local runtime foundation status"
```

## Final Verification

- [ ] **Run Prisma generation**

```bash
pnpm db:generate
```

Expected: success.

- [ ] **Run typecheck**

```bash
pnpm typecheck
```

Expected: success.

- [ ] **Run focused smoke**

Start API and DB, then run:

```bash
pnpm smoke:local-runtime
```

Expected: success.

- [ ] **Run baseline smoke if services are already running**

```bash
pnpm smoke:baseline
```

Expected: success. If services are not running, do not start them without first checking ports with `pnpm ports`.

## Known Follow-Up Slices

1. Local runtime CLI package and daemon process.
2. Runtime task-scoped auth token instead of broad runtime token for task helper calls.
3. Local credential reference and runtime public-key registration.
4. Doubao Voice local adapter.
5. HyperFrames local render adapter.
6. OpenMontage pipeline provider.
7. Web runtime status and media job progress UI.
