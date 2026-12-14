CREATE TYPE "AiProviderSecretStatus" AS ENUM ('not_configured', 'configured', 'rotation_required');

ALTER TABLE "AIProvider"
  ADD COLUMN "secretStatus" "AiProviderSecretStatus" NOT NULL DEFAULT 'not_configured',
  ADD COLUMN "secretLabel" TEXT,
  ADD COLUMN "secretLastUpdatedAt" TIMESTAMP(3);

CREATE INDEX "AIProvider_workspaceId_secretStatus_idx" ON "AIProvider"("workspaceId", "secretStatus");
