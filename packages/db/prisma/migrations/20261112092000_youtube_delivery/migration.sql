CREATE TABLE "YouTubeConnection" (
  "channelId" TEXT PRIMARY KEY REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "youtubeChannelId" TEXT NOT NULL,
  "refreshToken" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "YouTubeAuthAttempt" (
  "stateHash" TEXT PRIMARY KEY,
  "channelId" TEXT NOT NULL REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "verifier" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3)
);
CREATE INDEX "YouTubeAuthAttempt_channelId_idx" ON "YouTubeAuthAttempt"("channelId");
CREATE INDEX "YouTubeAuthAttempt_expiresAt_idx" ON "YouTubeAuthAttempt"("expiresAt");

CREATE TABLE "YouTubeUpload" (
  "jobId" TEXT PRIMARY KEY REFERENCES "PublishJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sessionUrl" TEXT,
  "phase" TEXT NOT NULL DEFAULT 'ready',
  "visibility" TEXT,
  "leaseId" TEXT,
  "leaseUntil" TIMESTAMP(3)
);
