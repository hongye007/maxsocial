-- AlterTable
ALTER TABLE "PublishJob"
ADD COLUMN "manualChecklist" JSONB,
ADD COLUMN "manualNote" TEXT;
