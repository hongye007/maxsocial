-- CreateTable
CREATE TABLE "ProductionDefault" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "seriesId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "recipeId" TEXT NOT NULL,
    "recipeVersion" TEXT NOT NULL,
    "targetPlatforms" "ChannelPlatform"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionDefault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionBatch" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "seriesId" TEXT,
    "requestKey" TEXT NOT NULL,
    "requestDigest" TEXT NOT NULL,
    "defaultsSnapshot" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionBatchItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "inputSnapshot" JSONB NOT NULL,

    CONSTRAINT "ProductionBatchItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductionDefault_seriesId_key" ON "ProductionDefault"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionDefault_workspaceId_scopeKey_key" ON "ProductionDefault"("workspaceId", "scopeKey");

-- CreateIndex
CREATE INDEX "ProductionBatch_workspaceId_createdAt_idx" ON "ProductionBatch"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBatch_workspaceId_requestKey_key" ON "ProductionBatch"("workspaceId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBatchItem_taskId_key" ON "ProductionBatchItem"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionBatchItem_batchId_projectId_key" ON "ProductionBatchItem"("batchId", "projectId");

-- AddForeignKey
ALTER TABLE "ProductionDefault" ADD CONSTRAINT "ProductionDefault_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionDefault" ADD CONSTRAINT "ProductionDefault_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ContentSeries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBatch" ADD CONSTRAINT "ProductionBatch_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBatch" ADD CONSTRAINT "ProductionBatch_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ContentSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBatchItem" ADD CONSTRAINT "ProductionBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProductionBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBatchItem" ADD CONSTRAINT "ProductionBatchItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionBatchItem" ADD CONSTRAINT "ProductionBatchItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
