import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { preparedProjectReportSchema } from '@maxsocial/shared';

export const preparationCheckLifetimeMs = 15 * 60 * 1000;
export async function requirePreparedProjectCheck(db: Pick<Prisma.TransactionClient, 'agentTask'>, workspaceId: string, projectId: string, directory: string, checkId?: string) {
  const task = await db.agentTask.findFirst({ where: { workspaceId, projectId, kind: 'prepared_project_check', input: { path: ['preparedProjectDirectory'], equals: directory } }, orderBy: { createdAt: 'desc' } });
  const result = task?.result as Record<string, unknown> | null;
  const parsed = preparedProjectReportSchema.safeParse(result?.preparation);
  const input = task?.input as Record<string, unknown> | undefined;
  if (!task || (checkId && task.id !== checkId) || task.status !== 'completed' || !task.runtimeId || !task.completedAt || Date.now() - task.completedAt.getTime() > preparationCheckLifetimeMs || input?.preparedProjectDirectory !== directory || !parsed.success || !parsed.data.ready || parsed.data.directory !== directory) {
    throw new ConflictException({ message: 'Prepared project is unchecked, incomplete or stale. Run the work preparation checklist on its Runtime before starting.', code: 'PREPARATION_REQUIRED', projectId, directory });
  }
  return { checkTaskId: task.id, runtimeId: task.runtimeId, fingerprint: parsed.data.fingerprint!, checkedAt: parsed.data.checkedAt,
    ...(input.githubNarrationProvider === 'elevenlabs' ? { narrationProvider: 'elevenlabs' } : {}) };
}
