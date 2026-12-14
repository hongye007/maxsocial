CREATE TYPE "NotificationDeliveryProviderSecretStatus" AS ENUM (
  'not_configured',
  'configured',
  'rotation_required'
);

CREATE TABLE "NotificationDeliveryProviderSetting" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "dryRun" BOOLEAN NOT NULL DEFAULT true,
  "secretStatus" "NotificationDeliveryProviderSecretStatus" NOT NULL DEFAULT 'not_configured',
  "secretLabel" TEXT,
  "secretLastUpdatedAt" TIMESTAMP(3),
  "fromEmail" TEXT,
  "replyToEmail" TEXT,
  "lastTestStatus" "NotificationDeliveryStatus",
  "lastTestAt" TIMESTAMP(3),
  "lastTestMessage" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NotificationDeliveryProviderSetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationDeliveryProviderSetting_workspaceId_provider_key"
  ON "NotificationDeliveryProviderSetting"("workspaceId", "provider");

CREATE INDEX "NotificationDeliveryProviderSetting_workspaceId_enabled_idx"
  ON "NotificationDeliveryProviderSetting"("workspaceId", "enabled");

CREATE INDEX "NotificationDeliveryProviderSetting_workspaceId_secretStatus_idx"
  ON "NotificationDeliveryProviderSetting"("workspaceId", "secretStatus");

ALTER TABLE "NotificationDeliveryProviderSetting"
  ADD CONSTRAINT "NotificationDeliveryProviderSetting_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
