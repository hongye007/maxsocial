import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import type { Prisma } from '@maxsocial/db';
import {
  customChannelDeliveryConfigSchema,
  customChannelFormatSpecSchema,
  customChannelPresets,
  renderCustomChannelOutput,
  renderCustomChannelPath,
  renderCustomChannelTemplate,
  validateCustomChannelContent,
  type CreateCustomChannelInput,
  type CustomChannelContentInput,
  type CustomChannelDeliveryConfig,
  type CustomChannelFormatSpec,
  type CustomChannelPublishInput,
  type UpdateCustomChannelInput
} from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { decryptCreationKey, encryptCreationKey } from '../system-settings/creation-channel-connection.js';

function assertHttpUrl(value: string | undefined, label: string): string {
  if (!value?.trim()) throw new BadRequestException(`${label} is required.`);
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new BadRequestException(`${label} must be a valid URL.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new BadRequestException(`${label} must use http or https.`);
  }
  return parsed.toString();
}

function serializeDefinition(row: {
  id: string;
  workspaceId: string;
  channelId: string | null;
  slug: string;
  name: string;
  description: string | null;
  deliveryProtocol: string;
  version: number;
  formatSpec: unknown;
  deliveryConfig: unknown;
  secretEncrypted: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    channelId: row.channelId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    deliveryProtocol: row.deliveryProtocol,
    version: row.version,
    formatSpec: customChannelFormatSpecSchema.parse(row.formatSpec),
    deliveryConfig: customChannelDeliveryConfigSchema.parse(row.deliveryConfig),
    secretConfigured: Boolean(row.secretEncrypted),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

@Injectable()
export class CustomChannelsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService
  ) {}

  listPresets() {
    return customChannelPresets;
  }

  async list(userId: string, workspaceId: string, includeArchived = false) {
    await this.access.requireMembership(userId, workspaceId);
    const rows = await this.prisma.customChannelDefinition.findMany({
      where: { workspaceId, ...(includeArchived ? {} : { status: 'active' }) },
      orderBy: [{ createdAt: 'desc' }]
    });
    return rows.map(serializeDefinition);
  }

  async get(userId: string, workspaceId: string, id: string) {
    await this.access.requireMembership(userId, workspaceId);
    const row = await this.prisma.customChannelDefinition.findFirst({ where: { id, workspaceId } });
    if (!row) throw new NotFoundException('Custom channel not found.');
    return serializeDefinition(row);
  }

  async create(userId: string, workspaceId: string, input: CreateCustomChannelInput) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const existing = await this.prisma.customChannelDefinition.findUnique({
      where: { workspaceId_slug: { workspaceId, slug: input.slug } }
    });
    if (existing) {
      throw new ConflictException(`Custom channel slug "${input.slug}" already exists in this workspace.`);
    }

    const secretEncrypted = input.secret?.trim() ? encryptCreationKey(input.secret.trim()) : null;
    const connectionMode = input.deliveryProtocol === 'manual_handoff' ? 'manual' : 'api_key';
    const publishingMode = input.deliveryProtocol === 'manual_handoff' ? 'manual_package' : 'automatic';
    const authStatus = input.deliveryProtocol === 'manual_handoff' ? 'manual' : 'connected';

    const created = await this.prisma.$transaction(async (tx) => {
      const channel = await tx.channel.create({
        data: {
          workspaceId,
          platform: 'custom',
          accountName: input.name,
          accountHandle: input.slug,
          connectionMode,
          authStatus,
          publishingMode,
          capabilities: {
            automaticPublishing: publishingMode === 'automatic',
            manualPackage: true,
            validation: true,
            metrics: false
          },
          settings: {
            customChannelSlug: input.slug,
            deliveryProtocol: input.deliveryProtocol
          }
        }
      });

      const def = await tx.customChannelDefinition.create({
        data: {
          workspaceId,
          channelId: channel.id,
          slug: input.slug,
          name: input.name,
          description: input.description ?? null,
          deliveryProtocol: input.deliveryProtocol,
          version: 1,
          formatSpec: input.formatSpec as unknown as Prisma.InputJsonValue,
          deliveryConfig: input.deliveryConfig as unknown as Prisma.InputJsonValue,
          secretEncrypted,
          status: 'active',
          createdByUserId: userId
        }
      });

      await tx.channel.update({
        where: { id: channel.id },
        data: {
          settings: {
            customChannelDefinitionId: def.id,
            customChannelSlug: def.slug,
            deliveryProtocol: def.deliveryProtocol
          }
        }
      });

      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'custom_channel.created',
          entityType: 'CustomChannelDefinition',
          entityId: def.id,
          metadata: { slug: def.slug, name: def.name, deliveryProtocol: def.deliveryProtocol }
        }
      });

      return def;
    });

    return serializeDefinition(created);
  }

  async update(userId: string, workspaceId: string, id: string, input: UpdateCustomChannelInput) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const existing = await this.prisma.customChannelDefinition.findFirst({ where: { id, workspaceId } });
    if (!existing) throw new NotFoundException('Custom channel not found.');

    const nextProtocol = input.deliveryProtocol ?? existing.deliveryProtocol;
    const nextSecret = input.secret !== undefined
      ? (input.secret.trim() ? encryptCreationKey(input.secret.trim()) : null)
      : existing.secretEncrypted;

    const updated = await this.prisma.$transaction(async (tx) => {
      const def = await tx.customChannelDefinition.update({
        where: { id: existing.id },
        data: {
          name: input.name ?? existing.name,
          description: input.description !== undefined ? input.description : existing.description,
          deliveryProtocol: nextProtocol,
          version: existing.version + 1,
          formatSpec: (input.formatSpec ?? existing.formatSpec) as Prisma.InputJsonValue,
          deliveryConfig: (input.deliveryConfig ?? existing.deliveryConfig) as Prisma.InputJsonValue,
          secretEncrypted: nextSecret,
          status: input.status ?? existing.status
        }
      });

      if (existing.channelId) {
        const isManual = nextProtocol === 'manual_handoff';
        await tx.channel.updateMany({
          where: { id: existing.channelId, workspaceId },
          data: {
            accountName: def.name,
            connectionMode: isManual ? 'manual' : 'api_key',
            publishingMode: isManual ? 'manual_package' : 'automatic',
            authStatus: def.status === 'archived' ? 'disabled' : isManual ? 'manual' : 'connected',
            settings: {
              customChannelDefinitionId: def.id,
              customChannelSlug: def.slug,
              deliveryProtocol: def.deliveryProtocol,
              version: def.version
            }
          }
        });
      }

      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'custom_channel.updated',
          entityType: 'CustomChannelDefinition',
          entityId: def.id,
          metadata: { slug: def.slug, version: def.version, status: def.status }
        }
      });

      return def;
    });

    return serializeDefinition(updated);
  }

  async archive(userId: string, workspaceId: string, id: string) {
    return this.update(userId, workspaceId, id, { status: 'archived' });
  }

  async validateAndPreview(userId: string, workspaceId: string, id: string, input: CustomChannelContentInput) {
    await this.access.requireMembership(userId, workspaceId);
    const def = await this.prisma.customChannelDefinition.findFirst({ where: { id, workspaceId } });
    if (!def) throw new NotFoundException('Custom channel not found.');

    const spec = customChannelFormatSpecSchema.parse(def.formatSpec);
    const config = customChannelDeliveryConfigSchema.parse(def.deliveryConfig);
    const validation = validateCustomChannelContent(spec, input);
    const output = renderCustomChannelOutput(spec, input, {
      slug: def.slug,
      name: def.name,
      version: def.version
    });
    const targetPath = def.deliveryProtocol === 'git_markdown'
      ? renderCustomChannelPath(config.pathTemplate ?? 'content/posts/{{yyyy}}-{{mm}}-{{slug}}.md', spec, input)
      : undefined;

    return {
      valid: validation.valid,
      issues: validation.issues,
      rendered: output.rendered,
      payload: output.payload,
      targetPath
    };
  }

  async testConnection(userId: string, workspaceId: string, id: string) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const def = await this.prisma.customChannelDefinition.findFirst({ where: { id, workspaceId } });
    if (!def) throw new NotFoundException('Custom channel not found.');

    const config = customChannelDeliveryConfigSchema.parse(def.deliveryConfig);
    const secret = def.secretEncrypted ? decryptCreationKey(def.secretEncrypted) : '';

    try {
      if (def.deliveryProtocol === 'manual_handoff') {
        if (config.adminUrl) assertHttpUrl(config.adminUrl, 'Admin URL');
        return { ok: true, message: 'Manual handoff configuration is valid.' };
      }

      if (def.deliveryProtocol === 'webhook_v1') {
        const url = assertHttpUrl(config.endpointUrl, 'Webhook endpoint URL');
        const body = JSON.stringify({
          schemaVersion: 'maxsocial.publish-webhook.v1',
          dryRun: true,
          channel: { slug: def.slug, name: def.name, version: def.version },
          timestamp: new Date().toISOString()
        });
        const headers = this.buildWebhookHeaders(config, secret, body, `dryrun-${randomUUID()}`, true);
        const res = await fetch(url, {
          method: config.method ?? 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(15_000)
        });
        const text = (await res.text()).slice(0, 300);
        if (!res.ok) {
          return { ok: false, message: `Webhook returned HTTP ${res.status}: ${text || res.statusText}` };
        }
        return { ok: true, message: `Webhook responded HTTP ${res.status}.` };
      }

      if (def.deliveryProtocol === 'git_markdown') {
        if (!config.repoOwner || !config.repoName) {
          return { ok: false, message: 'Repository owner and name are required.' };
        }
        if (!secret) {
          return { ok: false, message: 'GitHub Personal Access Token (secret) is required.' };
        }
        const branch = config.branch || 'main';
        const res = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(config.repoOwner)}/${encodeURIComponent(config.repoName)}/branches/${encodeURIComponent(branch)}`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${secret}`,
              'User-Agent': 'MaxSocial-Publisher/1.0'
            },
            signal: AbortSignal.timeout(15_000)
          }
        );
        if (!res.ok) {
          return { ok: false, message: `GitHub API returned HTTP ${res.status}. Check repo, branch, and token scopes.` };
        }
        return { ok: true, message: `Connected to ${config.repoOwner}/${config.repoName}@${branch}.` };
      }

      return { ok: false, message: `Unsupported protocol: ${def.deliveryProtocol}` };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'Connection test failed.'
      };
    }
  }

  async publish(userId: string, workspaceId: string, id: string, input: CustomChannelPublishInput) {
    await this.access.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const def = await this.prisma.customChannelDefinition.findFirst({ where: { id, workspaceId, status: 'active' } });
    if (!def) throw new NotFoundException('Active custom channel not found.');

    const spec = customChannelFormatSpecSchema.parse(def.formatSpec);
    const config = customChannelDeliveryConfigSchema.parse(def.deliveryConfig);
    const validation = validateCustomChannelContent(spec, input);
    if (!validation.valid) {
      throw new BadRequestException({
        message: 'Content failed custom channel format validation.',
        issues: validation.issues
      });
    }

    const { rendered, payload, resolvedFields } = renderCustomChannelOutput(spec, input, {
      slug: def.slug,
      name: def.name,
      version: def.version
    });

    let channelId = def.channelId;
    if (!channelId) {
      const ch = await this.prisma.channel.create({
        data: {
          workspaceId,
          platform: 'custom',
          accountName: def.name,
          accountHandle: def.slug,
          connectionMode: def.deliveryProtocol === 'manual_handoff' ? 'manual' : 'api_key',
          authStatus: def.deliveryProtocol === 'manual_handoff' ? 'manual' : 'connected',
          publishingMode: def.deliveryProtocol === 'manual_handoff' ? 'manual_package' : 'automatic',
          capabilities: { automaticPublishing: def.deliveryProtocol !== 'manual_handoff', manualPackage: true, validation: true, metrics: false },
          settings: { customChannelDefinitionId: def.id, customChannelSlug: def.slug, deliveryProtocol: def.deliveryProtocol }
        }
      });
      channelId = ch.id;
      await this.prisma.customChannelDefinition.update({ where: { id: def.id }, data: { channelId } });
    }

    const idempotencyKey = `custom-${def.slug}-${randomUUID()}`;
    const isManual = def.deliveryProtocol === 'manual_handoff';
    const providerName = `custom:${def.deliveryProtocol}`;

    const { pkg, job } = await this.prisma.$transaction(async (tx) => {
      let externalAuthorId: string | null = null;
      let externalDraftRevision: number | null = null;
      if (!input.projectId) {
        externalAuthorId = userId;
        const latest = await tx.publishPackage.aggregate({
          where: { workspaceId, externalAuthorId: userId },
          _max: { externalDraftRevision: true }
        });
        externalDraftRevision = (latest._max.externalDraftRevision ?? 0) + 1;
      }

      const createdPkg = await tx.publishPackage.create({
        data: {
          workspaceId,
          projectId: input.projectId || null,
          externalAuthorId,
          externalDraftRevision,
          title: input.title.trim() || def.name,
          status: 'ready',
          summary: `${def.name} (${def.deliveryProtocol})`,
          packageItems: [
            {
              platform: 'custom',
              customChannelDefinitionId: def.id,
              customChannelSlug: def.slug,
              customChannelName: def.name,
              customChannelVersion: def.version,
              deliveryProtocol: def.deliveryProtocol,
              contentFormat: spec.contentFormat,
              title: input.title.trim(),
              body: rendered,
              tags: input.tags,
              coverUrl: input.coverUrl ?? null,
              mediaUrls: input.mediaUrls,
              customFields: resolvedFields,
              idempotencyKey
            }
          ] as Prisma.InputJsonValue,
          checklist: [
            { key: 'format_spec', label: `${def.name} format spec v${def.version}`, passed: true }
          ] as Prisma.InputJsonValue
        }
      });

      const createdJob = await tx.publishJob.create({
        data: {
          workspaceId,
          publishPackageId: createdPkg.id,
          channelId: channelId!,
          platform: 'custom',
          targetAccount: def.name,
          nativeUrl: config.adminUrl ?? config.siteBaseUrl ?? config.endpointUrl ?? null,
          status: isManual ? 'scheduled' : 'publishing',
          provider: isManual ? 'manual_handoff' : providerName,
          scheduledFor: new Date(),
          manualChecklist: (isManual
            ? [config.handoffInstructions || `Open ${def.name} and paste the formatted content.`]
            : undefined) as Prisma.InputJsonValue | undefined
        }
      });

      return { pkg: createdPkg, job: createdJob };
    });

    if (isManual) {
      await this.prisma.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'custom_channel.manual_handoff_prepared',
          entityType: 'PublishJob',
          entityId: job.id,
          metadata: { customChannelSlug: def.slug, packageId: pkg.id }
        }
      });
      return {
        packageId: pkg.id,
        jobId: job.id,
        status: 'scheduled',
        rendered,
        adminUrl: config.adminUrl ?? null,
        handoffInstructions: config.handoffInstructions ?? null
      };
    }

    const secret = def.secretEncrypted ? decryptCreationKey(def.secretEncrypted) : '';
    try {
      let releaseUrl: string | null = null;
      let externalId: string | null = null;

      if (def.deliveryProtocol === 'webhook_v1') {
        const result = await this.deliverWebhook(config, secret, payload, idempotencyKey);
        releaseUrl = result.url;
        externalId = result.externalId;
      } else if (def.deliveryProtocol === 'git_markdown') {
        const result = await this.deliverGitMarkdown(config, secret, spec, input, rendered);
        releaseUrl = result.url;
        externalId = result.externalId;
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.publishJob.update({
          where: { id: job.id },
          data: {
            status: 'published',
            releaseUrl,
            externalId,
            publishedAt: new Date(),
            failureReason: null
          }
        });
        await tx.channel.update({
          where: { id: channelId! },
          data: { lastPublishAt: new Date(), issue: null }
        });
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorUserId: userId,
            action: 'custom_channel.published',
            entityType: 'PublishJob',
            entityId: job.id,
            metadata: {
              customChannelSlug: def.slug,
              deliveryProtocol: def.deliveryProtocol,
              packageId: pkg.id,
              releaseUrl,
              externalId
            }
          }
        });
      });

      return {
        packageId: pkg.id,
        jobId: job.id,
        status: 'published',
        releaseUrl,
        externalId,
        rendered
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Custom channel delivery failed.';
      await this.prisma.$transaction(async (tx) => {
        await tx.publishJob.update({
          where: { id: job.id },
          data: { status: 'failed', failureReason: message.slice(0, 1000) }
        });
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorUserId: userId,
            action: 'custom_channel.publish_failed',
            entityType: 'PublishJob',
            entityId: job.id,
            metadata: { customChannelSlug: def.slug, error: message.slice(0, 500) }
          }
        });
      });
      throw new BadRequestException(message);
    }
  }

  private buildWebhookHeaders(
    config: CustomChannelDeliveryConfig,
    secret: string,
    rawBody: string,
    idempotencyKey: string,
    dryRun = false
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'X-MaxSocial-Idempotency-Key': idempotencyKey,
      'User-Agent': 'MaxSocial-Publisher/1.0',
      ...(config.extraHeaders ?? {})
    };
    if (dryRun) {
      headers['X-MaxSocial-Dry-Run'] = 'true';
    }
    if (secret) {
      const authHeader = config.authHeaderName?.trim() || 'Authorization';
      const prefix = config.authHeaderPrefix ?? 'Bearer ';
      headers[authHeader] = `${prefix}${secret}`;
      const hmacHeader = config.signHmacHeader?.trim() || 'X-MaxSocial-Signature-256';
      headers[hmacHeader] = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    }
    return headers;
  }

  private async deliverWebhook(
    config: CustomChannelDeliveryConfig,
    secret: string,
    payload: Record<string, unknown>,
    idempotencyKey: string
  ): Promise<{ externalId: string | null; url: string | null }> {
    const endpoint = assertHttpUrl(config.endpointUrl, 'Webhook endpoint URL');
    const rawBody = JSON.stringify({ ...payload, idempotencyKey });
    const headers = this.buildWebhookHeaders(config, secret, rawBody, idempotencyKey, false);

    const response = await fetch(endpoint, {
      method: config.method ?? 'POST',
      headers,
      body: rawBody,
      signal: AbortSignal.timeout(30_000)
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Webhook delivery failed (HTTP ${response.status}): ${text.slice(0, 300)}`);
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON 2xx response still succeeds
    }
    const url = typeof parsed.url === 'string' ? parsed.url
      : typeof parsed.releaseUrl === 'string' ? parsed.releaseUrl
        : typeof parsed.link === 'string' ? parsed.link : null;
    const externalId = typeof parsed.externalId === 'string' ? parsed.externalId
      : typeof parsed.id === 'string' ? parsed.id : null;
    return { externalId, url };
  }

  private async deliverGitMarkdown(
    config: CustomChannelDeliveryConfig,
    secret: string,
    spec: CustomChannelFormatSpec,
    input: CustomChannelContentInput,
    rendered: string
  ): Promise<{ externalId: string | null; url: string | null }> {
    if (!config.repoOwner || !config.repoName) {
      throw new Error('Git repository owner and name are required.');
    }
    if (!secret) {
      throw new Error('GitHub Personal Access Token is required.');
    }
    const branch = config.branch || 'main';
    const filePath = renderCustomChannelPath(
      config.pathTemplate ?? 'content/posts/{{yyyy}}-{{mm}}-{{slug}}.md',
      spec,
      input
    );
    const apiBase = `https://api.github.com/repos/${encodeURIComponent(config.repoOwner)}/${encodeURIComponent(config.repoName)}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}`;
    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      'User-Agent': 'MaxSocial-Publisher/1.0'
    };

    // Check if file already exists to include sha for update
    let existingSha: string | undefined;
    const checkRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, {
      headers: ghHeaders,
      signal: AbortSignal.timeout(15_000)
    });
    if (checkRes.ok) {
      const existing = await checkRes.json() as { sha?: string };
      existingSha = existing.sha;
    }

    const commitMessage = renderCustomChannelTemplate(
      config.commitMessageTemplate || 'publish: {{title}}',
      { title: input.title.trim() || filePath }
    );

    const putRes = await fetch(apiBase, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: commitMessage,
        content: Buffer.from(rendered, 'utf8').toString('base64'),
        branch,
        ...(existingSha ? { sha: existingSha } : {})
      }),
      signal: AbortSignal.timeout(30_000)
    });
    if (!putRes.ok) {
      const errText = (await putRes.text()).slice(0, 300);
      throw new Error(`GitHub commit failed (HTTP ${putRes.status}): ${errText}`);
    }
    const result = await putRes.json() as {
      commit?: { sha?: string; html_url?: string };
      content?: { html_url?: string };
    };
    const slugField = typeof input.customFields.slug === 'string' ? input.customFields.slug.trim() : '';
    const siteUrl = config.siteBaseUrl?.trim() && slugField
      ? `${config.siteBaseUrl.replace(/\/+$/, '')}/${slugField}`
      : result.content?.html_url ?? result.commit?.html_url ?? null;

    return {
      externalId: result.commit?.sha ?? null,
      url: siteUrl
    };
  }
}
