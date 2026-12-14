ALTER TABLE "VisualAsset" ADD CONSTRAINT "VisualAsset_kind_check" CHECK (kind IN ('style','template','motion'));
ALTER TABLE "ReferenceExtraction" ADD CONSTRAINT "ReferenceExtraction_status_check"
  CHECK (status IN ('analyzing','awaiting_confirmation','producing','ready','failed'));

CREATE FUNCTION ms_reference_extraction_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='ReferenceExtraction' THEN
    IF TG_OP='UPDATE' AND (NEW."workspaceId",NEW."projectId",NEW."sourceVersionId",NEW."sourceSha256",NEW."skillVersionId")
      IS DISTINCT FROM (OLD."workspaceId",OLD."projectId",OLD."sourceVersionId",OLD."sourceSha256",OLD."skillVersionId")
      THEN RAISE EXCEPTION 'Reference identity is immutable'; END IF;
    IF NOT EXISTS(SELECT 1 FROM "ContentProject" WHERE id=NEW."projectId" AND "workspaceId"=NEW."workspaceId")
      OR NOT EXISTS(SELECT 1 FROM "SkillVersion" WHERE id=NEW."skillVersionId" AND "workspaceId"=NEW."workspaceId")
      OR NOT EXISTS(SELECT 1 FROM "FileVersion" v JOIN "FileReference" r ON r."versionId"=v.id
        WHERE v.id=NEW."sourceVersionId" AND v."workspaceId"=NEW."workspaceId" AND v.sha256=NEW."sourceSha256"
          AND r."workspaceId"=NEW."workspaceId" AND r."projectId"=NEW."projectId")
      THEN RAISE EXCEPTION 'Cross-workspace or unpinned reference source'; END IF;
  ELSE
    IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Visual asset versions are immutable'; END IF;
    IF NOT EXISTS(SELECT 1 FROM "VisualAsset" WHERE id=NEW."assetId" AND "workspaceId"=NEW."workspaceId")
      OR NOT EXISTS(SELECT 1 FROM "ReferenceExtraction" WHERE id=NEW."extractionId" AND "workspaceId"=NEW."workspaceId")
      OR COALESCE(NEW.qa->>'passed','false')<>'true'
      THEN RAISE EXCEPTION 'Visual asset requires scoped extraction and accepted samples'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ms_reference_extraction_scoped BEFORE INSERT OR UPDATE ON "ReferenceExtraction"
  FOR EACH ROW EXECUTE FUNCTION ms_reference_extraction_integrity();
CREATE TRIGGER ms_visual_asset_version_scoped BEFORE INSERT OR UPDATE ON "VisualAssetVersion"
  FOR EACH ROW EXECUTE FUNCTION ms_reference_extraction_integrity();
