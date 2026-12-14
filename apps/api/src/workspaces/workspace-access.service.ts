import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { WorkspaceRole } from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';

@Injectable()
export class WorkspaceAccessService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async requireMembership(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      }
    });

    if (!membership || membership.disabledAt) {
      throw new ForbiddenException('Workspace access denied.');
    }

    return membership;
  }

  async requireRole(userId: string, workspaceId: string, allowedRoles: WorkspaceRole[]) {
    const membership = await this.requireMembership(userId, workspaceId);

    if (!allowedRoles.includes(membership.role)) {
      throw new ForbiddenException('Workspace role is not allowed for this action.');
    }

    return membership;
  }
}
