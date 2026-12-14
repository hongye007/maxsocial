import { z } from 'zod';
import { presentationModeSchema, remotionShotRevisionSchema, remotionStyleChoiceSchema, remotionTemplateChoiceSchema, soundDesignOptionSchema } from '@maxsocial/shared';

export const remotionApprovalSchema = z.object({
  draftTaskId: z.string().min(1), revisionId: z.string().min(1),
  narrationConfirmed: z.literal(true), styleConfirmed: z.literal(true),
  reuseVoiceFromTaskId: z.string().min(1).optional(),
  targetTemplate: remotionTemplateChoiceSchema.optional(), shotRevision: remotionShotRevisionSchema.optional(),
  style: remotionStyleChoiceSchema.optional(),
  soundDesign: soundDesignOptionSchema.optional(),
  presentationMode: presentationModeSchema.optional(),
  autoFetchBroll: z.boolean().optional(),
  aspect: z.enum(['9:16', '4:5', '16:9']).optional(),
}).strict().refine(value => !value.shotRevision || Boolean(value.reuseVoiceFromTaskId), {
  message: 'Shot revisions require an approved production and its narration.',
});
