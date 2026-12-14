import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  addWorkspaceMemberInputSchema,
  updateWorkspaceInputSchema,
  updateWorkspaceMemberInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { WorkspaceService } from './workspace.service.js';

@Controller('workspaces')
export class WorkspaceController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(WorkspaceService) private readonly workspaceService: WorkspaceService
  ) {}

  @Get()
  list(@Req() request: Request) {
    return this.authService.listWorkspaces(request);
  }

  @Patch(':workspaceId')
  async update(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.workspaceService.updateWorkspace(
      session.userId,
      workspaceId,
      parseBody(updateWorkspaceInputSchema, body)
    );
  }

  @Get(':workspaceId/members')
  async listMembers(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.workspaceService.listMembers(session.userId, workspaceId);
  }

  @Post(':workspaceId/members')
  async addMember(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.workspaceService.addMember(
      session.userId,
      workspaceId,
      parseBody(addWorkspaceMemberInputSchema, body)
    );
  }

  @Patch(':workspaceId/members/:memberId')
  async updateMember(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('memberId') memberId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.workspaceService.updateMember(
      session.userId,
      workspaceId,
      memberId,
      parseBody(updateWorkspaceMemberInputSchema, body)
    );
  }
}
