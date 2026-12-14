ALTER TABLE "InspirationItem" ADD COLUMN "archivedAt" TIMESTAMP(3);
CREATE INDEX "InspirationItem_workspaceId_archivedAt_idx" ON "InspirationItem"("workspaceId", "archivedAt");
