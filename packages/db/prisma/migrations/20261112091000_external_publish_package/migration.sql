ALTER TABLE "PublishPackage"
  ALTER COLUMN "projectId" DROP NOT NULL,
  ADD COLUMN "externalAuthorId" TEXT,
  ADD COLUMN "externalDraftRevision" INTEGER,
  ADD CONSTRAINT "PublishPackage_source_check" CHECK (
    ("projectId" IS NOT NULL AND "externalAuthorId" IS NULL AND "externalDraftRevision" IS NULL)
    OR ("projectId" IS NULL AND "externalAuthorId" IS NOT NULL AND "externalDraftRevision" IS NOT NULL AND "externalDraftRevision" > 0)
  );

CREATE UNIQUE INDEX "PublishPackage_external_draft_key"
  ON "PublishPackage"("workspaceId", "externalAuthorId", "externalDraftRevision");

CREATE TABLE "ExternalPublishAsset" (
  "id" TEXT PRIMARY KEY,
  "workspaceId" TEXT NOT NULL REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "filename" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL CHECK ("byteSize" > 0),
  "sha256" TEXT NOT NULL,
  "shared" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "ExternalPublishAsset_workspaceId_userId_sha256_filename_key"
  ON "ExternalPublishAsset"("workspaceId", "userId", "sha256", "filename");
CREATE INDEX "ExternalPublishAsset_userId_idx" ON "ExternalPublishAsset"("userId");
