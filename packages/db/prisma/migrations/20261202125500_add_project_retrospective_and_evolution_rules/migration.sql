-- CreateTable
CREATE TABLE IF NOT EXISTS "ProjectRetrospective" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'completed',
    "verdict" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "dimensions" JSONB NOT NULL,
    "proposals" JSONB NOT NULL,
    "evidenceSnapshot" JSONB NOT NULL,
    "analyzerMode" TEXT NOT NULL DEFAULT 'rules_only',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRetrospective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkspaceEvolutionRule" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sourceRetrospectiveId" TEXT,
    "sourceProposalId" TEXT,
    "category" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'all',
    "title" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "appliedCount" INTEGER NOT NULL DEFAULT 0,
    "adoptedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceEvolutionRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectRetrospective_workspaceId_projectId_createdAt_idx" ON "ProjectRetrospective"("workspaceId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProjectRetrospective_workspaceId_taskId_trigger_idx" ON "ProjectRetrospective"("workspaceId", "taskId", "trigger");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkspaceEvolutionRule_workspaceId_status_category_idx" ON "WorkspaceEvolutionRule"("workspaceId", "status", "category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkspaceEvolutionRule_workspaceId_sourceRetrospectiveId_so_idx" ON "WorkspaceEvolutionRule"("workspaceId", "sourceRetrospectiveId", "sourceProposalId");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProjectRetrospective_workspaceId_fkey') THEN
    ALTER TABLE "ProjectRetrospective" ADD CONSTRAINT "ProjectRetrospective_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ProjectRetrospective_projectId_fkey') THEN
    ALTER TABLE "ProjectRetrospective" ADD CONSTRAINT "ProjectRetrospective_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkspaceEvolutionRule_workspaceId_fkey') THEN
    ALTER TABLE "WorkspaceEvolutionRule" ADD CONSTRAINT "WorkspaceEvolutionRule_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
