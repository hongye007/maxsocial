-- Agent chat conversations and explicit auditable recent context.
ALTER TABLE "AgentTask" ADD COLUMN "conversationId" TEXT;

CREATE TABLE "AgentConversation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "title" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "providerThreadId" TEXT,
    "providerSessionId" TEXT,
    "workDir" TEXT,
    "memorySummary" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentConversationMessage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "taskId" TEXT,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentConversationMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentTask_workspaceId_conversationId_idx" ON "AgentTask"("workspaceId", "conversationId");
CREATE INDEX "AgentConversation_workspaceId_agentId_updatedAt_idx" ON "AgentConversation"("workspaceId", "agentId", "updatedAt");
CREATE INDEX "AgentConversation_workspaceId_status_idx" ON "AgentConversation"("workspaceId", "status");
CREATE INDEX "AgentConversationMessage_workspaceId_createdAt_idx" ON "AgentConversationMessage"("workspaceId", "createdAt");
CREATE INDEX "AgentConversationMessage_conversationId_createdAt_idx" ON "AgentConversationMessage"("conversationId", "createdAt");
CREATE INDEX "AgentConversationMessage_taskId_idx" ON "AgentConversationMessage"("taskId");

ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AgentConversation" ADD CONSTRAINT "AgentConversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentConversationMessage" ADD CONSTRAINT "AgentConversationMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentConversationMessage" ADD CONSTRAINT "AgentConversationMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AgentConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentConversationMessage" ADD CONSTRAINT "AgentConversationMessage_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AgentTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
