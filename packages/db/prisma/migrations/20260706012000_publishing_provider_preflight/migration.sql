CREATE TYPE "PublishingProviderPreflightStatus" AS ENUM (
  'ready',
  'manual_only',
  'reconnect_required',
  'disabled',
  'package_not_ready',
  'unsupported'
);

CREATE TABLE "PublishingProviderPreflight" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "publishJobId" TEXT NOT NULL,
  "channelId" TEXT,
  "platform" "ChannelPlatform",
  "adapter" TEXT NOT NULL,
  "status" "PublishingProviderPreflightStatus" NOT NULL,
  "tokenRefreshReady" BOOLEAN NOT NULL DEFAULT false,
  "externalDeliveryReady" BOOLEAN NOT NULL DEFAULT false,
  "payloadReady" BOOLEAN NOT NULL DEFAULT false,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "message" TEXT NOT NULL,
  "checks" JSONB NOT NULL,
  "runbook" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PublishingProviderPreflight_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PublishingProviderPreflight_workspaceId_createdAt_idx"
  ON "PublishingProviderPreflight"("workspaceId", "createdAt");

CREATE INDEX "PublishingProviderPreflight_workspaceId_status_idx"
  ON "PublishingProviderPreflight"("workspaceId", "status");

CREATE INDEX "PublishingProviderPreflight_publishJobId_createdAt_idx"
  ON "PublishingProviderPreflight"("publishJobId", "createdAt");

ALTER TABLE "PublishingProviderPreflight"
  ADD CONSTRAINT "PublishingProviderPreflight_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PublishingProviderPreflight"
  ADD CONSTRAINT "PublishingProviderPreflight_publishJobId_fkey"
  FOREIGN KEY ("publishJobId") REFERENCES "PublishJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PublishingProviderPreflight"
  ADD CONSTRAINT "PublishingProviderPreflight_channelId_fkey"
  FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
