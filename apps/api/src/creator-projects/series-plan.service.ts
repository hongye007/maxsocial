import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { channelPlatformSchema, type ChannelPlatform } from '@maxsocial/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { canonicalDigest, creatorContractVersion, writeProjectRevision } from './creator-contract.js';

export const seriesDedupSchema = z.object({
  urls: z.array(z.string().trim().min(1).max(2000)).min(1).max(100)
}).strict();

export const seriesPlanEpisodeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  angle: z.string().trim().max(500).default(''),
  objective: z.string().trim().max(1000).default(''),
  audience: z.string().trim().max(300).default(''),
  coreArgument: z.string().trim().max(500).default(''),
  format: z.enum(['short_video', 'video', 'image_post', 'article']).default('short_video'),
  platforms: z.array(channelPlatformSchema).min(1).max(12).default(['youtube', 'tiktok']),
  sources: z.array(z.object({
    url: z.string().trim().min(1).max(2000),
    title: z.string().trim().max(300).optional()
  }).strict()).max(20).default([]),
  outline: z.array(z.string().trim().min(1).max(300)).max(20).default([])
}).strict();

export const createSeriesPlanSchema = z.object({
  seriesName: z.string().trim().min(1).max(120),
  seriesDescription: z.string().trim().max(1000).optional(),
  episodes: z.array(seriesPlanEpisodeSchema).min(1).max(12)
}).strict();

export type SeriesDedupInput = z.infer<typeof seriesDedupSchema>;
export type CreateSeriesPlanInput = z.infer<typeof createSeriesPlanSchema>;

export function normalizeSourceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    if (host === 'github.com') {
      const segs = path.split('/').filter(Boolean);
      if (segs.length >= 2) return `github.com/${segs[0]}/${segs[1]}`;
    }
    return `${host}${path}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

@Injectable()
export class SeriesPlanService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService
  ) {}

  async checkSourceDedup(userId: string, workspaceId: string, input: SeriesDedupInput) {
    await this.access.requireMembership(userId, workspaceId);

    const existingSources = await this.prisma.projectSource.findMany({
      where: { workspaceId },
      select: {
        projectId: true,
        snapshot: true,
        project: { select: { id: true, title: true, status: true, createdAt: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 2000
    });

    const usedMap = new Map<string, Array<{ id: string; title: string; status: string; createdAt: string }>>();
    for (const row of existingSources) {
      const snap = row.snapshot as { url?: unknown; repoUrl?: unknown; chartUrl?: unknown } | null;
      const candidates = [snap?.url, snap?.repoUrl].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      for (const candidate of candidates) {
        const key = normalizeSourceUrl(candidate);
        if (!key) continue;
        const list = usedMap.get(key) ?? [];
        if (!list.some((p) => p.id === row.project.id)) {
          list.push({
            id: row.project.id,
            title: row.project.title,
            status: row.project.status,
            createdAt: row.project.createdAt.toISOString()
          });
          usedMap.set(key, list);
        }
      }
    }

    const seenInBatch = new Set<string>();
    const items = input.urls.map((url) => {
      const normalizedUrl = normalizeSourceUrl(url);
      const duplicateInBatch = Boolean(normalizedUrl && seenInBatch.has(normalizedUrl));
      if (normalizedUrl) seenInBatch.add(normalizedUrl);
      const projects = normalizedUrl ? (usedMap.get(normalizedUrl) ?? []) : [];
      return {
        url,
        normalizedUrl,
        used: projects.length > 0,
        duplicateInBatch,
        projects
      };
    });

    return {
      total: items.length,
      usedCount: items.filter((i) => i.used).length,
      freshCount: items.filter((i) => !i.used && !i.duplicateInBatch).length,
      items
    };
  }

  async createSeriesPlan(userId: string, workspaceId: string, input: CreateSeriesPlanInput) {
    await this.access.requireMembership(userId, workspaceId);
    if (!input.episodes.length) {
      throw new BadRequestException('请至少保留 1 期内容。');
    }

    return this.prisma.$transaction(async (tx) => {
      let series = await tx.contentSeries.findFirst({
        where: { workspaceId, name: input.seriesName }
      });
      if (!series) {
        series = await tx.contentSeries.create({
          data: {
            workspaceId,
            name: input.seriesName,
            description: input.seriesDescription?.trim() || `${input.seriesName} · 共 ${input.episodes.length} 期系列策划`
          }
        });
      }

      let profile = await tx.agentProfile.findFirst({ where: { workspaceId, status: { not: 'archived' } }, orderBy: { createdAt: 'asc' } });
      if (!profile) {
        profile = await tx.agentProfile.create({
          data: {
            workspaceId,
            name: '创作流程',
            role: 'project_copilot',
            roleTags: [],
            description: '多期系列策划流程',
            persona: '',
            skills: '',
            skillTags: [],
            providerLabel: 'MaxSocial',
            model: 'workflow',
            expectedOutput: '创作简报与成片',
            status: 'unconfigured'
          }
        });
      }

      const createdProjects: Array<{ id: string; title: string; episodeIndex: number; sourceCount: number }> = [];

      for (let i = 0; i < input.episodes.length; i += 1) {
        const ep = input.episodes[i]!;
        const episodeNum = i + 1;
        const platforms = (ep.platforms.length ? ep.platforms : ['youtube', 'tiktok']) as ChannelPlatform[];
        const briefPlatforms = platforms.filter((p): p is 'youtube' | 'tiktok' => p === 'youtube' || p === 'tiktok');
        const resolvedBriefPlatforms: Array<'youtube' | 'tiktok'> = briefPlatforms.length ? briefPlatforms : ['youtube', 'tiktok'];
        const outline = ep.outline.length
          ? ep.outline
          : ep.sources.length
            ? ep.sources.map((s) => s.title?.trim() || s.url)
            : ['开场钩子', '核心拆解', '结尾总结'];

        const brief = {
          topic: ep.title,
          objective: ep.objective || `制作「${input.seriesName}」第 ${episodeNum} 期：${ep.title}`,
          audience: ep.audience || '对该主题感兴趣的短视频/内容观众',
          angle: ep.angle || `系列第 ${episodeNum} 期核心切入点`,
          coreArgument: ep.coreArgument || ep.angle || ep.title,
          format: ep.format,
          platforms: resolvedBriefPlatforms,
          language: 'zh-CN',
          constraints: [`所属系列：${input.seriesName}（第 ${episodeNum}/${input.episodes.length} 期）`],
          successSignal: '逻辑清晰、节奏紧凑、来源准确可核验',
          resourceNeeds: [],
          outline,
          openQuestions: []
        };

        const topic = await tx.topic.create({
          data: {
            workspaceId,
            title: ep.title,
            angle: brief.angle,
            sourceType: ep.sources.length ? 'multi_inspiration' : 'manual',
            targetPlatforms: platforms,
            status: 'planning'
          }
        });

        const baseMetadata: Prisma.InputJsonObject = {
          contractVersion: creatorContractVersion,
          source: 'series_plan',
          seriesPlan: {
            seriesId: series.id,
            seriesName: series.name,
            episodeIndex: episodeNum,
            totalEpisodes: input.episodes.length
          }
        };

        const project = await tx.contentProject.create({
          data: {
            workspaceId,
            topicId: topic.id,
            seriesId: series.id,
            title: ep.title,
            currentStage: 'brief',
            generation: 1,
            stageMetadata: baseMetadata
          }
        });

        const snapshots = [];
        for (const src of ep.sources) {
          const snapshot = {
            title: src.title?.trim() || normalizeSourceUrl(src.url) || src.url,
            url: src.url,
            capturedAt: new Date().toISOString(),
            retrievalMethod: 'series_plan_batch'
          };
          snapshots.push(
            await tx.projectSource.create({
              data: {
                workspaceId,
                projectId: project.id,
                snapshot: snapshot as Prisma.InputJsonObject,
                snapshotDigest: canonicalDigest(snapshot),
                createdById: userId
              }
            })
          );
        }

        const revision = await writeProjectRevision(
          tx,
          userId,
          project.id,
          workspaceId,
          1,
          null,
          brief,
          snapshots.map((s) => s.id),
          snapshots.map((s) => s.snapshotDigest),
          `Series plan episode ${episodeNum}/${input.episodes.length}`
        );

        const conversation = await tx.agentConversation.create({
          data: {
            workspaceId,
            projectId: project.id,
            agentId: profile.id,
            title: ep.title,
            metadata: { contractVersion: creatorContractVersion, origin: 'series_plan' }
          }
        });

        const sourceLines = ep.sources.length
          ? `\n\n本期待讲来源（共 ${ep.sources.length} 条）：\n${ep.sources.map((s, idx) => `${idx + 1}. ${s.title ? `${s.title} — ` : ''}${s.url}`).join('\n')}`
          : '';
        await tx.agentConversationMessage.create({
          data: {
            workspaceId,
            conversationId: conversation.id,
            role: 'assistant',
            content: `已从系列「${series.name}」拆解创建 **第 ${episodeNum}/${input.episodes.length} 期**：《${ep.title}》。${sourceLines}\n\n你可以直接在这里补充口播要求、确认简报后开始制作本期内容。`
          }
        });

        await tx.contentProject.update({
          where: { id: project.id },
          data: {
            headRevisionId: revision.id,
            stageMetadata: {
              ...baseMetadata,
              primaryConversationId: conversation.id
            }
          }
        });

        createdProjects.push({
          id: project.id,
          title: project.title,
          episodeIndex: episodeNum,
          sourceCount: snapshots.length
        });
      }

      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'creator_project.series_plan_created',
          entityType: 'ContentSeries',
          entityId: series.id,
          metadata: {
            seriesName: series.name,
            episodeCount: createdProjects.length,
            projectIds: createdProjects.map((p) => p.id)
          }
        }
      });

      return {
        series: { id: series.id, name: series.name },
        projects: createdProjects
      };
    });
  }
}
