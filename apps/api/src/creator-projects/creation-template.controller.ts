import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { CreationTemplateService } from './creation-template.service.js';

@Controller('workspaces/:workspaceId/creation-templates')
export class CreationTemplateController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CreationTemplateService) private readonly templates: CreationTemplateService,
  ) {}

  @Get()
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    return this.templates.list((await this.auth.requireSession(req)).userId, workspaceId);
  }

  @Post()
  async create(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    return this.templates.create((await this.auth.requireSession(req)).userId, workspaceId, body);
  }

  @Patch(':slug')
  async update(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('slug') slug: string,
    @Body() body: unknown,
  ) {
    return this.templates.update((await this.auth.requireSession(req)).userId, workspaceId, slug, body);
  }

  @Delete(':slug')
  async remove(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('slug') slug: string) {
    return this.templates.remove((await this.auth.requireSession(req)).userId, workspaceId, slug);
  }
}
