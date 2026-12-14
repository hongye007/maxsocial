CREATE FUNCTION creator_conversation_binding_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."projectId" IS NOT NULL AND NEW."projectId" IS DISTINCT FROM OLD."projectId" THEN RAISE EXCEPTION 'CONVERSATION_BOUND'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER creator_conversation_binding_guard BEFORE UPDATE ON "AgentConversation" FOR EACH ROW EXECUTE FUNCTION creator_conversation_binding_immutable();
