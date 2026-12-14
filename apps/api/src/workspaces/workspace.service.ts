import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  AddWorkspaceMemberInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceMemberInput,
  WorkspaceRole
} from '@maxsocial/shared';

import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from './workspace-access.service.js';

@Injectable()
export class WorkspaceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService,
    @Inject(NotificationDeliveryService)
    private readonly notificationDelivery: NotificationDeliveryService
  ) {}

  async updateWorkspace(userId: string, workspaceId: string, input: UpdateWorkspaceInput) {
    const membership = await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const name = input.name.trim();

    const workspace = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { name }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'workspace.updated',
        entityType: 'Workspace',
        entityId: workspace.id,
        metadata: { fields: ['name'] }
      }
    });

    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      role: membership.role
    };
  }

  async listMembers(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            status: true
          }
        }
      },
      orderBy: [{ disabledAt: 'asc' }, { createdAt: 'asc' }]
    });

    return members.map((member) => this.toMemberRecord(member));
  }

  async addMember(userId: string, workspaceId: string, input: AddWorkspaceMemberInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      throw new NotFoundException('Invitee must register before they can be added to this workspace.');
    }

    if (user.status !== 'active') {
      throw new BadRequestException('Invitee account is not active.');
    }

    const existingMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: user.id
        }
      }
    });

    if (existingMember && !existingMember.disabledAt) {
      throw new ConflictException('User is already an active workspace member.');
    }

    const member = existingMember
      ? await this.prisma.workspaceMember.update({
          where: { id: existingMember.id },
          data: {
            role: input.role,
            disabledAt: null
          },
          include: { user: { select: { id: true, email: true, name: true, status: true } } }
        })
      : await this.prisma.workspaceMember.create({
          data: {
            workspaceId,
            userId: user.id,
            role: input.role
          },
          include: { user: { select: { id: true, email: true, name: true, status: true } } }
        });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: existingMember ? 'workspace.member_reactivated' : 'workspace.member_added',
        entityType: 'WorkspaceMember',
        entityId: member.id,
        metadata: { memberUserId: user.id, role: member.role }
      }
    });

    const notification = await this.prisma.notification.create({
      data: {
        workspaceId,
        userId: user.id,
        type: 'workspace.member_added',
        title: 'You were added to a workspace',
        body: 'Open MaxSocial to continue work with this team.',
        entityType: 'WorkspaceMember',
        entityId: member.id,
        metadata: { role: member.role }
      }
    });

    await this.notificationDelivery.enqueueForNotification(notification);

    return this.toMemberRecord(member);
  }

  async updateMember(
    userId: string,
    workspaceId: string,
    memberId: string,
    input: UpdateWorkspaceMemberInput
  ) {
    const actorMembership = await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const target = await this.prisma.workspaceMember.findFirst({
      where: { id: memberId, workspaceId },
      include: { user: { select: { id: true, email: true, name: true, status: true } } }
    });

    if (!target) {
      throw new NotFoundException('Workspace member not found.');
    }

    const nextRole = input.role ?? target.role;
    const disablingMember = input.disabled === true && !target.disabledAt;
    const enablingMember = input.disabled === false && Boolean(target.disabledAt);

    if (actorMembership.role !== 'owner' && (target.role === 'owner' || nextRole === 'owner')) {
      throw new ForbiddenException('Only workspace owners can manage owner membership.');
    }

    if (target.userId === userId && disablingMember) {
      throw new BadRequestException('You cannot disable your own membership.');
    }

    if ((target.role === 'owner' && nextRole !== 'owner') || (target.role === 'owner' && disablingMember)) {
      await this.ensureAnotherActiveOwner(workspaceId, target.id);
    }

    const member = await this.prisma.workspaceMember.update({
      where: { id: target.id },
      data: {
        role: nextRole,
        ...(input.disabled === undefined
          ? {}
          : {
              disabledAt: input.disabled ? new Date() : null
            })
      },
      include: { user: { select: { id: true, email: true, name: true, status: true } } }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'workspace.member_updated',
        entityType: 'WorkspaceMember',
        entityId: member.id,
        metadata: {
          role: input.role,
          disabled: input.disabled,
          enabled: enablingMember || undefined
        }
      }
    });

    return this.toMemberRecord(member);
  }

  private async ensureAnotherActiveOwner(workspaceId: string, excludedMemberId: string) {
    const ownerCount = await this.prisma.workspaceMember.count({
      where: {
        workspaceId,
        role: 'owner',
        disabledAt: null,
        id: { not: excludedMemberId }
      }
    });

    if (ownerCount < 1) {
      throw new BadRequestException('A workspace must keep at least one active owner.');
    }
  }

  private toMemberRecord(member: {
    id: string;
    role: WorkspaceRole;
    disabledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    user: {
      id: string;
      email: string;
      name: string;
      status: string;
    };
  }) {
    return {
      id: member.id,
      role: member.role,
      disabledAt: member.disabledAt,
      createdAt: member.createdAt,
      updatedAt: member.updatedAt,
      user: member.user
    };
  }
}
