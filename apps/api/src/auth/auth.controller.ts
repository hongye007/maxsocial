import { Body, Controller, Get, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  loginInputSchema,
  mockGoogleCallbackInputSchema,
  registerInputSchema
} from '@maxsocial/shared';

import { parseBody } from '../http/parse-body.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('register')
  register(@Req() request: Request, @Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    return this.authService.register(parseBody(registerInputSchema, body), response, request.ip);
  }

  @Post('login')
  login(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    return this.authService.login(parseBody(loginInputSchema, body), response);
  }

  @Post('logout')
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.authService.logout(request, response);
  }

  @Post('providers/google/mock-callback')
  mockGoogleCallback(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    return this.authService.mockGoogleCallback(parseBody(mockGoogleCallbackInputSchema, body), response);
  }

  @Get('me')
  me(@Req() request: Request) {
    return this.authService.getMe(request);
  }
}
