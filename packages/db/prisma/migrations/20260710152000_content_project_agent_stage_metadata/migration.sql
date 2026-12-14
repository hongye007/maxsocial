-- Persist first-class work ownership and product stage metadata.
ALTER TABLE "ContentProject"
ADD COLUMN "agentProfileId" TEXT,
ADD COLUMN "agentMode" TEXT,
ADD COLUMN "currentStage" TEXT,
ADD COLUMN "stageMetadata" JSONB;

CREATE INDEX "ContentProject_workspaceId_agentProfileId_idx" ON "ContentProject"("workspaceId", "agentProfileId");
CREATE INDEX "ContentProject_workspaceId_currentStage_idx" ON "ContentProject"("workspaceId", "currentStage");
