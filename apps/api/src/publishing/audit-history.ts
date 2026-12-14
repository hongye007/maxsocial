import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import type { AuditHistoryFilters } from '@maxsocial/shared';

export function auditHistoryWhere(workspaceId: string, filters: AuditHistoryFilters): Prisma.AuditEventWhereInput {
  if ((filters.from && filters.to && filters.from > filters.to) ||
    (filters.fromAt && filters.beforeAt && Date.parse(filters.fromAt) >= Date.parse(filters.beforeAt))) {
    throw new BadRequestException('The start date must be on or before the end date.');
  }
  return {
    workspaceId,
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.actorId ? { actorUserId: filters.actorId === '__system__' ? null : filters.actorId } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.search ? { OR: [
      { action: { contains: filters.search, mode: 'insensitive' } },
      { entityType: { contains: filters.search, mode: 'insensitive' } },
      { entityId: { contains: filters.search, mode: 'insensitive' } },
      { actor: { name: { contains: filters.search, mode: 'insensitive' } } },
      ...(filters.searchActions?.length ? [{ action: { in: filters.searchActions } }] : [])
    ] } : {}),
    ...(filters.from || filters.to || filters.fromAt || filters.beforeAt ? { createdAt: {
      ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00.000Z`) } : {}),
      ...(filters.to ? { lte: new Date(`${filters.to}T23:59:59.999Z`) } : {}),
      ...(filters.fromAt ? { gte: new Date(filters.fromAt) } : {}),
      ...(filters.beforeAt ? { lt: new Date(filters.beforeAt) } : {})
    } } : {})
  };
}
