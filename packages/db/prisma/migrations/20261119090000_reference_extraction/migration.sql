-- CreateTable
CREATE TABLE "ReferenceExtraction" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceVersionId" TEXT NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "skillVersionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'analyzing',
    "generation" INTEGER NOT NULL DEFAULT 0,
    "taskId" TEXT,
    "proposal" JSONB,
    "proposalDigest" TEXT,
    "approvedDigest" TEXT,
    "approvedBy" TEXT,
    "selectedIds" JSONB,
    "result" JSONB,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceExtraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisualAsset" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisualAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisualAssetVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "extractionId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "files" JSONB NOT NULL,
    "qa" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisualAssetVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReferenceExtraction_workspaceId_createdAt_idx" ON "ReferenceExtraction"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "ReferenceExtraction_workspaceId_projectId_idx" ON "ReferenceExtraction"("workspaceId", "projectId");

-- CreateIndex
CREATE INDEX "VisualAsset_workspaceId_kind_active_idx" ON "VisualAsset"("workspaceId", "kind", "active");

-- CreateIndex
CREATE INDEX "VisualAssetVersion_workspaceId_assetId_idx" ON "VisualAssetVersion"("workspaceId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "VisualAssetVersion_extractionId_itemId_key" ON "VisualAssetVersion"("extractionId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "VisualAssetVersion_assetId_version_key" ON "VisualAssetVersion"("assetId", "version");

-- AddForeignKey
ALTER TABLE "ReferenceExtraction" ADD CONSTRAINT "ReferenceExtraction_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceExtraction" ADD CONSTRAINT "ReferenceExtraction_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceExtraction" ADD CONSTRAINT "ReferenceExtraction_sourceVersionId_fkey" FOREIGN KEY ("sourceVersionId") REFERENCES "FileVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisualAsset" ADD CONSTRAINT "VisualAsset_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisualAssetVersion" ADD CONSTRAINT "VisualAssetVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisualAssetVersion" ADD CONSTRAINT "VisualAssetVersion_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "VisualAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisualAssetVersion" ADD CONSTRAINT "VisualAssetVersion_extractionId_fkey" FOREIGN KEY ("extractionId") REFERENCES "ReferenceExtraction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

