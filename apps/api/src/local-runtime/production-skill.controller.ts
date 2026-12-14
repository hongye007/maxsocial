import { Body, Controller, Get, Inject, Param, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { builtinFilmThemes, motionSkillCapability, motionSkillRelease, motionSkillSettingKey } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseBody } from '../http/parse-body.js';
import { findRemotionRuntime } from '../creator-projects/remotion-production.js';

const toggleSchema = z.object({ enabled: z.boolean() }).strict();
const scopeOf = (workspaceId: string) => `workspace:${workspaceId}`;

/** Workspace switch for the built-in maxsocial-motion production Skill ("定制" / "创意" tiers). */
@Controller('workspaces/:workspaceId/production-skill')
export class ProductionSkillController {
  constructor(@Inject(AuthService) private auth: AuthService, @Inject(PrismaService) private db: PrismaService,
    @Inject(WorkspaceAccessService) private access: WorkspaceAccessService) {}

  @Get()
  async read(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const userId = (await this.auth.requireSession(req)).userId;
    const membership = await this.access.requireMembership(userId, workspaceId);
    return this.state(workspaceId, ['owner', 'admin'].includes(membership.role));
  }

  @Patch()
  async update(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const userId = (await this.auth.requireSession(req)).userId;
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin']);
    const { enabled } = parseBody(toggleSchema, body);
    await this.db.$transaction(async tx => {
      // Rows written before this endpoint used a non-workspace scope; replace them with the canonical one.
      await tx.systemSetting.deleteMany({ where: { workspaceId, key: motionSkillSettingKey } });
      if (enabled) await tx.systemSetting.create({ data: { workspaceId, scope: scopeOf(workspaceId), key: motionSkillSettingKey, value: { enabled: true } } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'production_skill.toggled', entityType: 'SystemSetting',
        metadata: { key: motionSkillSettingKey, enabled, skill: motionSkillRelease.id, version: motionSkillRelease.version } } });
    });
    return this.state(workspaceId, true);
  }

  private async state(workspaceId: string, canManage: boolean) {
    const runtime = await findRemotionRuntime(this.db, workspaceId);
    return {
      enabled: true,
      // Whether an online Runtime can execute the Skill; always enabled by default.
      runtimeReady: Boolean(runtime && Array.isArray(runtime.capabilities) && runtime.capabilities.includes(motionSkillCapability)),
      canManage,
      skill: { id: motionSkillRelease.id, name: motionSkillRelease.nameZh, version: motionSkillRelease.version },
      themes: builtinFilmThemes.map(theme => ({ id: theme.id, name: theme.name, description: theme.description }))
    };
  }
}
