-- runtime asset import
CREATE TABLE "Asset" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "projectId" TEXT,
  "agentTaskId" TEXT,
  "agentArtifactId" TEXT,
  "source" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "storageMode" TEXT NOT NULL,
  "storageUrl" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Asset_workspaceId_agentArtifactId_key" ON "Asset"("workspaceId", "agentArtifactId");
CREATE INDEX "Asset_workspaceId_projectId_createdAt_idx" ON "Asset"("workspaceId", "projectId", "createdAt");
CREATE INDEX "Asset_workspaceId_source_createdAt_idx" ON "Asset"("workspaceId", "source", "createdAt");

ALTER TABLE "Asset" ADD CONSTRAINT "Asset_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_agentTaskId_fkey" FOREIGN KEY ("agentTaskId") REFERENCES "AgentTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_agentArtifactId_fkey" FOREIGN KEY ("agentArtifactId") REFERENCES "AgentArtifact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
