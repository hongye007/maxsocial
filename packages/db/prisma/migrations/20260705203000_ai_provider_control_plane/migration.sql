-- CreateEnum
CREATE TYPE "AiProviderHealthStatus" AS ENUM ('healthy', 'disabled', 'misconfigured');

-- AlterTable
ALTER TABLE "AIProvider"
ADD COLUMN "defaultModel" TEXT,
ADD COLUMN "healthStatus" "AiProviderHealthStatus" NOT NULL DEFAULT 'healthy',
ADD COLUMN "healthMessage" TEXT,
ADD COLUMN "lastHealthCheckAt" TIMESTAMP(3);

-- Backfill deterministic MVP provider defaults.
UPDATE "AIProvider"
SET "defaultModel" = 'deterministic-variant-v1'
WHERE "type" = 'test' AND "defaultModel" IS NULL;

-- CreateIndex
CREATE INDEX "AIProvider_workspaceId_healthStatus_idx" ON "AIProvider"("workspaceId", "healthStatus");
