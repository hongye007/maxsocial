-- Built-in Skills and creation presets use their new names (maxsocial-skills). Earlier names are not supported.
-- Projects created with removed preset names stay readable as rows but can no longer be revised.

-- Free the slug used by the GitHub Trending Video Skill: it previously held the fixed V2 recipe.
UPDATE "Skill" SET slug = 'builtin-github-trending-v2-recipe'
WHERE slug = 'builtin-github-trending-video' AND source = 'builtin_registry'
  AND NOT EXISTS (SELECT 1 FROM "Skill" s WHERE s."workspaceId" = "Skill"."workspaceId" AND s.slug = 'builtin-github-trending-v2-recipe');

-- Source-free revisions are allowed only for presets that do not need an inspiration source.

CREATE OR REPLACE FUNCTION ms20_context_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid text; wid text; r record; sid text;
BEGIN
 IF TG_TABLE_NAME = 'ContentProject' THEN pid := NEW.id; wid := NEW."workspaceId"; ELSE pid := NEW."projectId"; wid := NEW."workspaceId"; END IF;
 IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=pid AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-workspace project context'; END IF;
 IF TG_TABLE_NAME = 'ProjectSource' THEN
  IF NEW."inspirationItemId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "InspirationItem" WHERE id=NEW."inspirationItemId" AND "workspaceId"=wid) THEN RAISE EXCEPTION 'Cross-workspace inspiration'; END IF;
 END IF;
 IF TG_TABLE_NAME = 'ProjectRevision' THEN
  IF jsonb_typeof(NEW."sourceIds") <> 'array' OR (jsonb_array_length(NEW."sourceIds") = 0 AND
      COALESCE(NEW.brief->>'creationPreset', '') NOT IN ('', 'image-clip-v1', 'single-image-v1', 'github-trending-v2', 'trending-blue-grid')) OR jsonb_array_length(NEW."sourceIds") > 50 THEN RAISE EXCEPTION 'Invalid source snapshot selection'; END IF;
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

