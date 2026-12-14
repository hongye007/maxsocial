-- AlterTable
ALTER TABLE "ContentProject" ADD COLUMN     "confirmedRevisionId" TEXT,
ADD COLUMN     "generation" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "headRevisionId" TEXT;

-- CreateTable
CREATE TABLE "ProjectSource" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "inspirationItemId" TEXT,
    "snapshot" JSONB NOT NULL,
    "snapshotDigest" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRevision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "parentRevisionId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'content',
    "brief" JSONB NOT NULL,
    "sourceIds" JSONB NOT NULL,
    "skillSelection" JSONB,
    "decisions" JSONB NOT NULL,
    "contentDigest" TEXT NOT NULL,
    "productionDigest" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "ProjectRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandReceipt" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestDigest" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommandReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectSource_workspaceId_projectId_idx" ON "ProjectSource"("workspaceId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectSource_projectId_snapshotDigest_key" ON "ProjectSource"("projectId", "snapshotDigest");

-- CreateIndex
CREATE INDEX "ProjectRevision_workspaceId_projectId_createdAt_idx" ON "ProjectRevision"("workspaceId", "projectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRevision_projectId_ordinal_key" ON "ProjectRevision"("projectId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "CommandReceipt_workspaceId_subjectId_operation_key_key" ON "CommandReceipt"("workspaceId", "subjectId", "operation", "key");

-- AddForeignKey
ALTER TABLE "ContentProject" ADD CONSTRAINT "ContentProject_headRevisionId_fkey" FOREIGN KEY ("headRevisionId") REFERENCES "ProjectRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentProject" ADD CONSTRAINT "ContentProject_confirmedRevisionId_fkey" FOREIGN KEY ("confirmedRevisionId") REFERENCES "ProjectRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSource" ADD CONSTRAINT "ProjectSource_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSource" ADD CONSTRAINT "ProjectSource_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectSource" ADD CONSTRAINT "ProjectSource_inspirationItemId_fkey" FOREIGN KEY ("inspirationItemId") REFERENCES "InspirationItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRevision" ADD CONSTRAINT "ProjectRevision_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRevision" ADD CONSTRAINT "ProjectRevision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandReceipt" ADD CONSTRAINT "CommandReceipt_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Content/lineage are immutable. Confirmation is a one-time metadata transition.
CREATE FUNCTION ms20_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW."workspaceId",NEW."projectId",NEW.ordinal,NEW."parentRevisionId",NEW.kind,NEW.brief,NEW."sourceIds",NEW."skillSelection",NEW.decisions,NEW."contentDigest",NEW."productionDigest",NEW."createdById",NEW."createdAt") IS DISTINCT FROM
    ROW(OLD."workspaceId",OLD."projectId",OLD.ordinal,OLD."parentRevisionId",OLD.kind,OLD.brief,OLD."sourceIds",OLD."skillSelection",OLD.decisions,OLD."contentDigest",OLD."productionDigest",OLD."createdById",OLD."createdAt") THEN RAISE EXCEPTION 'ProjectRevision content is immutable'; END IF;
 IF OLD."confirmedAt" IS NOT NULL AND ROW(NEW."confirmedAt",NEW."confirmedById") IS DISTINCT FROM ROW(OLD."confirmedAt",OLD."confirmedById") THEN RAISE EXCEPTION 'Confirmation is immutable'; END IF;
 IF (NEW."confirmedAt" IS NULL) <> (NEW."confirmedById" IS NULL) THEN RAISE EXCEPTION 'Invalid confirmation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ms20_revision_immutable BEFORE UPDATE ON "ProjectRevision" FOR EACH ROW EXECUTE FUNCTION ms20_revision_immutable();
CREATE FUNCTION ms20_source_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.id,NEW."workspaceId",NEW."projectId",NEW.snapshot,NEW."snapshotDigest",NEW."createdById",NEW."createdAt") IS DISTINCT FROM ROW(OLD.id,OLD."workspaceId",OLD."projectId",OLD.snapshot,OLD."snapshotDigest",OLD."createdById",OLD."createdAt") OR (NEW."inspirationItemId" IS DISTINCT FROM OLD."inspirationItemId" AND NEW."inspirationItemId" IS NOT NULL) THEN RAISE EXCEPTION 'ProjectSource snapshot is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ms20_source_immutable BEFORE UPDATE ON "ProjectSource" FOR EACH ROW EXECUTE FUNCTION ms20_source_immutable();
CREATE FUNCTION ms20_context_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid text; wid text; r record; sid text;
BEGIN
 IF TG_TABLE_NAME = 'ContentProject' THEN pid := NEW.id; wid := NEW."workspaceId"; ELSE pid := NEW."projectId"; wid := NEW."workspaceId"; END IF;
 IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=pid AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-workspace project context'; END IF;
 IF TG_TABLE_NAME = 'ProjectSource' THEN
  IF NEW."inspirationItemId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "InspirationItem" WHERE id=NEW."inspirationItemId" AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-workspace inspiration'; END IF;
 END IF;
 IF TG_TABLE_NAME = 'ProjectRevision' THEN
  IF jsonb_typeof(NEW."sourceIds") <> 'array' OR jsonb_array_length(NEW."sourceIds") < 1 OR jsonb_array_length(NEW."sourceIds") > 50 THEN RAISE EXCEPTION 'Invalid source snapshot selection'; END IF;
  FOR sid IN SELECT jsonb_array_elements_text(NEW."sourceIds") LOOP
   IF NOT EXISTS(SELECT 1 FROM "ProjectSource" WHERE id=sid AND "projectId"=pid AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-project source selection'; END IF;
  END LOOP;
  IF NEW."parentRevisionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ProjectRevision" WHERE id=NEW."parentRevisionId" AND "projectId"=pid AND "workspaceId"=wid AND ordinal<NEW.ordinal) THEN RAISE EXCEPTION 'Invalid revision parent'; END IF;
 END IF;
 FOR r IN SELECT "headRevisionId", "confirmedRevisionId" FROM "ContentProject" WHERE id=pid LOOP
  IF r."headRevisionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ProjectRevision" WHERE id=r."headRevisionId" AND "projectId"=pid AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-project head revision'; END IF;
  IF r."confirmedRevisionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ProjectRevision" WHERE id=r."confirmedRevisionId" AND "projectId"=pid AND "workspaceId"=wid AND "confirmedAt" IS NOT NULL) THEN RAISE EXCEPTION 'Invalid confirmed revision'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ms20_project_context AFTER INSERT OR UPDATE ON "ContentProject" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_context_integrity();
CREATE CONSTRAINT TRIGGER ms20_revision_context AFTER INSERT OR UPDATE ON "ProjectRevision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_context_integrity();
CREATE CONSTRAINT TRIGGER ms20_source_context AFTER INSERT OR UPDATE ON "ProjectSource" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_context_integrity();
