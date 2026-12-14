-- 定稿 and revision request fields on ContentProject
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "finalizedAt" TIMESTAMP(3);
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "finalizedVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "finalizedVideoVersionId" TEXT;
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "finalizedRevisionId" TEXT;
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "revisionRequestedAt" TIMESTAMP(3);
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "revisionRequestNote" TEXT;
ALTER TABLE "ContentProject" ADD COLUMN IF NOT EXISTS "revisionRequestSource" JSONB;

-- Toolbox jobs table (replaces SystemSetting key character_swap.jobs)
CREATE TABLE IF NOT EXISTS "ToolJob" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "stage" TEXT,
    "parentJobId" TEXT,
    "projectId" TEXT,
    "promotedProjectId" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ToolJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ToolJob_workspaceId_createdAt_idx" ON "ToolJob"("workspaceId", "createdAt");
CREATE INDEX IF NOT EXISTS "ToolJob_workspaceId_status_idx" ON "ToolJob"("workspaceId", "status");
CREATE INDEX IF NOT EXISTS "ToolJob_parentJobId_idx" ON "ToolJob"("parentJobId");
DO $$ BEGIN
  ALTER TABLE "ToolJob" ADD CONSTRAINT "ToolJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
