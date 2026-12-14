import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import {
  creationTemplateInputSchema,
  starterCreationTemplates,
  type CreationTemplateInput,
  type CreationTemplateRecord,
} from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { canonicalDigest } from './creator-contract.js';

const keyPrefix = 'creation:';
const editors = ['owner', 'admin', 'editor', 'operator'] as const;
const starterMap = new Map(starterCreationTemplates.map(item => [item.slug, item]));

type StoredConfig =
  | { kind: 'creation_template'; template: CreationTemplateInput }
  | { kind: 'creation_template_deleted' };

function readStoredConfig(value: Prisma.JsonValue | null | undefined): StoredConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind === 'creation_template_deleted') return { kind: 'creation_template_deleted' };
  if (record.kind === 'creation_template') {
    const parsed = creationTemplateInputSchema.safeParse(record.template);
    if (parsed.success) return { kind: 'creation_template', template: parsed.data };
  }
  return null;
}

@Injectable()
export class CreationTemplateService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService,
  ) {}

  async listForWorkspace(workspaceId: string): Promise<CreationTemplateRecord[]> {
    const rows = await this.db.template.findMany({
      where: { workspaceId, key: { startsWith: keyPrefix } },
      orderBy: { createdAt: 'desc' },
      include: { versions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });

    const storedBySlug = new Map<string, { config: StoredConfig; updatedAt: string }>();
    for (const row of rows) {
      const slug = row.key.slice(keyPrefix.length);
      const latest = row.versions[0];
      const config = readStoredConfig(latest?.configuration);
      if (config) {
        storedBySlug.set(slug, { config, updatedAt: (latest?.createdAt ?? row.createdAt).toISOString() });
      }
    }

    const result: CreationTemplateRecord[] = [];
    for (const starter of starterCreationTemplates) {
      const stored = storedBySlug.get(starter.slug);
      if (stored?.config.kind === 'creation_template_deleted') continue;
      if (stored?.config.kind === 'creation_template') {
        result.push({
          ...stored.config.template,
          origin: 'starter',
          customized: true,
          updatedAt: stored.updatedAt,
        });
      } else {
        result.push({ ...starter, origin: 'starter', customized: false });
      }
    }

    for (const [slug, stored] of storedBySlug) {
      if (starterMap.has(slug) || stored.config.kind !== 'creation_template') continue;
      result.push({
        ...stored.config.template,
        origin: 'workspace',
        updatedAt: stored.updatedAt,
      });
    }

    return result;
  }

  async list(userId: string, workspaceId: string) {
    await this.access.requireMembership(userId, workspaceId);
    return this.listForWorkspace(workspaceId);
  }

  async getBySlug(workspaceId: string, slug: string): Promise<CreationTemplateRecord | null> {
    const templates = await this.listForWorkspace(workspaceId);
    return templates.find(item => item.slug === slug) ?? null;
  }

  async create(userId: string, workspaceId: string, raw: unknown): Promise<CreationTemplateRecord> {
    await this.access.requireRole(userId, workspaceId, [...editors]);
    const input = creationTemplateInputSchema.parse(raw);
    const existing = await this.getBySlug(workspaceId, input.slug);
    if (existing) throw new ConflictException('已存在相同标识的创作模板，请更换标识或直接编辑。');
    return this.saveTemplate(userId, workspaceId, input, 'creation_template.created');
  }

  async update(userId: string, workspaceId: string, slug: string, raw: unknown): Promise<CreationTemplateRecord> {
    await this.access.requireRole(userId, workspaceId, [...editors]);
    const input = creationTemplateInputSchema.parse({ ...(typeof raw === 'object' && raw ? raw : {}), slug });
    return this.saveTemplate(userId, workspaceId, input, 'creation_template.updated');
  }

  async remove(userId: string, workspaceId: string, slug: string) {
    await this.access.requireRole(userId, workspaceId, [...editors]);
    const existing = await this.getBySlug(workspaceId, slug);
    if (!existing) throw new NotFoundException('未找到指定的创作模板。');

    const key = keyPrefix + slug;
    await this.db.$transaction(async tx => {
      if (starterMap.has(slug)) {
        const template = await tx.template.upsert({
          where: { workspaceId_key: { workspaceId, key } },
          create: { workspaceId, key, name: existing.name },
          update: { name: existing.name },
        });
        const count = await tx.templateVersion.count({ where: { templateId: template.id } });
        const configuration: StoredConfig = { kind: 'creation_template_deleted' };
        await tx.templateVersion.create({
          data: {
            workspaceId,
            templateId: template.id,
            version: `v${count + 1}`,
            configuration: configuration as unknown as Prisma.InputJsonValue,
            digest: canonicalDigest(configuration),
          },
        });
      } else {
        const template = await tx.template.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
        if (template) {
          await tx.templateVersion.deleteMany({ where: { templateId: template.id } });
          await tx.template.delete({ where: { id: template.id } });
        }
      }
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'creation_template.deleted',
          entityType: 'Template',
          entityId: slug,
          metadata: { slug, origin: existing.origin },
        },
      });
    });

    return { deleted: true, slug };
  }

  private async saveTemplate(
    userId: string,
    workspaceId: string,
    input: CreationTemplateInput,
    action: string,
  ): Promise<CreationTemplateRecord> {
    const key = keyPrefix + input.slug;
    const now = await this.db.$transaction(async tx => {
      const template = await tx.template.upsert({
        where: { workspaceId_key: { workspaceId, key } },
        create: { workspaceId, key, name: input.name },
        update: { name: input.name },
      });
      const count = await tx.templateVersion.count({ where: { templateId: template.id } });
      const configuration: StoredConfig = { kind: 'creation_template', template: input };
      const version = await tx.templateVersion.create({
        data: {
          workspaceId,
          templateId: template.id,
          version: `v${count + 1}`,
          configuration: configuration as unknown as Prisma.InputJsonValue,
          digest: canonicalDigest(configuration),
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action,
          entityType: 'Template',
          entityId: template.id,
          metadata: { slug: input.slug, version: version.version },
        },
      });
      return version.createdAt.toISOString();
    });

    const isStarter = starterMap.has(input.slug);
    return {
      ...input,
      origin: isStarter ? 'starter' : 'workspace',
      ...(isStarter ? { customized: true } : {}),
      updatedAt: now,
    };
  }
}
