import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  createSkillInputSchema,
  setVirtualTeamRoleSkillsInputSchema,
  updateSkillInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { SkillService } from './skill.service.js';

@Controller()
export class SkillController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(SkillService) private readonly skillService: SkillService
  ) {}

  @Post('skills')
  async createSkill(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.skillService.createSkill(session.userId, parseBody(createSkillInputSchema, body));
  }

  @Get('workspaces/:workspaceId/builtin-skills')
  async listBuiltinSkills(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.skillService.listBuiltinSkills(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/skills')
  async listSkills(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.skillService.listSkills(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/skills/:skillId')
  async getSkill(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('skillId') skillId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.skillService.getSkill(session.userId, workspaceId, skillId);
  }

  @Patch('workspaces/:workspaceId/skills/:skillId')
  async updateSkill(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('skillId') skillId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.skillService.updateSkill(
      session.userId,
      workspaceId,
      skillId,
      parseBody(updateSkillInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/virtual-team-roles/:roleId/skills')
  async setVirtualTeamRoleSkills(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.skillService.setVirtualTeamRoleSkills(
      session.userId,
      workspaceId,
      roleId,
      parseBody(setVirtualTeamRoleSkillsInputSchema, body)
    );
  }
}
