import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  CreatePromptTemplateVersionInput,
  UpdateAiProviderInput,
  UpdateAiProviderRouteInput
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

const modelCatalog = [
  {
    id: 'deterministic-variant-v1',
    providerType: 'test',
    capability: 'variant_generation',
    label: 'Deterministic Variant v1',
    status: 'available',
    costUnit: 'free_mvp'
  },
  {
    id: 'deterministic-variant-fast-v1',
    providerType: 'test',
    capability: 'variant_generation',
    label: 'Deterministic Variant Fast v1',
    status: 'available',
    costUnit: 'free_mvp'
  },
  {
    id: 'deterministic-topic-v1',
    providerType: 'test',
    capability: 'topic_recommendation',
    label: 'Deterministic Topic v1',
    status: 'available',
    costUnit: 'free_mvp'
  },
  {
    id: 'gpt-4.1-mini',
    providerType: 'openai',
    capability: 'variant_generation',
    label: 'GPT-4.1 mini',
    status: 'staged',
    costUnit: 'provider_usage'
  },
  {
    id: 'claude-3-5-haiku-latest',
    providerType: 'anthropic',
    capability: 'variant_generation',
    label: 'Claude 3.5 Haiku',
    status: 'staged',
    costUnit: 'provider_usage'
  },
  {
    id: 'gpt-4.1-mini-chat',
    providerType: 'openai',
    capability: 'chat',
    label: 'GPT-4.1 mini Chat',
    status: 'staged',
    costUnit: 'provider_usage'
  },
  {
    id: 'claude-3-5-haiku-chat',
    providerType: 'anthropic',
    capability: 'chat',
    label: 'Claude 3.5 Haiku Chat',
    status: 'staged',
    costUnit: 'provider_usage'
  },
  {
    id: 'doubao-voice-tts-v1',
    providerType: 'doubao_voice',
    capability: 'tts',
    label: 'Doubao Voice TTS',
    status: 'staged',
    costUnit: 'provider_usage'
  },
  {
    id: 'aliyun-voice-tts-v1',
    providerType: 'aliyun_voice',
    capability: 'tts',
    label: 'Aliyun Voice TTS',
    status: 'staged',
    costUnit: 'provider_usage'
  }
] as const;

type ModelCatalogItem = (typeof modelCatalog)[number];
type AiProviderSpec = {
  type: string;
  name: string;
  defaultModel: string;
  capabilities: string[];
  envName: string | null;
  rolloutGateEnv: string | null;
  liveInvocationReady: boolean;
};

const aiProviderSpecs: AiProviderSpec[] = [
  {
    type: 'test',
    name: 'MVP Test Provider',
    defaultModel: 'deterministic-variant-v1',
    capabilities: ['variant_generation', 'topic_recommendation'],
    envName: null,
    rolloutGateEnv: null,
    liveInvocationReady: true
  },
  {
    type: 'openai',
    name: 'OpenAI API Provider',
    defaultModel: 'gpt-4.1-mini',
    capabilities: ['variant_generation', 'chat'],
    envName: 'MAXSOCIAL_OPENAI_API_KEY',
    rolloutGateEnv: 'MAXSOCIAL_OPENAI_REAL_INVOKE_ENABLED',
    liveInvocationReady: false
  },
  {
    type: 'anthropic',
    name: 'Anthropic API Provider',
    defaultModel: 'claude-3-5-haiku-latest',
    capabilities: ['variant_generation', 'chat'],
    envName: 'MAXSOCIAL_ANTHROPIC_API_KEY',
    rolloutGateEnv: 'MAXSOCIAL_ANTHROPIC_REAL_INVOKE_ENABLED',
    liveInvocationReady: false
  },
  {
    type: 'doubao_voice',
    name: '豆包语音',
    defaultModel: 'doubao-voice-tts-v1',
    capabilities: ['tts'],
    envName: 'MAXSOCIAL_DOUBAO_VOICE_API_KEY',
    rolloutGateEnv: 'MAXSOCIAL_DOUBAO_VOICE_REAL_INVOKE_ENABLED',
    liveInvocationReady: false
  },
  {
    type: 'aliyun_voice',
    name: '阿里云语音',
    defaultModel: 'aliyun-voice-tts-v1',
    capabilities: ['tts'],
    envName: 'MAXSOCIAL_ALIYUN_VOICE_API_KEY',
    rolloutGateEnv: 'MAXSOCIAL_ALIYUN_VOICE_REAL_INVOKE_ENABLED',
    liveInvocationReady: false
  }
];

@Injectable()
export class AiConsoleService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async getSummary(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.ensureProviderCandidates(workspaceId);

    const [providers, prompts, totalRuns, failedRuns, runningRuns, costAggregate, recentRuns] =
      await Promise.all([
        this.prisma.aiProvider.findMany({
          where: { workspaceId },
          orderBy: [{ enabled: 'desc' }, { createdAt: 'asc' }]
        }),
        this.prisma.promptTemplate.findMany({
          where: { workspaceId },
          orderBy: [{ key: 'asc' }, { version: 'desc' }]
        }),
        this.prisma.aiTaskRun.count({ where: { workspaceId } }),
        this.prisma.aiTaskRun.count({ where: { workspaceId, status: 'failed' } }),
        this.prisma.aiTaskRun.count({ where: { workspaceId, status: { in: ['pending', 'running'] } } }),
        this.prisma.aiCostLedgerEntry.aggregate({
          where: { workspaceId },
          _sum: { amount: true }
        }),
        this.prisma.aiTaskRun.findMany({
          where: { workspaceId },
          include: aiTaskRunInclude,
          orderBy: { createdAt: 'desc' },
          take: 10
        })
      ]);

    return {
      totals: {
        providers: providers.length,
        enabledProviders: providers.filter((provider) => provider.enabled).length,
        promptTemplates: prompts.length,
        taskRuns: totalRuns,
        failedRuns,
        runningRuns,
        totalCost: decimalToString(costAggregate._sum.amount)
      },
      modelCatalog,
      recentRuns
    };
  }

  async listProviders(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.ensureProviderCandidates(workspaceId);

    return this.prisma.aiProvider.findMany({
      where: { workspaceId },
      orderBy: [{ enabled: 'desc' }, { createdAt: 'asc' }]
    });
  }

  async listProviderRoutes(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.ensureProviderCandidates(workspaceId);
    await this.ensureDefaultProviderRoute(workspaceId);

    return this.prisma.aiProviderRoute.findMany({
      where: { workspaceId },
      include: {
        provider: true
      },
      orderBy: [{ enabled: 'desc' }, { priority: 'asc' }, { capability: 'asc' }]
    });
  }

  async updateProviderRoute(
    userId: string,
    workspaceId: string,
    capability: string,
    input: UpdateAiProviderRouteInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);

    if (capability !== 'variant_generation') {
      throw new BadRequestException('Unsupported AI route capability.');
    }

    const provider = await this.prisma.aiProvider.findFirst({
      where: { id: input.providerId, workspaceId }
    });

    if (!provider) {
      throw new NotFoundException('AI provider not found.');
    }

    const model = this.requireSupportedDefaultModel(provider.type, input.model);
    const route = await this.prisma.aiProviderRoute.upsert({
      where: {
        workspaceId_capability: {
          workspaceId,
          capability
        }
      },
      create: {
        workspaceId,
        capability,
        providerId: provider.id,
        model: model.id,
        enabled: input.enabled ?? true,
        priority: input.priority ?? 100
      },
      update: {
        providerId: provider.id,
        model: model.id,
        enabled: input.enabled,
        priority: input.priority
      },
      include: { provider: true }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'ai_provider_route.updated',
        entityType: 'AIProviderRoute',
        entityId: route.id,
        metadata: {
          capability,
          providerId: provider.id,
          model: model.id,
          enabled: route.enabled,
          priority: route.priority
        }
      }
    });

    return route;
  }

  async updateProvider(
    userId: string,
    workspaceId: string,
    providerId: string,
    input: UpdateAiProviderInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);

    const existing = await this.prisma.aiProvider.findFirst({
      where: { id: providerId, workspaceId }
    });

    if (!existing) {
      throw new NotFoundException('AI provider not found.');
    }

    const defaultModel = input.defaultModel
      ? this.requireSupportedDefaultModel(existing.type, input.defaultModel).id
      : undefined;
    const secretMetadataChanged = input.secretStatus !== undefined || input.secretLabel !== undefined;

    const provider = await this.prisma.aiProvider.update({
      where: { id: providerId },
      data: {
        name: input.name?.trim(),
        enabled: input.enabled,
        defaultModel,
        secretStatus: input.secretStatus,
        secretLabel:
          input.secretStatus === 'not_configured'
            ? null
            : input.secretLabel === undefined
              ? undefined
              : input.secretLabel?.trim() || null,
        secretLastUpdatedAt: secretMetadataChanged ? new Date() : undefined,
        dailyRunLimit: input.dailyRunLimit,
        monthlyCostLimit:
          input.monthlyCostLimit === null
            ? null
            : input.monthlyCostLimit === undefined
              ? undefined
              : new Prisma.Decimal(input.monthlyCostLimit),
        ...(input.enabled === false
          ? {
              healthStatus: 'disabled',
              healthMessage: 'Provider is disabled by workspace settings.'
            }
          : {})
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'ai_provider.updated',
        entityType: 'AIProvider',
        entityId: provider.id,
        metadata: {
          nameChanged: input.name !== undefined,
          enabled: input.enabled,
          defaultModel,
          secretStatusChanged: input.secretStatus !== undefined,
          secretLabelChanged: input.secretLabel !== undefined,
          dailyRunLimit: input.dailyRunLimit,
          monthlyCostLimit: input.monthlyCostLimit
        }
      }
    });

    return provider;
  }

  async checkProviderHealth(userId: string, workspaceId: string, providerId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);

    const existing = await this.prisma.aiProvider.findFirst({
      where: { id: providerId, workspaceId }
    });

    if (!existing) {
      throw new NotFoundException('AI provider not found.');
    }

    const health = this.evaluateProviderHealth(existing);
    const provider = await this.prisma.aiProvider.update({
      where: { id: providerId },
      data: {
        healthStatus: health.status,
        healthMessage: health.message,
        lastHealthCheckAt: new Date()
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'ai_provider.health_checked',
        entityType: 'AIProvider',
        entityId: provider.id,
        metadata: {
          healthStatus: provider.healthStatus,
          defaultModel: provider.defaultModel
        }
      }
    });

    return provider;
  }

  async getProviderReadiness(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.ensureProviderCandidates(workspaceId);
    await this.ensureDefaultProviderRoute(workspaceId);

    const [providers, routes] = await Promise.all([
      this.prisma.aiProvider.findMany({
        where: { workspaceId },
        orderBy: [{ enabled: 'desc' }, { createdAt: 'asc' }]
      }),
      this.prisma.aiProviderRoute.findMany({
        where: { workspaceId },
        include: { provider: true },
        orderBy: [{ enabled: 'desc' }, { priority: 'asc' }, { capability: 'asc' }]
      })
    ]);
    const readiness = providers.map((provider) => createProviderReadiness(provider, routes));
    const readyCount = readiness.filter((provider) => provider.status === 'ready').length;
    const blockedCount = readiness.filter((provider) => provider.status === 'blocked').length;
    const stagedCount = readiness.filter((provider) => provider.status === 'staged').length;

    return {
      provider: 'ai_provider_readiness',
      summary: {
        providerCount: readiness.length,
        readyCount,
        stagedCount,
        blockedCount,
        liveInvocationReady: readiness.some((provider) => provider.liveInvocationReady && provider.status === 'ready')
      },
      providers: readiness,
      runbook: [
        'Keep deterministic test provider routed until a real model adapter is reviewed.',
        'Store live provider keys in the API process environment only.',
        'Mark redacted secret posture configured after the env reference is available.',
        'Run readiness and health checks before changing provider routes.',
        'Enable live invocation only after provider-specific cost, retry, and error handling are reviewed.'
      ]
    };
  }

  async listPromptTemplates(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.promptTemplate.findMany({
      where: { workspaceId },
      orderBy: [{ key: 'asc' }, { version: 'desc' }]
    });
  }

  async createPromptTemplateVersion(
    userId: string,
    workspaceId: string,
    input: CreatePromptTemplateVersionInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);

    const prompt = await this.prisma.$transaction(async (tx) => {
      const latest = await tx.promptTemplate.findFirst({
        where: { workspaceId, key: input.key },
        orderBy: { version: 'desc' }
      });

      if (input.baseVersion !== undefined && latest?.version !== input.baseVersion) {
        throw new BadRequestException('Prompt template base version is no longer current.');
      }

      const nextVersion = (latest?.version ?? 0) + 1;

      return tx.promptTemplate.create({
        data: {
          workspaceId,
          key: input.key,
          version: nextVersion,
          content: input.content
        }
      });
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'prompt_template.version_created',
        entityType: 'PromptTemplate',
        entityId: prompt.id,
        metadata: {
          key: prompt.key,
          version: prompt.version,
          baseVersion: input.baseVersion ?? null,
          changeNote: input.changeNote?.trim() ?? null
        }
      }
    });

    return prompt;
  }

  async listModelCatalog(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return modelCatalog;
  }

  async listCostLedger(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.aiCostLedgerEntry.findMany({
      where: { workspaceId },
      include: {
        provider: true,
        taskRun: {
          include: aiTaskRunInclude
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }

  private async ensureDefaultProviderRoute(workspaceId: string) {
    const existing = await this.prisma.aiProviderRoute.findUnique({
      where: {
        workspaceId_capability: {
          workspaceId,
          capability: 'variant_generation'
        }
      }
    });

    if (existing) {
      return existing;
    }

    const provider = await this.ensureTestProvider(workspaceId);
    await this.prisma.aiProviderRoute.createMany({
      skipDuplicates: true,
      data: [{
        workspaceId,
        capability: 'variant_generation',
        providerId: provider.id,
        model: provider.defaultModel ?? 'deterministic-variant-v1',
        enabled: true,
        priority: 100
      }]
    });
    return this.prisma.aiProviderRoute.findUniqueOrThrow({
      where: { workspaceId_capability: { workspaceId, capability: 'variant_generation' } }
    });
  }

  private async ensureTestProvider(workspaceId: string) {
    const existing = await this.prisma.aiProvider.findFirst({
      where: {
        workspaceId,
        type: 'test'
      }
    });

    if (existing) {
      return existing;
    }

    return this.prisma.aiProvider.create({
      data: {
        workspaceId,
        name: 'MVP Test Provider',
        type: 'test',
        defaultModel: 'deterministic-variant-v1',
        healthStatus: 'healthy',
        healthMessage: 'Deterministic MVP provider is available.'
      }
    });
  }

  private async ensureProviderCandidates(workspaceId: string) {
    const providers = await Promise.all(
      aiProviderSpecs.map((spec) =>
        this.prisma.aiProvider.findFirst({
          where: {
            workspaceId,
            type: spec.type
          }
        })
      )
    );

    const missingSpecs = aiProviderSpecs.filter((_, index) => !providers[index]);
    if (missingSpecs.length === 0) {
      return;
    }

    await this.prisma.$transaction(
      missingSpecs.map((spec) =>
        this.prisma.aiProvider.create({
          data: {
            workspaceId,
            name: spec.name,
            type: spec.type,
            enabled: spec.type === 'test',
            defaultModel: spec.defaultModel,
            healthStatus: spec.type === 'test' ? 'healthy' : 'disabled',
            healthMessage:
              spec.type === 'test'
                ? 'Deterministic MVP provider is available.'
                : 'Provider candidate is staged and disabled until credentials and rollout are reviewed.'
          }
        })
      )
    );
  }

  private requireSupportedDefaultModel(providerType: string, modelId: string): ModelCatalogItem {
    const model = modelCatalog.find(
      (item) =>
        item.id === modelId && item.providerType === providerType && item.capability === 'variant_generation'
    );

    if (!model) {
      throw new BadRequestException('Default model is not available for variant generation.');
    }

    return model;
  }

  private evaluateProviderHealth(provider: { enabled: boolean; type: string; defaultModel: string | null }) {
    if (!provider.enabled) {
      return {
        status: 'disabled' as const,
        message: 'Provider is disabled by workspace settings.'
      };
    }

    if (!provider.defaultModel) {
      return {
        status: 'misconfigured' as const,
        message: 'Provider does not have a default model.'
      };
    }

    const model = modelCatalog.find(
      (item) => item.id === provider.defaultModel && item.providerType === provider.type
    );

    if (!model) {
      return {
        status: 'misconfigured' as const,
        message: 'Default model is not available for this provider.'
      };
    }

    return {
      status: 'healthy' as const,
      message: `${model.label} is available for ${model.capability}.`
    };
  }
}

function createProviderReadiness(
  provider: Prisma.AiProviderGetPayload<Record<string, never>>,
  routes: Array<
    Prisma.AiProviderRouteGetPayload<{
      include: { provider: true };
    }>
  >
) {
  const spec = aiProviderSpecs.find((item) => item.type === provider.type) ?? {
    type: provider.type,
    name: provider.name,
    defaultModel: provider.defaultModel ?? '',
    capabilities: modelCatalog
      .filter((item) => item.providerType === provider.type)
      .map((item) => item.capability),
    envName: null,
    rolloutGateEnv: null,
    liveInvocationReady: false
  };
  const requiresVariantRoute = spec.capabilities.includes('variant_generation');
  const route = routes.find((item) => item.providerId === provider.id && item.capability === 'variant_generation');
  const modelSupported = Boolean(
    provider.defaultModel &&
      modelCatalog.some(
        (item) => item.id === provider.defaultModel && item.providerType === provider.type
      )
  );
  const credentialEnvAvailable = spec.envName ? Boolean(process.env[spec.envName]) : true;
  const rolloutGateEnabled = spec.rolloutGateEnv ? process.env[spec.rolloutGateEnv] === 'true' : true;
  const liveInvocationReady = spec.liveInvocationReady || rolloutGateEnabled;
  const secretReady = spec.envName ? provider.secretStatus === 'configured' : true;
  const checks = [
    {
      key: 'provider_enabled',
      label: 'Provider is enabled in workspace settings',
      passed: provider.enabled
    },
    {
      key: 'default_model',
      label: 'Provider has a supported default model',
      passed: modelSupported
    },
    {
      key: 'secret_posture',
      label: spec.envName ? 'Redacted secret posture is configured' : 'No external secret is required',
      passed: secretReady
    },
    {
      key: 'credential_env',
      label: spec.envName ? `${spec.envName} is available to the API process` : 'No credential env is required',
      passed: credentialEnvAvailable
    },
    {
      key: 'health',
      label: 'Provider health is healthy',
      passed: provider.healthStatus === 'healthy'
    },
    {
      key: 'route',
      label: requiresVariantRoute
        ? 'Variant generation route targets this provider'
        : 'Provider does not require a variant-generation route',
      passed: requiresVariantRoute ? Boolean(route?.enabled) : true
    },
    {
      key: 'live_invocation',
      label: spec.liveInvocationReady
        ? 'Live invocation path is available'
        : `${spec.rolloutGateEnv ?? 'Provider rollout gate'} enables live invocation`,
      passed: liveInvocationReady
    }
  ];
  const blockers = checks.filter((check) => !check.passed).map((check) => check.key);
  const externalBlockingKeys = blockers.filter((key) => key !== 'route');
  const status =
    blockers.length === 0
      ? 'ready'
      : !spec.liveInvocationReady && externalBlockingKeys.every((key) => key === 'live_invocation')
        ? 'staged'
        : 'blocked';

  return {
    providerId: provider.id,
    providerName: provider.name,
    providerType: provider.type,
    status,
    enabled: provider.enabled,
    healthStatus: provider.healthStatus,
    secretStatus: provider.secretStatus,
    credentialEnvName: spec.envName,
    credentialEnvAvailable,
    rolloutGateEnv: spec.rolloutGateEnv,
    rolloutGateEnabled,
    liveInvocationReady,
    route: route
      ? {
          id: route.id,
          capability: route.capability,
          model: route.model,
          enabled: route.enabled,
          priority: route.priority
        }
      : null,
    blockers,
    checks
  };
}

const aiTaskRunInclude = {
  project: {
    select: {
      id: true,
      title: true,
      status: true
    }
  },
  provider: {
    select: {
      id: true,
      name: true,
      type: true,
      enabled: true
    }
  },
  promptTemplate: {
    select: {
      id: true,
      key: true,
      version: true
    }
  }
};

function decimalToString(value: Prisma.Decimal | null | undefined) {
  return value ? value.toString() : '0';
}
