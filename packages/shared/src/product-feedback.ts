import { z } from 'zod';

export const productFeedbackInputSchema = z.object({
  category: z.enum(['problem', 'suggestion', 'other']),
  content: z.string().trim().min(5).max(5000),
  appVersion: z.string().trim().min(1).max(80),
  buildId: z.string().trim().min(1).max(120)
}).strict();
export type ProductFeedbackInput = z.infer<typeof productFeedbackInputSchema>;
export type ProductFeedbackRecord = ProductFeedbackInput & { id: string; createdAt: string };
