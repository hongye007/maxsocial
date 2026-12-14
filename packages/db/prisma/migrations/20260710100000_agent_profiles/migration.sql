CREATE TABLE "AgentProfile" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "roleTags" TEXT[] NOT NULL,
    "description" TEXT NOT NULL,
    "persona" TEXT NOT NULL,
    "skills" TEXT NOT NULL,
    "skillTags" TEXT[] NOT NULL,
    "agentProvider" TEXT NOT NULL DEFAULT 'local_cli_agent',
    "providerLabel" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "runtimePreference" TEXT NOT NULL DEFAULT 'local_cli_agent',
    "expectedOutput" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "tone" TEXT NOT NULL DEFAULT 'success',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentProfile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentProfile_workspaceId_createdAt_idx" ON "AgentProfile"("workspaceId", "createdAt");
CREATE INDEX "AgentProfile_workspaceId_status_idx" ON "AgentProfile"("workspaceId", "status");

ALTER TABLE "AgentProfile" ADD CONSTRAINT "AgentProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
