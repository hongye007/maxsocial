-- CreateEnum
CREATE TYPE "InspirationSourceType" AS ENUM ('manual', 'url', 'note');

-- CreateEnum
CREATE TYPE "RecommendationRunStatus" AS ENUM ('pending', 'running', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "TopicStatus" AS ENUM ('idea', 'planning', 'archived');

-- CreateTable
CREATE TABLE "InspirationItem" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "sourceType" "InspirationSourceType" NOT NULL,
    "sourceUrl" TEXT,
    "platform" "ChannelPlatform",
    "authorName" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "hook" TEXT,
    "category" TEXT,
    "topic" TEXT,
    "tags" TEXT[],
    "metricsSnapshot" JSONB,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspirationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "RecommendationRunStatus" NOT NULL DEFAULT 'pending',
    "failureReason" TEXT,
    "retrievedInspirationIds" TEXT[],
    "cost" DECIMAL(10,4),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecommendationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicCandidate" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "recommendationRunId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "angle" TEXT NOT NULL,
    "hook" TEXT NOT NULL,
    "category" TEXT,
    "score" INTEGER NOT NULL,
    "sourceInspirationIds" TEXT[],
    "createdTopicId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TopicCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Topic" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "angle" TEXT,
    "category" TEXT,
    "status" "TopicStatus" NOT NULL DEFAULT 'idea',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Topic_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InspirationItem_workspaceId_capturedAt_idx" ON "InspirationItem"("workspaceId", "capturedAt");

-- CreateIndex
CREATE INDEX "InspirationItem_workspaceId_category_idx" ON "InspirationItem"("workspaceId", "category");

-- CreateIndex
CREATE INDEX "RecommendationRun_workspaceId_createdAt_idx" ON "RecommendationRun"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "RecommendationRun_workspaceId_status_idx" ON "RecommendationRun"("workspaceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TopicCandidate_createdTopicId_key" ON "TopicCandidate"("createdTopicId");

-- CreateIndex
CREATE INDEX "TopicCandidate_workspaceId_recommendationRunId_idx" ON "TopicCandidate"("workspaceId", "recommendationRunId");

-- CreateIndex
CREATE INDEX "Topic_workspaceId_status_idx" ON "Topic"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Topic_workspaceId_createdAt_idx" ON "Topic"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "InspirationItem" ADD CONSTRAINT "InspirationItem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecommendationRun" ADD CONSTRAINT "RecommendationRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicCandidate" ADD CONSTRAINT "TopicCandidate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicCandidate" ADD CONSTRAINT "TopicCandidate_recommendationRunId_fkey" FOREIGN KEY ("recommendationRunId") REFERENCES "RecommendationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicCandidate" ADD CONSTRAINT "TopicCandidate_createdTopicId_fkey" FOREIGN KEY ("createdTopicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
