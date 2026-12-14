CREATE TABLE "FacebookPageConnection" (
  "channelId" TEXT PRIMARY KEY REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pageId" TEXT NOT NULL,
  "accessToken" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "FacebookPageAuthAttempt" (
  "stateHash" TEXT PRIMARY KEY,
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  "pages" JSONB
);
CREATE INDEX "FacebookPageAuthAttempt_channelId_idx" ON "FacebookPageAuthAttempt"("channelId");
CREATE INDEX "FacebookPageAuthAttempt_expiresAt_idx" ON "FacebookPageAuthAttempt"("expiresAt");

CREATE TABLE "FacebookReel" (
  "jobId" TEXT PRIMARY KEY REFERENCES "PublishJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "phase" TEXT NOT NULL DEFAULT 'ready',
  "uploadUrl" TEXT,
  "leaseId" TEXT,
  "leaseUntil" TIMESTAMP(3)
);
