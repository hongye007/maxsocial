import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type { CreateSkillInput, SetVirtualTeamRoleSkillsInput, UpdateSkillInput } from '@maxsocial/shared';

import { builtinCreationSkills } from './builtin-skills.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

type RoleWithSkills = Prisma.VirtualTeamRoleGetPayload<{
  include: {
    skills: {
      include: {
        skill: {
          include: typeof skillBindingCountInclude;
        };
      };
    };
  };
}>;

const skillBindingCountInclude = {
  _count: {
    select: {
      roleBindings: true
    }
  }
} satisfies Prisma.SkillInclude;

type SkillWithBindingCount = Prisma.SkillGetPayload<{
  include: typeof skillBindingCountInclude;
}>;

@Injectable()
export class SkillService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async createSkill(userId: string, input: CreateSkillInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'operator']);

    const slug = input.slug ?? slugifySkillName(input.name);
    const skill = await this.createSkillRecord(input, slug);

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'skill.created',
        entityType: 'Skill',
        entityId: skill.id,
        metadata: {
          slug: skill.slug,
          source: skill.source,
          plaintextSecretStored: false
        }
      }
    });

    return toSkillDetailResponse(skill);
  }

  private async createSkillRecord(input: CreateSkillInput, slug: string) {
    try {
      return await this.prisma.skill.create({
        include: skillBindingCountInclude,
        data: {
          workspaceId: input.workspaceId,
          name: input.name.trim(),
          slug,
          description: input.description?.trim() || null,
          content: input.content.trim(),
          source: input.source,
          tags: input.tags,
          metadata: input.metadata === undefined ? undefined : (input.metadata as Prisma.InputJsonObject)
        }
      });
    } catch (caught) {
      if (caught instanceof Prisma.PrismaClientKnownRequestError && caught.code === 'P2002') {
        throw new ConflictException('A skill with this slug already exists in the workspace.');
      }
      throw caught;
    }
  }

  async listBuiltinSkills(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return builtinCreationSkills;
  }

  async listSkills(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const skills = await this.prisma.skill.findMany({
      where: { workspaceId, OR:[{source:{not:'package_registry'}},{source:'package_registry',metadata:{path:['active'],equals:true}}] },
      include: skillBindingCountInclude,
      orderBy: { createdAt: 'desc' }
    });

    return skills.map(toSkillSummaryResponse);
  }

  async getSkill(userId: string, workspaceId: string, skillId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const skill = await this.prisma.skill.findFirst({
      where: { id: skillId, workspaceId },
      include: skillBindingCountInclude
    });

    if (!skill) {
      throw new NotFoundException('Skill not found.');
    }

    return toSkillDetailResponse(skill);
  }

  async updateSkill(userId: string, workspaceId: string, skillId: string, input: UpdateSkillInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const existing = await this.prisma.skill.findFirst({
      where: { id: skillId, workspaceId }
    });

    if (!existing) {
      throw new NotFoundException('Skill not found.');
    }
    if(['builtin_registry','package_registry'].includes(existing.source))throw new ConflictException('已锁定的 Skill 不支持直接编辑，请安装新版本。');

    const skill = await this.prisma.skill.update({
      where: { id: skillId },
      include: skillBindingCountInclude,
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.content !== undefined ? { content: input.content.trim() } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.metadata !== undefined
          ? {
              metadata:
                input.metadata === null
                  ? Prisma.JsonNull
                  : (input.metadata as Prisma.InputJsonObject)
            }
          : {})
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'skill.updated',
        entityType: 'Skill',
        entityId: skill.id,
        metadata: {
          slug: skill.slug,
          source: skill.source,
          changedFields: Object.keys(input).sort(),
          contentChanged: input.content !== undefined,
          plaintextSecretStored: false
        }
      }
    });

    return toSkillDetailResponse(skill);
  }

  async setVirtualTeamRoleSkills(
    userId: string,
    workspaceId: string,
    roleId: string,
    input: SetVirtualTeamRoleSkillsInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const role = await this.prisma.virtualTeamRole.findFirst({
      where: {
        id: roleId,
        virtualTeam: { workspaceId }
      },
      select: {
        id: true,
        virtualTeamId: true,
        role: true
      }
    });

    if (!role) {
      throw new NotFoundException('Virtual team role not found.');
    }

    const skillIds = [...new Set(input.skillIds)];
    if (skillIds.length > 0) {
      const skills = await this.prisma.skill.findMany({
        where: {
          workspaceId,
          id: { in: skillIds }
        },
        select: { id: true }
      });
      if (skills.length !== skillIds.length) {
        throw new BadRequestException('Every skillId must belong to this workspace.');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.virtualTeamRoleSkill.deleteMany({
        where: { virtualTeamRoleId: roleId }
      });

      if (skillIds.length > 0) {
        await tx.virtualTeamRoleSkill.createMany({
          data: skillIds.map((skillId) => ({
            virtualTeamRoleId: roleId,
            skillId
          }))
        });
      }

      return tx.virtualTeamRole.findUniqueOrThrow({
        where: { id: roleId },
        include: {
          skills: {
            include: {
              skill: {
                include: skillBindingCountInclude
              }
            },
            orderBy: { createdAt: 'asc' }
          }
        }
      });
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'virtual_team_role.skills_updated',
        entityType: 'VirtualTeamRole',
        entityId: roleId,
        metadata: {
          virtualTeamId: role.virtualTeamId,
          role: role.role,
          skillIds
        }
      }
    });

    return toRoleWithSkillsResponse(updated);
  }
}

function slugifySkillName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!slug) {
    throw new BadRequestException('Skill name must contain at least one letter or number.');
  }

  return slug;
}

function toSkillSummaryResponse(skill: SkillWithBindingCount) {
  return {
    id: skill.id,
    workspaceId: skill.workspaceId,
    name: skill.name,
    slug: skill.slug,
    description: skill.description,
    source: skill.source,
    tags: skill.tags,
    metadata: skill.metadata,
    roleBindingCount: skill._count.roleBindings,
    createdAt: skill.createdAt,
    updatedAt: skill.updatedAt
  };
}

function toSkillDetailResponse(skill: SkillWithBindingCount) {
  return {
    ...toSkillSummaryResponse(skill),
    content: skill.content,
    metadata: skill.metadata
  };
}

function toRoleWithSkillsResponse(role: RoleWithSkills) {
  return {
    id: role.id,
    virtualTeamId: role.virtualTeamId,
    role: role.role,
    name: role.name,
    instructions: role.instructions,
    enabled: role.enabled,
    skills: role.skills.map((binding) => toSkillSummaryResponse(binding.skill)),
    createdAt: role.createdAt,
    updatedAt: role.updatedAt
  };
}
