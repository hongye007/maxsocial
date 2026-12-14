ALTER TABLE "SystemSetting" ADD COLUMN "scope" TEXT;

UPDATE "SystemSetting"
SET "scope" = 'workspace:' || "workspaceId"
WHERE "scope" IS NULL;

ALTER TABLE "SystemSetting" ALTER COLUMN "scope" SET NOT NULL;
ALTER TABLE "SystemSetting" ALTER COLUMN "scope" SET DEFAULT 'workspace';

DROP INDEX IF EXISTS "SystemSetting_workspaceId_key_key";
CREATE UNIQUE INDEX "SystemSetting_scope_key_key" ON "SystemSetting"("scope", "key");
CREATE UNIQUE INDEX "SystemSetting_workspaceId_key_key" ON "SystemSetting"("workspaceId", "key");

ALTER TABLE "SystemSetting" ALTER COLUMN "workspaceId" DROP NOT NULL;
ALTER TABLE "SystemSetting" DROP CONSTRAINT IF EXISTS "SystemSetting_workspaceId_fkey";
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
