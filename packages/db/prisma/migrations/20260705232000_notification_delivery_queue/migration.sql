CREATE TYPE "NotificationDeliveryChannel" AS ENUM ('email', 'weekly_digest');

CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('pending', 'delivered', 'skipped', 'failed');

CREATE TABLE "NotificationDeliveryJob" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "notificationId" TEXT,
  "channel" "NotificationDeliveryChannel" NOT NULL,
  "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'pending',
  "eventType" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'noop',
  "idempotencyKey" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "scheduledFor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "NotificationDeliveryJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "NotificationDeliveryJob_idempotencyKey_key"
  ON "NotificationDeliveryJob"("idempotencyKey");

CREATE INDEX "NotificationDeliveryJob_workspaceId_status_scheduledFor_idx"
  ON "NotificationDeliveryJob"("workspaceId", "status", "scheduledFor");

CREATE INDEX "NotificationDeliveryJob_workspaceId_channel_status_idx"
  ON "NotificationDeliveryJob"("workspaceId", "channel", "status");

CREATE INDEX "NotificationDeliveryJob_userId_status_scheduledFor_idx"
  ON "NotificationDeliveryJob"("userId", "status", "scheduledFor");

ALTER TABLE "NotificationDeliveryJob"
  ADD CONSTRAINT "NotificationDeliveryJob_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationDeliveryJob"
  ADD CONSTRAINT "NotificationDeliveryJob_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NotificationDeliveryJob"
  ADD CONSTRAINT "NotificationDeliveryJob_notificationId_fkey"
  FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
