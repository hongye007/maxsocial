ALTER TYPE "ChannelPlatform" ADD VALUE IF NOT EXISTS 'custom';

ALTER TABLE "ExternalPublishAsset"
  ADD COLUMN IF NOT EXISTS "cloudStorageKey" TEXT,
  ADD COLUMN IF NOT EXISTS "cloudSyncedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "CustomChannelDefinition" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "channelId" TEXT,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "deliveryProtocol" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "formatSpec" JSONB NOT NULL,
  "deliveryConfig" JSONB NOT NULL,
  "secretEncrypted" TEXT,
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomChannelDefinition_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomChannelDefinition_workspaceId_slug_key"
  ON "CustomChannelDefinition"("workspaceId", "slug");
CREATE INDEX IF NOT EXISTS "CustomChannelDefinition_workspaceId_status_idx"
  ON "CustomChannelDefinition"("workspaceId", "status");

CREATE TABLE IF NOT EXISTS "PublishCloudSnapshot" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "bucket" TEXT NOT NULL,
  "snapshotKey" TEXT NOT NULL,
  "manifestSha256" TEXT NOT NULL,
  "packageCount" INTEGER NOT NULL DEFAULT 0,
  "jobCount" INTEGER NOT NULL DEFAULT 0,
  "assetCount" INTEGER NOT NULL DEFAULT 0,
  "customChannelCount" INTEGER NOT NULL DEFAULT 0,
  "totalBytes" INTEGER NOT NULL DEFAULT 0,
  "actorUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PublishCloudSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PublishCloudSnapshot_workspaceId_createdAt_idx"
  ON "PublishCloudSnapshot"("workspaceId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "CustomChannelDefinition"
    ADD CONSTRAINT "CustomChannelDefinition_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "PublishCloudSnapshot"
    ADD CONSTRAINT "PublishCloudSnapshot_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
