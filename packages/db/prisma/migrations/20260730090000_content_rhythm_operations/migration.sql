CREATE TYPE "ContentGoal" AS ENUM ('reach', 'trust', 'identity');
CREATE TYPE "ContentStrategyGrowthStage" AS ENUM ('exploring', 'amplifying', 'systemizing', 'flywheel');
CREATE TYPE "ContentSeriesStatus" AS ENUM ('active', 'paused', 'completed', 'archived');
CREATE TYPE "ContentPlanStatus" AS ENUM ('draft', 'confirmed', 'completed', 'cancelled');
CREATE TYPE "ContentPlanItemStatus" AS ENUM ('proposed', 'confirmed', 'created', 'skipped');

ALTER TABLE "ContentProject"
ADD COLUMN "contentGoal" "ContentGoal" NOT NULL DEFAULT 'trust',
ADD COLUMN "seriesId" TEXT,
ADD COLUMN "plannedFor" TIMESTAMP(3),
ADD COLUMN "contentHypothesis" TEXT;

CREATE TABLE "ContentStrategy" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "channelId" TEXT,
  "scopeKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "positioning" TEXT NOT NULL,
  "audience" TEXT NOT NULL,
  "audiencePromise" TEXT NOT NULL,
  "contentPillars" TEXT[],
  "corePoints" TEXT[],
  "voice" TEXT NOT NULL,
  "visualStyle" TEXT,
  "growthStage" "ContentStrategyGrowthStage" NOT NULL DEFAULT 'exploring',
  "targetCadencePerWeek" INTEGER NOT NULL DEFAULT 3,
  "inventoryBufferDays" INTEGER NOT NULL DEFAULT 14,
  "contentMix" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentStrategy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContentSeries" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "strategyId" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "defaultGoal" "ContentGoal" NOT NULL DEFAULT 'trust',
  "status" "ContentSeriesStatus" NOT NULL DEFAULT 'active',
  "cadence" TEXT,
  "tags" TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentSeries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContentPlan" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "strategyId" TEXT NOT NULL,
  "agentProfileId" TEXT,
  "title" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "status" "ContentPlanStatus" NOT NULL DEFAULT 'draft',
  "summary" TEXT NOT NULL,
  "mixSnapshot" JSONB NOT NULL,
  "source" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContentPlanItem" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "seriesId" TEXT,
  "projectId" TEXT,
  "goal" "ContentGoal" NOT NULL,
  "title" TEXT NOT NULL,
  "brief" TEXT NOT NULL,
  "rationale" TEXT NOT NULL,
  "targetPlatforms" "ChannelPlatform"[],
  "plannedFor" TIMESTAMP(3) NOT NULL,
  "status" "ContentPlanItemStatus" NOT NULL DEFAULT 'proposed',
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ContentPlanItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContentStrategy_workspaceId_scopeKey_key" ON "ContentStrategy"("workspaceId", "scopeKey");
CREATE INDEX "ContentStrategy_workspaceId_updatedAt_idx" ON "ContentStrategy"("workspaceId", "updatedAt");
CREATE INDEX "ContentStrategy_channelId_idx" ON "ContentStrategy"("channelId");
CREATE UNIQUE INDEX "ContentSeries_workspaceId_name_key" ON "ContentSeries"("workspaceId", "name");
CREATE INDEX "ContentSeries_workspaceId_status_idx" ON "ContentSeries"("workspaceId", "status");
CREATE INDEX "ContentSeries_strategyId_idx" ON "ContentSeries"("strategyId");
CREATE INDEX "ContentPlan_workspaceId_status_idx" ON "ContentPlan"("workspaceId", "status");
CREATE INDEX "ContentPlan_workspaceId_periodStart_idx" ON "ContentPlan"("workspaceId", "periodStart");
CREATE INDEX "ContentPlan_strategyId_idx" ON "ContentPlan"("strategyId");
CREATE INDEX "ContentPlan_agentProfileId_idx" ON "ContentPlan"("agentProfileId");
CREATE UNIQUE INDEX "ContentPlanItem_projectId_key" ON "ContentPlanItem"("projectId");
CREATE INDEX "ContentPlanItem_workspaceId_status_idx" ON "ContentPlanItem"("workspaceId", "status");
CREATE INDEX "ContentPlanItem_planId_plannedFor_idx" ON "ContentPlanItem"("planId", "plannedFor");
CREATE INDEX "ContentPlanItem_seriesId_idx" ON "ContentPlanItem"("seriesId");
CREATE INDEX "ContentProject_workspaceId_contentGoal_idx" ON "ContentProject"("workspaceId", "contentGoal");
CREATE INDEX "ContentProject_workspaceId_plannedFor_idx" ON "ContentProject"("workspaceId", "plannedFor");
CREATE INDEX "ContentProject_seriesId_idx" ON "ContentProject"("seriesId");

ALTER TABLE "ContentStrategy" ADD CONSTRAINT "ContentStrategy_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentStrategy" ADD CONSTRAINT "ContentStrategy_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentSeries" ADD CONSTRAINT "ContentSeries_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentSeries" ADD CONSTRAINT "ContentSeries_strategyId_fkey" FOREIGN KEY ("strategyId") REFERENCES "ContentStrategy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ContentPlan" ADD CONSTRAINT "ContentPlan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentPlan" ADD CONSTRAINT "ContentPlan_strategyId_fkey" FOREIGN KEY ("strategyId") REFERENCES "ContentStrategy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentPlanItem" ADD CONSTRAINT "ContentPlanItem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentPlanItem" ADD CONSTRAINT "ContentPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ContentPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentPlanItem" ADD CONSTRAINT "ContentPlanItem_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ContentSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ContentPlanItem" ADD CONSTRAINT "ContentPlanItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ContentProject" ADD CONSTRAINT "ContentProject_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "ContentSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;
