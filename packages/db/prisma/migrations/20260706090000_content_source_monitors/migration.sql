CREATE TYPE "ContentSourceMonitorKind" AS ENUM ('url', 'keyword', 'rss');

CREATE TYPE "ContentSourceMonitorStatus" AS ENUM ('enabled', 'paused');

CREATE TABLE "ContentSourceMonitor" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "ContentSourceMonitorKind" NOT NULL,
  "status" "ContentSourceMonitorStatus" NOT NULL DEFAULT 'enabled',
  "sourceUrl" TEXT,
  "query" TEXT,
  "platform" "ChannelPlatform",
  "lastRunAt" TIMESTAMP(3),
  "lastRunStatus" TEXT,
  "lastRunMessage" TEXT,
  "lastInspirationItemId" TEXT,
  "runCount" INTEGER NOT NULL DEFAULT 0,
  "settings" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentSourceMonitor_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContentSourceMonitor_workspaceId_status_idx" ON "ContentSourceMonitor"("workspaceId", "status");
CREATE INDEX "ContentSourceMonitor_workspaceId_updatedAt_idx" ON "ContentSourceMonitor"("workspaceId", "updatedAt");

ALTER TABLE "ContentSourceMonitor"
  ADD CONSTRAINT "ContentSourceMonitor_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
