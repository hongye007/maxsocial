ALTER TABLE "Asset"
  ADD COLUMN "role" TEXT NOT NULL DEFAULT 'unclassified',
  ADD COLUMN "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN "recipeId" TEXT,
  ADD COLUMN "recipeVersion" TEXT,
  ADD COLUMN "reviewedById" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewNote" TEXT;
