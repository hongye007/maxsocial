-- CreateEnum
CREATE TYPE "ChannelPlatform" AS ENUM ('telegram', 'youtube', 'xiaohongshu', 'douyin', 'wechat_official', 'bilibili', 'x');

-- CreateEnum
CREATE TYPE "ChannelConnectionMode" AS ENUM ('oauth', 'api_key', 'manual');

-- CreateEnum
CREATE TYPE "ChannelAuthStatus" AS ENUM ('connected', 'manual', 'reconnect_required', 'disabled');

-- CreateEnum
CREATE TYPE "ChannelPublishingMode" AS ENUM ('automatic', 'manual_package');

-- CreateEnum
CREATE TYPE "VirtualTeamRoleKind" AS ENUM ('chief_editor', 'copywriter', 'visual_planner', 'compliance_reviewer', 'operations_planner', 'data_analyst');

-- CreateTable
CREATE TABLE "Channel" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "platform" "ChannelPlatform" NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountHandle" TEXT,
    "connectionMode" "ChannelConnectionMode" NOT NULL,
    "authStatus" "ChannelAuthStatus" NOT NULL,
    "publishingMode" "ChannelPublishingMode" NOT NULL,
    "capabilities" JSONB NOT NULL,
    "settings" JSONB,
    "lastPublishAt" TIMESTAMP(3),
    "issue" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Channel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelCredential" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "redactedLabel" TEXT,
    "expiresAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualTeam" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "styleGuide" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VirtualTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualTeamRole" (
    "id" TEXT NOT NULL,
    "virtualTeamId" TEXT NOT NULL,
    "role" "VirtualTeamRoleKind" NOT NULL,
    "name" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VirtualTeamRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Channel_workspaceId_platform_idx" ON "Channel"("workspaceId", "platform");

-- CreateIndex
CREATE INDEX "Channel_workspaceId_authStatus_idx" ON "Channel"("workspaceId", "authStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelCredential_channelId_key" ON "ChannelCredential"("channelId");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualTeam_channelId_key" ON "VirtualTeam"("channelId");

-- CreateIndex
CREATE INDEX "VirtualTeam_workspaceId_idx" ON "VirtualTeam"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualTeamRole_virtualTeamId_role_key" ON "VirtualTeamRole"("virtualTeamId", "role");

-- AddForeignKey
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChannelCredential" ADD CONSTRAINT "ChannelCredential_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualTeam" ADD CONSTRAINT "VirtualTeam_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualTeam" ADD CONSTRAINT "VirtualTeam_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualTeamRole" ADD CONSTRAINT "VirtualTeamRole_virtualTeamId_fkey" FOREIGN KEY ("virtualTeamId") REFERENCES "VirtualTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
