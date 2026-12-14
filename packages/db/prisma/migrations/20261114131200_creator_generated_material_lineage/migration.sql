-- Allow generated Atomflow image versions with explicit provenance.
CREATE OR REPLACE FUNCTION ms20_file_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='File' THEN
  IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."originProjectId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Cross-workspace file'; END IF;
  IF NEW."headVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."headVersionId" AND "fileId"=NEW.id AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid file head'; END IF;
 ELSIF TG_TABLE_NAME='FileVersion' THEN
  IF NOT EXISTS(SELECT 1 FROM "File" f JOIN "ProjectRevision" r ON r.id=NEW."projectRevisionId" AND r."projectId"=f."originProjectId" AND r."workspaceId"=NEW."workspaceId" WHERE f.id=NEW."fileId" AND f."workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "StorageObject" WHERE id=NEW."storageObjectId" AND "workspaceId"=NEW."workspaceId" AND sha256=NEW.sha256 AND "byteSize"=NEW."byteSize" AND state='committed') THEN RAISE EXCEPTION 'Invalid immutable file lineage'; END IF;
  IF NEW."agentArtifactId" IS NULL THEN
   IF NEW."taskId" IS NOT NULL OR NEW."runId" IS NOT NULL OR (
    COALESCE(NEW.provenance->>'kind','') <> 'user_upload'
    AND NOT (COALESCE(NEW.provenance->>'kind','') = 'github_capture'
      AND NEW."contentType" = 'image/png'
      AND COALESCE(NEW.provenance->>'sourceUrl','') ~ '^https://github[.]com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]{1,100}(/(releases|commits)|#readme)?$')
    AND NOT (COALESCE(NEW.provenance->>'kind','') = 'generated'
      AND COALESCE(NEW.provenance->>'provider','') = 'atomflow'
      AND COALESCE(NEW.provenance->>'model','') = 'gpt-image-2'
      AND length(COALESCE(NEW.provenance->>'prompt','')) BETWEEN 1 AND 3000
      AND NEW."contentType" IN ('image/png','image/jpeg'))
   ) OR NOT EXISTS(SELECT 1 FROM "StorageObject" WHERE id=NEW."storageObjectId" AND backend='creator_upload') THEN RAISE EXCEPTION 'Invalid uploaded file lineage'; END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM "AgentArtifact" WHERE id=NEW."agentArtifactId" AND "workspaceId"=NEW."workspaceId" AND "taskId"=NEW."taskId" AND "runId"=NEW."runId") OR NOT EXISTS(SELECT 1 FROM "AgentTask" WHERE id=NEW."taskId" AND "workspaceId"=NEW."workspaceId" AND "projectRevisionId"=NEW."projectRevisionId") THEN
   RAISE EXCEPTION 'Invalid Runtime file lineage';
  END IF;
  IF NEW."parentVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."parentVersionId" AND "fileId"=NEW."fileId" AND ordinal<NEW.ordinal) THEN RAISE EXCEPTION 'Invalid version parent'; END IF;
 ELSIF TG_TABLE_NAME='FileReference' THEN
  IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."projectId" AND "workspaceId"=NEW."workspaceId") OR NOT EXISTS(SELECT 1 FROM "FileVersion" WHERE id=NEW."versionId" AND "fileId"=NEW."fileId" AND "workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid scoped file reference'; END IF;
 ELSIF TG_TABLE_NAME='ReviewDecision' THEN
  IF NEW."fileVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "FileReference" WHERE "projectId"=NEW."projectId" AND "workspaceId"=NEW."workspaceId" AND "versionId"=NEW."fileVersionId") THEN RAISE EXCEPTION 'Unreferenced review subject'; END IF;
  IF NEW."contentVersionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ContentVersion" v JOIN "ContentVariant" c ON c.id=v."variantId" WHERE v.id=NEW."contentVersionId" AND c."projectId"=NEW."projectId" AND c."workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Invalid copy review subject'; END IF;
 END IF;
 RETURN NULL;
END $$;
