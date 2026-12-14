ALTER TABLE "ReferenceExtraction" ADD COLUMN "conversationId" TEXT;
ALTER TABLE "ReferenceExtraction" ADD CONSTRAINT "ReferenceExtraction_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ReferenceExtraction_workspaceId_conversationId_idx" ON "ReferenceExtraction"("workspaceId","conversationId");
CREATE FUNCTION ms_reference_global_conversation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."conversationId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "AgentConversation"
   WHERE id=NEW."conversationId" AND "workspaceId"=NEW."workspaceId" AND "projectId" IS NULL AND "agentId"='workspace-assistant')
 THEN RAISE EXCEPTION 'Reference assistant conversation must be workspace scoped'; END IF;
 IF TG_OP='UPDATE' AND OLD."conversationId" IS NOT NULL AND NEW."conversationId" IS DISTINCT FROM OLD."conversationId"
 THEN RAISE EXCEPTION 'Reference assistant conversation is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ms_reference_global_conversation_binding BEFORE INSERT OR UPDATE ON "ReferenceExtraction"
 FOR EACH ROW EXECUTE FUNCTION ms_reference_global_conversation();
