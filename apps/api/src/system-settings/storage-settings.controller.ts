import { BadRequestException, Body, Controller, Get, Header, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseBody } from '../http/parse-body.js';
import { decryptCreationKey, encryptCreationKey } from './creation-channel-connection.js';

import { driveAuthorizationUrl, driveOAuthConfig, driveRequest, driveToken, testR2Bucket } from './cloud-storage-connection.js';
import { envS3Config, testS3Bucket } from './s3-storage.js';
import { storageInventory } from './storage-inventory.js';

const route = 'workspaces/:workspaceId/storage-settings';
const key = 'storage.settings';
const driveKey = 'storage.drive_oauth';
const folderMime = 'application/vnd.google-apps.folder';
const states = new Map<string, { workspaceId: string; userId: string; verifier: string; expires: number }>();
const folderSchema = z.object({ folderId: z.string().regex(/^[A-Za-z0-9_-]{1,240}$/) }).strict();
const page = z.coerce.number().int().min(1).max(100_000).default(1);
const inventoryQuery = z.object({
  page, filePage: page, projectId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/).optional()
}).strict();

const providerSchema = z.object({
  endpoint: z.string().trim().max(500).optional(),
  bucket: z.string().trim().max(160).optional(),
  region: z.string().trim().max(80).optional(),
  publicBaseUrl: z.string().trim().max(500).optional(),
  accessKeyId: z.string().trim().max(240).optional(),
  secretAccessKey: z.string().max(4096).optional(),
  folderId: z.string().trim().max(240).optional(),
  clientId: z.string().trim().max(240).optional(),
  clientSecret: z.string().max(4096).optional()
}).strict();
const schema = z.object({
  localPath: z.string().trim().max(1000).default(''),
  defaultProvider: z.enum(['r2', 's3', 'drive']).default('r2'),
  providers: z.object({
    r2: providerSchema.default({}),
    s3: providerSchema.default({}),
    drive: providerSchema.default({})
  }).default({ r2: {}, s3: {}, drive: {} })
}).strict();

@Controller()
export class StorageSettingsController {
  constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(PrismaService) private readonly prisma: PrismaService, @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService) {}

  @Get(route)
  async get(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireMembership(session.userId, workspaceId);
    const row = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
    const legacy = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: 'storage.cloud_default' } } });
    const parsed = schema.safeParse(row?.value ?? { defaultProvider: (legacy?.value as { defaultProvider?: string } | null)?.defaultProvider ?? 'r2' });
    // R2 is the safe built-in cloud default; the setting remains workspace-scoped
    // and PATCHing either option still enforces a single selected provider.
    const value = parsed.success ? parsed.data : schema.parse({});
    for (const provider of ['r2', 's3', 'drive'] as const) {
      const details = value.providers[provider] as Record<string, string | undefined>;
      for (const field of ['secretAccessKey', 'clientSecret']) {
        if (details[field]) {
          try { decryptCreationKey(details[field]!); details[field] = 'configured'; } catch { details[field] = ''; }
        }
      }
    }
    const serverS3 = envS3Config();
    return {
      ...value,
      serverCloudStorage: serverS3 ? { configured: true, provider: serverS3.provider, bucket: serverS3.bucket } : { configured: false },
      drive: { available: Boolean(driveOAuthConfig()), authorized: Boolean(await this.driveCredential(workspaceId)) }
    };
  }

  @Get(route + '/inventory')
  @Header('Cache-Control', 'private, no-store')
  async inventory(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireMembership(session.userId, workspaceId);
    const parsed = inventoryQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException('Invalid storage inventory query.');
    const { page, projectId, filePage } = parsed.data;
    return storageInventory(this.prisma, workspaceId, page, projectId, filePage);
  }

  private async driveCredential(workspaceId: string) {
    const row = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: driveKey } } });
    const parsed = z.object({ refreshToken: z.string() }).safeParse(row?.value);
    return parsed.success ? parsed.data.refreshToken : undefined;
  }

  private async driveAccessToken(workspaceId: string) {
    const encrypted = await this.driveCredential(workspaceId);
    if (!encrypted) throw new Error('drive_reconnect');
    const token = await driveToken({ refresh_token: decryptCreationKey(encrypted), grant_type: 'refresh_token' });
    return token.access_token!;
  }

  @Post(route + '/drive/authorize')
  async authorizeDrive(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const config = driveOAuthConfig();
    if (!config) throw new BadRequestException('Google Drive OAuth is not configured on this server.');
    for (const [state, entry] of states) if (entry.expires < Date.now()) states.delete(state);
    if (states.size >= 500) throw new BadRequestException('Too many pending authorizations. Try again in a few minutes.');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    states.set(state, { workspaceId, userId: session.userId, verifier, expires: Date.now() + 5 * 60 * 1000 });
    return { url: driveAuthorizationUrl(config, state, verifier) };
  }

  @Get('storage-settings/drive/callback')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async driveCallback(@Query('state') state?: string, @Query('code') code?: string) {
    const entry = state ? states.get(state) : undefined;
    if (state) states.delete(state);
    if (!entry || entry.expires < Date.now() || typeof code !== 'string' || !code) return 'Google Drive 授权未完成，请返回 MaxSocial 重试。';
    const { workspaceId, userId, verifier } = entry;
    try {
      await this.access.requireRole(userId, workspaceId, ['owner', 'admin']);
      const config = driveOAuthConfig();
      if (!config) throw new Error('drive_not_configured');
      const token = await driveToken({ code, code_verifier: verifier, redirect_uri: config.redirect_uri, grant_type: 'authorization_code' });
      if (!token.refresh_token) throw new Error('drive_reconnect');
      const value = { refreshToken: encryptCreationKey(token.refresh_token) };
      await this.prisma.$transaction(async tx => {
        await tx.systemSetting.upsert({ where: { workspaceId_key: { workspaceId, key: driveKey } }, create: { workspaceId, scope: `workspace:${workspaceId}`, key: driveKey, value }, update: { value } });
        await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'storage.drive_authorized', entityType: 'SystemSetting' } });
      });
      return 'Google Drive 已授权。请返回 MaxSocial，点击「刷新授权状态」。';
    } catch { return 'Google Drive 授权失败，请返回 MaxSocial 重新连接。'; }
  }

  @Post(route + '/drive/folder')
  async createDriveFolder(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    try {
      const token = await this.driveAccessToken(workspaceId);
      const folder = await driveRequest<{ id: string }>(token, 'files?fields=id', { name: 'MaxSocial', mimeType: folderMime });
      await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'storage.drive_folder_created', entityType: 'SystemSetting' } });
      return { folderId: folder.id };
    } catch { throw new BadRequestException('Unable to create the Drive folder. Check your Google Drive authorization.'); }
  }

  @Post(route + '/:provider/test')
  async test(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('provider') provider: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    if (provider !== 'r2' && provider !== 's3' && provider !== 'drive') throw new BadRequestException('Unknown cloud provider.');
    const draft = provider === 'drive' ? parseBody(folderSchema, body) : parseBody(providerSchema, body);
    let reason = '';
    try {
      if (provider === 'drive') {
        const token = await this.driveAccessToken(workspaceId);
        const folder = await driveRequest<{ mimeType: string; trashed?: boolean; capabilities?: { canAddChildren?: boolean } }>(token,
          `files/${draft.folderId}?fields=mimeType,trashed,capabilities(canAddChildren)&supportsAllDrives=true`);
        if (folder.mimeType !== folderMime || folder.trashed || !folder.capabilities?.canAddChildren) throw new Error('drive_folder_unwritable');
      } else if (provider === 's3') {
        const { endpoint, bucket, region, accessKeyId, secretAccessKey } = parseBody(providerSchema, body);
        const row = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
        const saved = schema.safeParse(row?.value);
        const encrypted = saved.success ? saved.data.providers.s3.secretAccessKey : undefined;
        const secret = secretAccessKey && secretAccessKey !== 'configured' ? secretAccessKey : encrypted ? decryptCreationKey(encrypted) : '';
        if (!endpoint || !bucket || !accessKeyId || !secret) throw new Error('s3_config_invalid');
        await testS3Bucket({ endpoint, bucket, region: region || 'us-east-1', accessKeyId, secretAccessKey: secret });
      } else {
        const { endpoint, bucket, accessKeyId, secretAccessKey } = parseBody(providerSchema, body);
        const row = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
        const saved = schema.safeParse(row?.value);
        const encrypted = saved.success ? saved.data.providers.r2.secretAccessKey : undefined;
        const secret = secretAccessKey && secretAccessKey !== 'configured' ? secretAccessKey : encrypted ? decryptCreationKey(encrypted) : '';
        if (!endpoint || !bucket || !accessKeyId || !secret) throw new Error('r2_config_invalid');
        await testR2Bucket({ endpoint, bucket, accessKeyId, secret });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      reason = /^(?:(?:r2|s3)_config_invalid|drive_(?:reconnect|not_configured|scope_missing|folder_unwritable)|(?:r2|s3|drive)_http_[0-9]{3})$/.test(code) ? code : 'connection_failed';
    }
    const ok = !reason;
    await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'storage.connection_tested', entityType: 'SystemSetting', metadata: { provider, ok, reason } } });
    return { ok, reason };
  }

  @Patch(route)
  async save(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const value = parseBody(schema, body);
    const existing = await this.prisma.systemSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
    const old = schema.safeParse(existing?.value);
    for (const provider of ['r2', 's3', 'drive'] as const) {
      const details = value.providers[provider] as Record<string, string | undefined>;
      const previous = old.success ? old.data.providers[provider] as Record<string, string | undefined> : {};
      for (const field of ['secretAccessKey', 'clientSecret']) {
        if (details[field] && details[field] !== 'configured') details[field] = encryptCreationKey(details[field]!);
        else details[field] = previous[field];
      }
    }
    await this.prisma.$transaction(async tx => {
      await tx.systemSetting.upsert({ where: { workspaceId_key: { workspaceId, key } }, create: { workspaceId, scope: `workspace:${workspaceId}`, key, value }, update: { value } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'storage.cloud_default_updated', entityType: 'SystemSetting', metadata: { defaultProvider: value.defaultProvider } } });
    });
    return this.get(req, workspaceId);
  }
}
