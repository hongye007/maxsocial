CREATE TYPE "ChannelCredentialSecretStatus" AS ENUM (
  'not_configured',
  'configured',
  'rotation_required'
);

CREATE TYPE "ChannelTokenRefreshStatus" AS ENUM (
  'not_run',
  'skipped',
  'succeeded',
  'failed'
);

ALTER TABLE "ChannelCredential"
  ADD COLUMN "secretStatus" "ChannelCredentialSecretStatus" NOT NULL DEFAULT 'not_configured',
  ADD COLUMN "secretLabel" TEXT,
  ADD COLUMN "secretLastUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "lastRefreshStatus" "ChannelTokenRefreshStatus" NOT NULL DEFAULT 'not_run',
  ADD COLUMN "lastRefreshAttemptAt" TIMESTAMP(3),
  ADD COLUMN "lastRefreshMessage" TEXT;

CREATE INDEX "ChannelCredential_secretStatus_idx" ON "ChannelCredential"("secretStatus");
CREATE INDEX "ChannelCredential_lastRefreshStatus_idx" ON "ChannelCredential"("lastRefreshStatus");
