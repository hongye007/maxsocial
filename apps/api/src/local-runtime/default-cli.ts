import type { Prisma } from '@maxsocial/db';
import { localCliModelSchema, localCliProviderIds, readLocalCliModels } from '@maxsocial/shared';
import { z } from 'zod';

export const cliProviderIds = localCliProviderIds;
const cliProviderSchema = z.enum(cliProviderIds);
export const defaultCliInputSchema = z.object({ providerId: cliProviderSchema }).strict();
export type DefaultCliInput = z.infer<typeof defaultCliInputSchema>;
export const defaultCliSettingKey = 'local_runtime.default_cli';

/** `model: null` (or an empty string) clears the override so the CLI uses its own default model. */
export const cliModelInputSchema = z.object({
  providerId: cliProviderSchema,
  model: z.union([z.literal('').transform(() => null), localCliModelSchema, z.null()])
}).strict();
export type CliModelInput = z.infer<typeof cliModelInputSchema>;
export const cliModelsSettingKey = 'local_runtime.cli_models';

export const renderPerformanceModes = ['fast', 'balanced', 'safe'] as const;
export type RenderPerformanceMode = (typeof renderPerformanceModes)[number];
export const renderPerformanceInputSchema = z.object({
  mode: z.enum(renderPerformanceModes),
  concurrency: z.union([z.null(), z.number().int().min(1).max(8)]).optional()
}).strict();
export type RenderPerformanceInput = z.infer<typeof renderPerformanceInputSchema>;
export type RenderPerformanceConfig = { mode: RenderPerformanceMode; concurrency: number | null };
export const renderPerformanceSettingKey = 'local_runtime.render_performance';

export async function readRenderPerformance(
  db: Pick<Prisma.TransactionClient, 'systemSetting'>,
  workspaceId: string
): Promise<RenderPerformanceConfig> {
  const setting = await db.systemSetting.findUnique({
    where: { workspaceId_key: { workspaceId, key: renderPerformanceSettingKey } },
    select: { value: true }
  });
  const parsed = renderPerformanceInputSchema.safeParse(setting?.value);
  if (!parsed.success) return { mode: 'fast', concurrency: null };
  return { mode: parsed.data.mode, concurrency: parsed.data.concurrency ?? null };
}

export async function readDefaultCli(db: Pick<Prisma.TransactionClient, 'systemSetting'>, workspaceId: string) {
  const setting = await db.systemSetting.findUnique({
    where: { workspaceId_key: { workspaceId, key: defaultCliSettingKey } },
    select: { value: true }
  });
  const result = defaultCliInputSchema.safeParse(setting?.value);
  return result.success ? result.data.providerId : null;
}

export async function readCliModels(db: Pick<Prisma.TransactionClient, 'systemSetting'>, workspaceId: string) {
  const setting = await db.systemSetting.findUnique({
    where: { workspaceId_key: { workspaceId, key: cliModelsSettingKey } },
    select: { value: true }
  });
  return readLocalCliModels(setting?.value);
}
