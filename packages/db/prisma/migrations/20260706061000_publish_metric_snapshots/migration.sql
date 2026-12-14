CREATE TABLE "PublishMetricSnapshot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "publishJobId" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "engagements" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "comments" INTEGER NOT NULL DEFAULT 0,
    "saves" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "note" TEXT,
    "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublishMetricSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PublishMetricSnapshot_workspaceId_snapshotAt_idx" ON "PublishMetricSnapshot"("workspaceId", "snapshotAt");
CREATE INDEX "PublishMetricSnapshot_publishJobId_snapshotAt_idx" ON "PublishMetricSnapshot"("publishJobId", "snapshotAt");

ALTER TABLE "PublishMetricSnapshot" ADD CONSTRAINT "PublishMetricSnapshot_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PublishMetricSnapshot" ADD CONSTRAINT "PublishMetricSnapshot_publishJobId_fkey" FOREIGN KEY ("publishJobId") REFERENCES "PublishJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
