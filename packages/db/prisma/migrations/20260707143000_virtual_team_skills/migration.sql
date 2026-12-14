-- CreateTable
CREATE TABLE "Skill" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'workspace',
    "tags" JSONB NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualTeamRoleSkill" (
    "id" TEXT NOT NULL,
    "virtualTeamRoleId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VirtualTeamRoleSkill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Skill_workspaceId_slug_key" ON "Skill"("workspaceId", "slug");

-- CreateIndex
CREATE INDEX "Skill_workspaceId_createdAt_idx" ON "Skill"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualTeamRoleSkill_virtualTeamRoleId_skillId_key" ON "VirtualTeamRoleSkill"("virtualTeamRoleId", "skillId");

-- CreateIndex
CREATE INDEX "VirtualTeamRoleSkill_skillId_idx" ON "VirtualTeamRoleSkill"("skillId");

-- AddForeignKey
ALTER TABLE "Skill" ADD CONSTRAINT "Skill_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualTeamRoleSkill" ADD CONSTRAINT "VirtualTeamRoleSkill_virtualTeamRoleId_fkey" FOREIGN KEY ("virtualTeamRoleId") REFERENCES "VirtualTeamRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualTeamRoleSkill" ADD CONSTRAINT "VirtualTeamRoleSkill_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "Skill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
