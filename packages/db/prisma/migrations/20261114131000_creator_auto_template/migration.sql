-- Allow source-free drafts and native production templates. Source ownership checks still apply.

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
      COALESCE(NEW.brief->>'creationPreset', '') NOT IN ('', 'free-image-v1', 'free-video-v1', 'kvs-video-v2', 'kvs-single-image-v1', 'kvs-carousel-v1')) OR jsonb_array_length(NEW."sourceIds") > 50 THEN RAISE EXCEPTION 'Invalid source snapshot selection'; END IF;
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
