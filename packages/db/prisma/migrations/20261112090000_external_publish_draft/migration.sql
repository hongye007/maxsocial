CREATE TABLE "ExternalPublishDraft" (
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "draft" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExternalPublishDraft_pkey" PRIMARY KEY ("workspaceId", "userId"),
    CONSTRAINT "ExternalPublishDraft_revision_check" CHECK ("revision" > 0)
);

CREATE INDEX "ExternalPublishDraft_userId_idx" ON "ExternalPublishDraft"("userId");

ALTER TABLE "ExternalPublishDraft" ADD CONSTRAINT "ExternalPublishDraft_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExternalPublishDraft" ADD CONSTRAINT "ExternalPublishDraft_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
