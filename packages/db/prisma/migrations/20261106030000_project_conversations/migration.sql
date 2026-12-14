ALTER TABLE "AgentConversation" ADD COLUMN "projectId" TEXT;
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "AgentConversation_workspaceId_projectId_idx" ON "AgentConversation"("workspaceId","projectId");
ALTER TABLE "AgentConversationMessage" ADD COLUMN "clientMessageId" TEXT;
CREATE UNIQUE INDEX "AgentConversationMessage_conversationId_clientMessageId_key" ON "AgentConversationMessage"("conversationId","clientMessageId");
CREATE FUNCTION creator_conversation_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='AgentConversation' THEN
  IF NEW."projectId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ContentProject" p WHERE p.id=NEW."projectId" AND p."workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Conversation project scope mismatch'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM "AgentConversation" c WHERE c.id=NEW."conversationId" AND c."workspaceId"=NEW."workspaceId") THEN RAISE EXCEPTION 'Conversation message scope mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER creator_conversation_scope_guard BEFORE INSERT OR UPDATE ON "AgentConversation" FOR EACH ROW EXECUTE FUNCTION creator_conversation_scope();
CREATE TRIGGER creator_message_scope_guard BEFORE INSERT OR UPDATE ON "AgentConversationMessage" FOR EACH ROW EXECUTE FUNCTION creator_conversation_scope();
