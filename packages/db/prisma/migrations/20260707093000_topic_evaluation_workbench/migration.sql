ALTER TABLE "Topic"
  ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "sourceUrl" TEXT,
  ADD COLUMN "sourceNote" TEXT,
  ADD COLUMN "targetPlatforms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "evaluation" JSONB,
  ADD COLUMN "evaluatedAt" TIMESTAMP(3);
