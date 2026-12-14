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
