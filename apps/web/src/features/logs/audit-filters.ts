import type { AuditHistoryFilters } from '@maxsocial/shared';

export const auditTimePresets = ['all', 'today', '7d', '30d', 'custom'] as const;
export type AuditTimePreset = typeof auditTimePresets[number];
export const emptyAuditFilters = { page: 1, search: '', action: '', actorId: '', entityType: '', from: '', to: '' };
export type AuditFilters = typeof emptyAuditFilters;

function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function auditDateRange(preset: Exclude<AuditTimePreset, 'custom'>, now = new Date()) {
  if (preset === 'all') return { from: '', to: '' };
  const start = new Date(now);
  start.setDate(start.getDate() - (preset === '7d' ? 6 : preset === '30d' ? 29 : 0));
  return { from: localDate(start), to: localDate(now) };
}

export function auditQuery(filters: AuditFilters): AuditHistoryFilters {
  const { from, to, ...query } = filters;
  const end = to ? new Date(`${to}T00:00:00`) : null;
  end?.setDate(end.getDate() + 1);
  return { ...query,
    ...(from ? { fromAt: new Date(`${from}T00:00:00`).toISOString() } : {}),
    ...(end ? { beforeAt: end.toISOString() } : {})
  };
}

export function hasAuditFilters(filters: AuditFilters) {
  return Boolean(filters.search || filters.action || filters.actorId || filters.entityType || filters.from || filters.to);
}
