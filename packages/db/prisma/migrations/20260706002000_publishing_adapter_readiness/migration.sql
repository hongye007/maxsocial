CREATE TYPE "PublishingAdapterCheckStatus" AS ENUM (
  'ready',
  'manual_only',
  'reconnect_required',
  'disabled',
  'unsupported'
);

CREATE TABLE "PublishingAdapterCheck" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "channelId" TEXT,
  "platform" "ChannelPlatform" NOT NULL,
  "adapter" TEXT NOT NULL,
  "status" "PublishingAdapterCheckStatus" NOT NULL,
  "tokenRefreshReady" BOOLEAN NOT NULL DEFAULT false,
  "externalDeliveryReady" BOOLEAN NOT NULL DEFAULT false,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "message" TEXT NOT NULL,
  "checks" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PublishingAdapterCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PublishingAdapterCheck_workspaceId_createdAt_idx"
  ON "PublishingAdapterCheck"("workspaceId", "createdAt");

CREATE INDEX "PublishingAdapterCheck_workspaceId_status_idx"
  ON "PublishingAdapterCheck"("workspaceId", "status");

CREATE INDEX "PublishingAdapterCheck_channelId_createdAt_idx"
  ON "PublishingAdapterCheck"("channelId", "createdAt");

ALTER TABLE "PublishingAdapterCheck"
  ADD CONSTRAINT "PublishingAdapterCheck_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PublishingAdapterCheck"
  ADD CONSTRAINT "PublishingAdapterCheck_channelId_fkey"
  FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
