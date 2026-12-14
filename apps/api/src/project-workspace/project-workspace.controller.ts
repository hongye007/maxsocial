import { Controller, Get, Headers, Inject, Param, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AuthService } from '../auth/auth.service.js';
import { ProjectWorkspaceService } from './project-workspace.service.js';

@Controller('workspaces/:workspaceId/projects/:projectId/workspace')
export class ProjectWorkspaceController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ProjectWorkspaceService) private readonly projectWorkspace: ProjectWorkspaceService
  ) {}

  @Get()
  async getWorkspace(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Headers('if-none-match') ifNoneMatch?: string
  ) {
    const session = await this.authService.requireSession(request);
    const workspace = await this.projectWorkspace.getWorkspace(session.userId, workspaceId, projectId);
    const etag = `"${workspace.viewDigest}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'private, no-cache');
    response.setHeader('Vary', 'Cookie, Authorization');
    if (ifNoneMatch?.split(',').map((value) => value.trim()).includes(etag)) {
      response.status(304);
      return;
    }
    return workspace;
  }
}
