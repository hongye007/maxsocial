-- AlterTable
ALTER TABLE "AIProvider"
ADD COLUMN "dailyRunLimit" INTEGER,
ADD COLUMN "monthlyCostLimit" DECIMAL(10,4);
