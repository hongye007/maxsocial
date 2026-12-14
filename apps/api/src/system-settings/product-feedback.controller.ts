import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { productFeedbackInputSchema } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ProductFeedbackService } from './product-feedback.service.js';

@Controller('workspaces/:workspaceId/product-feedback')
export class ProductFeedbackController {
  constructor(@Inject(AuthService) private readonly auth: AuthService,
    @Inject(ProductFeedbackService) private readonly feedback: ProductFeedbackService) {}

  @Get()
  async list(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(request);
    return this.feedback.list(session.userId, workspaceId);
  }

  @Post()
  async create(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(request);
    return this.feedback.create(session.userId, workspaceId, parseBody(productFeedbackInputSchema, body));
  }
}
