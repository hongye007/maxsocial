-- CreateTable
CREATE TABLE "File" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "originProjectId" TEXT NOT NULL,
    "outputRole" TEXT NOT NULL,
    "defaultName" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "headVersionId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "File_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorageObject" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "backend" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'committed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageObject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "parentVersionId" TEXT,
    "storageObjectId" TEXT NOT NULL,
    "agentArtifactId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "runId" TEXT,
    "projectRevisionId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "contentType" TEXT NOT NULL,
    "media" JSONB NOT NULL,
    "provenance" JSONB NOT NULL,
    "productionDigest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileReference" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "ownerKind" TEXT NOT NULL DEFAULT 'project',
    "ownerKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'pinned',
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FileReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewDecision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "fileVersionId" TEXT,
    "contentVersionId" TEXT,
    "action" TEXT NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "dependencyDigest" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "File_workspaceId_originProjectId_outputRole_key" ON "File"("workspaceId", "originProjectId", "outputRole");

-- CreateIndex
CREATE UNIQUE INDEX "StorageObject_workspaceId_backend_key_key" ON "StorageObject"("workspaceId", "backend", "key");

-- CreateIndex
CREATE UNIQUE INDEX "FileVersion_agentArtifactId_key" ON "FileVersion"("agentArtifactId");

-- CreateIndex
CREATE INDEX "FileVersion_workspaceId_taskId_idx" ON "FileVersion"("workspaceId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "FileVersion_fileId_ordinal_key" ON "FileVersion"("fileId", "ordinal");

-- CreateIndex
CREATE INDEX "FileReference_workspaceId_projectId_idx" ON "FileReference"("workspaceId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "FileReference_projectId_versionId_role_key" ON "FileReference"("projectId", "versionId", "role");

-- CreateIndex
CREATE INDEX "ReviewDecision_workspaceId_projectId_fileVersionId_createdA_idx" ON "ReviewDecision"("workspaceId", "projectId", "fileVersionId", "createdAt");

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_originProjectId_fkey" FOREIGN KEY ("originProjectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_headVersionId_fkey" FOREIGN KEY ("headVersionId") REFERENCES "FileVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorageObject" ADD CONSTRAINT "StorageObject_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_storageObjectId_fkey" FOREIGN KEY ("storageObjectId") REFERENCES "StorageObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_agentArtifactId_fkey" FOREIGN KEY ("agentArtifactId") REFERENCES "AgentArtifact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_projectRevisionId_fkey" FOREIGN KEY ("projectRevisionId") REFERENCES "ProjectRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileReference" ADD CONSTRAINT "FileReference_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileReference" ADD CONSTRAINT "FileReference_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileReference" ADD CONSTRAINT "FileReference_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileReference" ADD CONSTRAINT "FileReference_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "FileVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_fileVersionId_fkey" FOREIGN KEY ("fileVersionId") REFERENCES "FileVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewDecision" ADD CONSTRAINT "ReviewDecision_contentVersionId_fkey" FOREIGN KEY ("contentVersionId") REFERENCES "ContentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION ms20_file_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FileVersion and ReviewDecision records are immutable'; END $$;
CREATE TRIGGER ms20_file_version_immutable BEFORE UPDATE ON "FileVersion" FOR EACH ROW EXECUTE FUNCTION ms20_file_version_immutable();
CREATE TRIGGER ms20_review_decision_immutable BEFORE UPDATE OR DELETE ON "ReviewDecision" FOR EACH ROW EXECUTE FUNCTION ms20_file_version_immutable();
ALTER TABLE "ReviewDecision" ADD CONSTRAINT ms20_review_exact_subject CHECK (("subjectType"='file_version' AND "fileVersionId" IS NOT NULL AND "contentVersionId" IS NULL) OR ("subjectType"='content_version' AND "contentVersionId" IS NOT NULL AND "fileVersionId" IS NULL));
ALTER TABLE "FileReference" ADD CONSTRAINT ms20_reference_pinned CHECK ("ownerKind"='project' AND mode='pinned' AND "ownerKey"='project:'||"projectId");
CREATE FUNCTION ms20_file_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='File' THEN
  IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."originProjectId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Cross-workspace file'; END IF;
  IF NEW."headVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."headVersionId" AND "fileId"=NEW.id AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid file head'; END IF;
 ELSIF TG_TABLE_NAME='FileVersion' THEN
  IF NOT EXISTS(SELECT 1 FROM "File" WHERE id=NEW."fileId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "StorageObject" WHERE id=NEW."storageObjectId" AND "workspaceId"=NEW."workspaceId" AND sha256=NEW.sha256 AND "byteSize"=NEW."byteSize" AND state='committed') OR NOT EXISTS(SELECT 1 FROM "AgentArtifact" WHERE id=NEW."agentArtifactId" AND "workspaceId"=NEW."workspaceId" AND "taskId"=NEW."taskId" AND "runId"=NEW."runId") OR NOT EXISTS(SELECT 1 FROM "AgentTask" WHERE id=NEW."taskId" AND "workspaceId"=NEW."workspaceId" AND "projectRevisionId"=NEW."projectRevisionId") THEN RAISE EXCEPTION 'Invalid immutable file lineage'; END IF;
  IF NEW."parentVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."parentVersionId" AND "fileId"=NEW."fileId" AND ordinal<NEW.ordinal) THEN RAISE EXCEPTION 'Invalid version parent'; END IF;
 ELSIF TG_TABLE_NAME='FileReference' THEN
  IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."projectId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."versionId" AND "fileId"=NEW."fileId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid scoped file reference'; END IF;
 ELSIF TG_TABLE_NAME='ReviewDecision' THEN
  IF NEW."fileVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileReference" WHERE "projectId"=NEW."projectId" AND "workspaceId"=NEW."workspaceId" AND "versionId"=NEW."fileVersionId") THEN RAISE EXCEPTION 'Unreferenced review subject'; END IF;
  IF NEW."contentVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ContentVersion" v JOIN "ContentVariant" c ON c.id=v."variantId" WHERE v.id=NEW."contentVersionId" AND c."projectId"=NEW."projectId" AND c."workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid copy review subject'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ms20_file_scope AFTER INSERT OR UPDATE ON "File" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_file_integrity();
CREATE CONSTRAINT TRIGGER ms20_file_version_scope AFTER INSERT ON "FileVersion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_file_integrity();
CREATE CONSTRAINT TRIGGER ms20_file_reference_scope AFTER INSERT OR UPDATE ON "FileReference" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_file_integrity();
CREATE CONSTRAINT TRIGGER ms20_file_review_scope AFTER INSERT ON "ReviewDecision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_file_integrity();
