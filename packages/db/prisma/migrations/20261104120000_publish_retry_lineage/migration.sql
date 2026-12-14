ALTER TABLE "PublishJob" ADD COLUMN "retryOfJobId" TEXT, ADD COLUMN "rootJobId" TEXT;
CREATE UNIQUE INDEX "PublishJob_retryOfJobId_key" ON "PublishJob"("retryOfJobId");
