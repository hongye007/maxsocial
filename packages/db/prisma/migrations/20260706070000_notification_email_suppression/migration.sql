ALTER TABLE "NotificationPreference"
ADD COLUMN "emailSuppressedAt" TIMESTAMP(3),
ADD COLUMN "emailSuppressionReason" TEXT,
ADD COLUMN "emailSuppressionSource" TEXT,
ADD COLUMN "emailSuppressionDeliveryId" TEXT;

CREATE INDEX "NotificationPreference_workspaceId_emailSuppressedAt_idx"
ON "NotificationPreference"("workspaceId", "emailSuppressedAt");
