import { z } from 'zod';

export const projectMediaMaxBytes = 32 * 1024 * 1024;
export const projectMediaCapability = 'project_media_v1';
export const projectMediaPinSchema = z.object({
  versionId: z.string().min(1),
  filename: z.string().min(1).max(240),
  contentType: z.enum(['image/png', 'image/jpeg']),
  byteSize: z.number().int().positive().max(projectMediaMaxBytes),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  description: z.string().max(600).optional()
}).strict();
export const projectMediaPinsSchema = z.array(projectMediaPinSchema).max(30).refine(
  pins => pins.reduce((sum, pin) => sum + pin.byteSize, 0) <= 128 * 1024 * 1024 &&
    new Set(pins.map(pin => pin.versionId)).size === pins.length,
  'Project media must be unique and total at most 128 MiB.'
);
export type ProjectMediaPin = z.infer<typeof projectMediaPinSchema>;
export const projectMaterialInventorySchema = z.array(z.object({
  versionId: z.string().min(1), name: z.string().min(1).max(100),
  kind: z.enum(['interface','reference','result','unknown']),
  description: z.string().max(600), limitation: z.string().max(400), suggestedUse: z.string().max(400)
}).strict()).max(30);
