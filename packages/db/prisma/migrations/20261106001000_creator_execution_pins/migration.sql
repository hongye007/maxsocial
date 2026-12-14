-- AlterTable
ALTER TABLE "AgentTask" ADD COLUMN     "capabilityGrantId" TEXT,
ADD COLUMN     "inputDigest" TEXT,
ADD COLUMN     "projectRevisionId" TEXT;

-- CreateTable
CREATE TABLE "SkillVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "manifestDigest" TEXT NOT NULL,
    "trust" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkillVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Template" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "skillVersionId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "configuration" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CapabilityGrant" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "subjectUserId" TEXT NOT NULL,
    "runtimeId" TEXT NOT NULL,
    "planDigest" TEXT NOT NULL,
    "resources" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CapabilityGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SkillVersion_skillId_version_key" ON "SkillVersion"("skillId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Template_workspaceId_key_key" ON "Template"("workspaceId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateVersion_templateId_version_key" ON "TemplateVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "CapabilityGrant_workspaceId_projectId_status_idx" ON "CapabilityGrant"("workspaceId", "projectId", "status");

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_projectRevisionId_fkey" FOREIGN KEY ("projectRevisionId") REFERENCES "ProjectRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_capabilityGrantId_fkey" FOREIGN KEY ("capabilityGrantId") REFERENCES "CapabilityGrant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillVersion" ADD CONSTRAINT "SkillVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkillVersion" ADD CONSTRAINT "SkillVersion_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "Template"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateVersion" ADD CONSTRAINT "TemplateVersion_skillVersionId_fkey" FOREIGN KEY ("skillVersionId") REFERENCES "SkillVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapabilityGrant" ADD CONSTRAINT "CapabilityGrant_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapabilityGrant" ADD CONSTRAINT "CapabilityGrant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CapabilityGrant" ADD CONSTRAINT "CapabilityGrant_runtimeId_fkey" FOREIGN KEY ("runtimeId") REFERENCES "AgentRuntime"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE FUNCTION ms20_published_pin_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Published Skill/Template version is immutable'; END $$;
CREATE TRIGGER ms20_skill_version_immutable BEFORE UPDATE ON "SkillVersion" FOR EACH ROW EXECUTE FUNCTION ms20_published_pin_immutable();
CREATE TRIGGER ms20_template_version_immutable BEFORE UPDATE ON "TemplateVersion" FOR EACH ROW EXECUTE FUNCTION ms20_published_pin_immutable();
CREATE FUNCTION ms20_execution_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='CapabilityGrant' THEN
  IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."projectId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "AgentRuntime" WHERE id=NEW."runtimeId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Cross-workspace capability grant'; END IF;
 ELSIF TG_TABLE_NAME='AgentTask' THEN
  IF NEW."projectRevisionId" IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM "ProjectRevision" WHERE id=NEW."projectRevisionId" AND "projectId"=NEW."projectId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "CapabilityGrant" WHERE id=NEW."capabilityGrantId" AND "projectId"=NEW."projectId" AND "workspaceId"=NEW."workspaceId" AND (NEW."runtimeId" IS NULL OR "runtimeId"=NEW."runtimeId")) THEN RAISE EXCEPTION 'Invalid creator task binding'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='SkillVersion' THEN
  IF NOT EXISTS(SELECT 1 FROM "Skill" WHERE id=NEW."skillId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Cross-workspace Skill version'; END IF;
 ELSIF TG_TABLE_NAME='TemplateVersion' THEN
  IF NOT EXISTS(SELECT 1 FROM "Template" WHERE id=NEW."templateId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "SkillVersion" WHERE id=NEW."skillVersionId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Cross-workspace template version'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ms20_grant_scope AFTER INSERT OR UPDATE ON "CapabilityGrant" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_execution_integrity();
CREATE CONSTRAINT TRIGGER ms20_task_scope AFTER INSERT OR UPDATE ON "AgentTask" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_execution_integrity();
CREATE CONSTRAINT TRIGGER ms20_skill_scope AFTER INSERT ON "SkillVersion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_execution_integrity();
CREATE CONSTRAINT TRIGGER ms20_template_scope AFTER INSERT ON "TemplateVersion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ms20_execution_integrity();
