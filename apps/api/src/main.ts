import 'reflect-metadata';

import { agentInputAttachmentJsonMaxBytes, agentVideoAttachmentMaxBytes } from '@maxsocial/shared';
import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { loadServerEnv } from '@maxsocial/config';
import type { Response } from 'express';
import { ZodError } from 'zod';

import { AppModule } from './app.module.js';

@Catch(ZodError)
class ZodExceptionFilter implements ExceptionFilter {
  catch(exception: ZodError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const message = exception.issues.map((issue) => issue.message).filter(Boolean).join('；') || 'Invalid request payload.';
    response.status(400).json({ statusCode: 400, error: 'Bad Request', message });
  }
}

const env = loadServerEnv();
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  cors: true,
  bodyParser: false
});

app.useGlobalFilters(new ZodExceptionFilter());

app.setGlobalPrefix('');
app.useBodyParser('raw', {
  type: (request) => request.method === 'POST' && /^\/workspaces\/[^/?]+\/agent-input-video(?:\?|$)/.test(request.url ?? '') &&
    ['video/mp4', 'video/quicktime', 'video/webm'].includes(request.headers['content-type']?.split(';', 1)[0] ?? ''),
  limit: agentVideoAttachmentMaxBytes,
  inflate: false,
});
app.useBodyParser('json', {
  type: (request) => request.method === 'POST' && /^\/workspaces\/[^/?]+\/agent-input-attachments(?:\?|$)/.test(request.url ?? '') &&
    request.headers['content-type']?.split(';', 1)[0] === 'application/json',
  limit: agentInputAttachmentJsonMaxBytes,
});
app.useBodyParser('json', {
  type: (request) => request.method === 'POST' && /^\/workspaces\/[^/?]+\/creation-channels\/transcription\/transcribe(?:\?|$)/.test(request.url ?? '') &&
    request.headers['content-type']?.split(';', 1)[0] === 'application/json',
  limit: '16mb',
});
app.useBodyParser('json', { limit: '1mb' });
app.useBodyParser('urlencoded', { extended: true, limit: '1mb' });

const apiHost = process.env.MAXSOCIAL_API_HOST;
await (apiHost ? app.listen(env.API_PORT, apiHost) : app.listen(env.API_PORT));

console.log(`MaxSocial API listening on http://localhost:${env.API_PORT}`);
