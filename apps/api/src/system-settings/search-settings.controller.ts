import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@maxsocial/db';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { encryptCreationKey } from './creation-channel-connection.js';
import {
  DEFAULT_QIANFANG_BASE_URL,
  normalizeSearchBaseUrl,
  readWorkspaceSearchSettings,
  SEARCH_DEPTHS,
  SEARCH_PROVIDER_IDS,
  SEARCH_SETTINGS_KEY,
  serializeSearchSettings,
  type StoredSearchSettings
} from './search-settings.js';

const optionalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((val) => val === '' || /^https?:\/\/.+/.test(val), 'Must be a valid http(s) URL');

const saveSearchSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    provider: z.enum(SEARCH_PROVIDER_IDS).optional(),
    baseUrl: optionalUrlSchema.optional(),
    apiKey: z.string().trim().max(4096).optional(),
    clearApiKey: z.boolean().optional().default(false),
    depth: z.enum(SEARCH_DEPTHS).optional(),
    extractTopN: z.number().int().min(1).max(5).optional()
  })
  .strict();

const testSearchSettingsSchema = z
  .object({
    baseUrl: optionalUrlSchema.optional(),
    apiKey: z.string().trim().max(4096).optional(),
    query: z.string().trim().min(1).max(200).optional()
  })
  .strict();

@Controller()
export class SearchSettingsController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  @Get('workspaces/:workspaceId/search-settings')
  async getSearchSettings(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    await this.workspaceAccess.requireMembership(session.userId, workspaceId);
    const state = await readWorkspaceSearchSettings(this.prisma, workspaceId);
    return serializeSearchSettings(state);
  }

  @Patch('workspaces/:workspaceId/search-settings')
  async updateSearchSettings(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    await this.workspaceAccess.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = parseBody(saveSearchSettingsSchema, body);

    const scope = `workspace:${workspaceId}`;
    const existingRow = await this.prisma.systemSetting.findUnique({
      where: { scope_key: { scope, key: SEARCH_SETTINGS_KEY } }
    });
    const prev: StoredSearchSettings =
      existingRow?.value && typeof existingRow.value === 'object' && !Array.isArray(existingRow.value)
        ? (existingRow.value as StoredSearchSettings)
        : {};

    const next: StoredSearchSettings = {
      ...prev,
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.provider !== undefined ? { provider: input.provider } : {}),
      ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl ? normalizeSearchBaseUrl(input.baseUrl) : DEFAULT_QIANFANG_BASE_URL } : {}),
      ...(input.depth !== undefined ? { depth: input.depth } : {}),
      ...(input.extractTopN !== undefined ? { extractTopN: input.extractTopN } : {})
    };

    if (input.clearApiKey) {
      delete next.apiKeyEncrypted;
    } else if (input.apiKey && input.apiKey.trim()) {
      next.apiKeyEncrypted = encryptCreationKey(input.apiKey.trim());
    }

    const saved = await this.prisma.systemSetting.upsert({
      where: { scope_key: { scope, key: SEARCH_SETTINGS_KEY } },
      create: {
        workspaceId,
        scope,
        key: SEARCH_SETTINGS_KEY,
        value: next as unknown as Prisma.InputJsonObject
      },
      update: {
        value: next as unknown as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: session.userId,
        action: 'search_settings.updated',
        entityType: 'SystemSetting',
        entityId: saved.id,
        metadata: {
          provider: next.provider ?? 'qianfang',
          enabled: next.enabled ?? true,
          depth: next.depth ?? 'advanced',
          extractTopN: next.extractTopN ?? 3,
          apiKeyUpdated: Boolean(input.apiKey?.trim()),
          apiKeyCleared: Boolean(input.clearApiKey)
        }
      }
    });

    const state = await readWorkspaceSearchSettings(this.prisma, workspaceId);
    return serializeSearchSettings(state);
  }

  @Post('workspaces/:workspaceId/search-settings/test')
  async testSearchSettings(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    await this.workspaceAccess.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = parseBody(testSearchSettingsSchema, body ?? {});
    const state = await readWorkspaceSearchSettings(this.prisma, workspaceId);

    const baseUrl = normalizeSearchBaseUrl(input.baseUrl || state.baseUrl);
    const apiKey = (input.apiKey?.trim() || state.apiKey).trim();
    if (!apiKey) {
      return {
        ok: false,
        error: '请先填写千方数据 API Key 后再测试。'
      };
    }

    const query = input.query || 'OpenAI';
    const startedAt = Date.now();
    try {
      const response = await fetch(`${baseUrl}/v1/research`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey
        },
        body: JSON.stringify({
          query,
          maxResults: 3,
          extractTopN: 1,
          maxMarkdownChars: 1200,
          depth: 'basic'
        }),
        signal: AbortSignal.timeout(20_000)
      });
      const latencyMs = Date.now() - startedAt;
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        data?: {
          count?: number;
          providersUsed?: string[];
          results?: Array<{ title?: string; url?: string; markdown?: string }>;
        };
        billing?: { remaining_balance_cents?: number };
      } | null;

      if (!response.ok) {
        return {
          ok: false,
          latencyMs,
          error: payload?.message || `HTTP ${response.status}`
        };
      }

      const first = payload?.data?.results?.[0];
      return {
        ok: true,
        latencyMs,
        count: payload?.data?.count ?? payload?.data?.results?.length ?? 0,
        providersUsed: payload?.data?.providersUsed ?? [],
        remainingBalanceCents: payload?.billing?.remaining_balance_cents ?? null,
        sampleTitle: first?.title ?? null,
        sampleMarkdownChars: first?.markdown?.length ?? 0
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : '搜索服务连接失败'
      };
    }
  }
}
