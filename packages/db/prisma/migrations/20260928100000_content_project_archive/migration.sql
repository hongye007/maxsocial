ALTER TYPE "ContentProjectStatus" ADD VALUE IF NOT EXISTS 'archived';

ALTER TABLE "ContentProject"
ADD COLUMN "archivedAt" TIMESTAMP(3),
ADD COLUMN "archiveReason" TEXT,
ADD COLUMN "archivePreviousStatus" TEXT;

ALTER TABLE "PublishPackage"
ADD COLUMN "archivedAt" TIMESTAMP(3),
ADD COLUMN "archiveReason" TEXT,
ADD COLUMN "archivePreviousStatus" TEXT;

CREATE INDEX "ContentProject_workspaceId_archivedAt_idx" ON "ContentProject"("workspaceId", "archivedAt");
CREATE INDEX "PublishPackage_workspaceId_archivedAt_idx" ON "PublishPackage"("workspaceId", "archivedAt");
