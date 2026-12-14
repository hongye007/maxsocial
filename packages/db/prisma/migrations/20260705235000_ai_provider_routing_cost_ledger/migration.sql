CREATE TABLE "AIProviderRoute" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "capability" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "priority" INTEGER NOT NULL DEFAULT 100,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "AIProviderRoute_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AICostLedgerEntry" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "taskRunId" TEXT NOT NULL,
  "providerId" TEXT,
  "capability" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "amount" DECIMAL(10, 4) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "unit" TEXT NOT NULL DEFAULT 'run',
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "source" TEXT NOT NULL DEFAULT 'task_run',
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AICostLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AIProviderRoute_workspaceId_capability_key"
  ON "AIProviderRoute"("workspaceId", "capability");

CREATE INDEX "AIProviderRoute_workspaceId_enabled_idx"
  ON "AIProviderRoute"("workspaceId", "enabled");

CREATE INDEX "AIProviderRoute_providerId_capability_idx"
  ON "AIProviderRoute"("providerId", "capability");

CREATE UNIQUE INDEX "AICostLedgerEntry_taskRunId_key"
  ON "AICostLedgerEntry"("taskRunId");

CREATE INDEX "AICostLedgerEntry_workspaceId_createdAt_idx"
  ON "AICostLedgerEntry"("workspaceId", "createdAt");

CREATE INDEX "AICostLedgerEntry_workspaceId_providerId_idx"
  ON "AICostLedgerEntry"("workspaceId", "providerId");

ALTER TABLE "AIProviderRoute"
  ADD CONSTRAINT "AIProviderRoute_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AIProviderRoute"
  ADD CONSTRAINT "AIProviderRoute_providerId_fkey"
  FOREIGN KEY ("providerId") REFERENCES "AIProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AICostLedgerEntry"
  ADD CONSTRAINT "AICostLedgerEntry_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AICostLedgerEntry"
  ADD CONSTRAINT "AICostLedgerEntry_taskRunId_fkey"
  FOREIGN KEY ("taskRunId") REFERENCES "AITaskRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AICostLedgerEntry"
  ADD CONSTRAINT "AICostLedgerEntry_providerId_fkey"
  FOREIGN KEY ("providerId") REFERENCES "AIProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
