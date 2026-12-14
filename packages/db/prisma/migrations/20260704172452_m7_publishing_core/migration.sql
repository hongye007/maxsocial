-- CreateEnum
CREATE TYPE "ContentValidationStatus" AS ENUM ('passed', 'warning', 'blocked');

-- CreateEnum
CREATE TYPE "PublishPackageStatus" AS ENUM ('draft', 'ready', 'archived');

-- CreateEnum
CREATE TYPE "PublishJobStatus" AS ENUM ('scheduled', 'publishing', 'published', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('unread', 'read');

-- CreateTable
CREATE TABLE "ContentValidation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "platform" "ChannelPlatform" NOT NULL,
    "status" "ContentValidationStatus" NOT NULL,
    "checklist" JSONB NOT NULL,
    "issues" JSONB,
    "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentValidation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublishPackage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "PublishPackageStatus" NOT NULL DEFAULT 'ready',
    "summary" TEXT,
    "packageItems" JSONB NOT NULL,
    "checklist" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublishPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublishJob" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "publishPackageId" TEXT NOT NULL,
    "channelId" TEXT,
    "status" "PublishJobStatus" NOT NULL DEFAULT 'scheduled',
    "provider" TEXT NOT NULL DEFAULT 'manual_package',
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "failureReason" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublishJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT,
    "status" "NotificationStatus" NOT NULL DEFAULT 'unread',
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentValidation_workspaceId_variantId_idx" ON "ContentValidation"("workspaceId", "variantId");

-- CreateIndex
CREATE INDEX "ContentValidation_workspaceId_status_idx" ON "ContentValidation"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "PublishPackage_workspaceId_status_idx" ON "PublishPackage"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "PublishPackage_workspaceId_createdAt_idx" ON "PublishPackage"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "PublishJob_workspaceId_status_idx" ON "PublishJob"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "PublishJob_workspaceId_scheduledFor_idx" ON "PublishJob"("workspaceId", "scheduledFor");

-- CreateIndex
CREATE INDEX "Notification_workspaceId_createdAt_idx" ON "Notification"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_status_idx" ON "Notification"("userId", "status");

-- AddForeignKey
ALTER TABLE "ContentValidation" ADD CONSTRAINT "ContentValidation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentValidation" ADD CONSTRAINT "ContentValidation_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ContentVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishPackage" ADD CONSTRAINT "PublishPackage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishPackage" ADD CONSTRAINT "PublishPackage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishJob" ADD CONSTRAINT "PublishJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishJob" ADD CONSTRAINT "PublishJob_publishPackageId_fkey" FOREIGN KEY ("publishPackageId") REFERENCES "PublishPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishJob" ADD CONSTRAINT "PublishJob_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
