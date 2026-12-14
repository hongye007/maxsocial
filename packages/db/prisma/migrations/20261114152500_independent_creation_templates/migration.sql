ALTER TABLE "Template" ALTER COLUMN "skillId" DROP NOT NULL;
ALTER TABLE "TemplateVersion" ALTER COLUMN "skillVersionId" DROP NOT NULL;
UPDATE "Template" SET "skillId" = NULL
WHERE "key" IN ('kvs-single-image-v1','kvs-carousel-v1','free-image-v1','free-video-v1');

CREATE OR REPLACE FUNCTION ms20_execution_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF EXISTS(SELECT 1 FROM "Template" WHERE id=NEW."templateId" AND "key"='github-trending-v2')
     AND NOT EXISTS(SELECT 1 FROM "Template" t JOIN "SkillVersion" sv ON sv."skillId"=t."skillId"
       WHERE t.id=NEW."templateId" AND sv.id=NEW."skillVersionId")
  THEN RAISE EXCEPTION 'GitHub V2 requires its fixed Skill version'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "Template" WHERE id=NEW."templateId" AND "workspaceId"=NEW."workspaceId") OR (NEW."skillVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "SkillVersion" WHERE id=NEW."skillVersionId" AND "workspaceId"=NEW."workspaceId")) THEN RAISE EXCEPTION 'Cross-workspace template version'; END IF;
 END IF;
 RETURN NULL;
END $$;

ALTER TABLE "Template" ADD CONSTRAINT "Template_github_requires_skill"
CHECK ("key" <> 'github-trending-v2' OR "skillId" IS NOT NULL);
