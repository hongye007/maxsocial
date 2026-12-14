import { Inject, Injectable } from '@nestjs/common';
import type { ProductFeedbackInput } from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

@Injectable()
export class ProductFeedbackService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService) {}

  async list(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    return this.prisma.productFeedback.findMany({ where: { workspaceId, userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20,
      select: { id: true, category: true, content: true, appVersion: true, buildId: true, createdAt: true } });
  }

  async create(userId: string, workspaceId: string, input: ProductFeedbackInput) {
    await this.access.requireMembership(userId, workspaceId);
    return this.prisma.$transaction(async tx => {
      const feedback = await tx.productFeedback.create({ data: { ...input, workspaceId, userId },
        select: { id: true, category: true, content: true, appVersion: true, buildId: true, createdAt: true } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'product_feedback.created',
        entityType: 'ProductFeedback', entityId: feedback.id, metadata: { category: input.category, appVersion: input.appVersion } } });
      return feedback;
    });
  }
}
