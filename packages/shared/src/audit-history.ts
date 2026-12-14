import { z } from 'zod';

export const auditHistoryFiltersSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  search: z.string().trim().max(120).optional(),
  searchActions: z.preprocess(value => typeof value === 'string' ? [value] : value, z.array(z.string().min(1).max(120)).max(100).optional()),
  action: z.string().trim().min(1).max(120).optional(),
  actorId: z.string().trim().min(1).max(120).optional(),
  entityType: z.string().trim().min(1).max(100).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  fromAt: z.string().datetime({ offset: true }).optional(),
  beforeAt: z.string().datetime({ offset: true }).optional()
}).refine(value => !((value.from || value.to) && (value.fromAt || value.beforeAt)), { message: 'Use dates or timestamps, not both.' });

export type AuditHistoryFilters = z.infer<typeof auditHistoryFiltersSchema>;
export type AuditHistoryOptions = {
  actions: string[];
  entityTypes: string[];
  actors: Array<{ id: string | null; name: string | null }>;
};
