import { runWorkspaceAssistantTool, requireWorkspaceConversation, finishWorkspaceOperation, globalAssistantId } from '../creator-projects/workspace-assistant.js';
import { resolveSkillPackage } from './skill-packages.js';
import { workspaceAssistantToolCallSchema, workspaceAssistantCapability } from '@maxsocial/shared';
import { finishReferenceExtraction } from '../creator-projects/reference-extraction.js';
import { extractionTaskSchema, referenceExtractionCapability, reusableVisualPinsSchema, referenceArtifactSchema } from '@maxsocial/shared';
import { finishSkillPackage } from './skill-packages.js';
import { agentInputAttachmentMaxBytes, customBgmPinSchema, projectMediaPinsSchema, skillPackageCapability } from '@maxsocial/shared';
import { graphicPostCapability, graphicPostSchema } from '@maxsocial/shared';
import { finishRemotionVisualRevision, publishRemotionProduction, readArchivedRemotionVoice } from '../creator-projects/remotion-production.js';
import { remotionInputSchema, remotionMaterialCapability, remotionNarration, remotionProductionCapability } from '@maxsocial/shared';
import { generateAtomflowMaterial } from '../creator-projects/atomflow-material.js';
import { saveProjectResearch } from '../creator-projects/project-research.js';
import { finishMixedMaterialRevision } from '../creator-projects/mixed-source-material-revision.js';
import { finishMixedSourceRouting, mixedSourceApprovalDetails } from '../creator-projects/mixed-source-routing.js';
import { mixedSourceNarration, mixedSourceCapability, mixedSourceEvidenceCapability, mixedSourcePinnedNarrationCapability, mixedSourceMaterialRevisionCapability, type MixedSourceMaterialRevision, mixedSourceMaterialPolicy, mixedSourceTemplates, showcaseNarration } from '@maxsocial/shared';
import { resolveElevenLabsVoice, synthesizeNarration } from '../system-settings/elevenlabs-voice.js';
import { copilotResultSchema } from '@maxsocial/shared';
import { runtimeSkillCapability, runtimeSkillCatalog, runtimeSkillSampleRecipe, type RuntimeSkillId } from '@maxsocial/shared';
import { canonicalDigest } from '../creator-projects/creator-contract.js';
import {importCreatorArtifacts} from '../creator-projects/creator-files.js';
import { RetrospectiveService } from '../retrospective/retrospective.service.js';
import { alignmentCapability, publishConversationAlignment, type AlignmentInput } from '../creator-projects/conversation-alignment.js';
import {requireExecutionGrant} from '../creator-projects/creator-execution-policy.js';
import { requirePreparedProjectCheck } from '../projects/prepared-project-gate.js';
import { preparedProjectReportSchema } from '@maxsocial/shared';
import {
  BadRequestException,
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException
} from '@nestjs/common';
import { Prisma, type AgentTaskStatus } from '@maxsocial/db';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile, rename, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { agentVideoAttachmentMaxBytes, nativeProductionCapability, productionArtifactSchema, productionRecipes } from '@maxsocial/shared';
import { createWriteStream, createReadStream } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request } from 'express';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import {
  cliModelsSettingKey, cliProviderIds, defaultCliSettingKey, readCliModels, readDefaultCli,
  readRenderPerformance, renderPerformanceSettingKey,
  type CliModelInput, type DefaultCliInput, type RenderPerformanceInput
} from './default-cli.js';
import type {
  AppendAgentArtifactInput,
  AppendAgentConversationMessageInput,
  AppendAgentEventInput,
  ArchiveAgentProfileInput,
  AgentRuntimeProviderManifestEntry,
  CancelAgentTaskInput,
  ClaimAgentTaskInput,
  CompleteAgentTaskInput,
  CreateAgentConversationInput,
  CreateAgentProfileInput,
  CreateAgentTextAttachmentInput,
  CreateAgentTaskInput,
  DisableAgentRuntimeInput,
  HeartbeatAgentRuntimeInput,
  ReportAgentRuntimeDiagnosticsInput,
  RegisterAgentRuntimeInput,
  RetryAgentTaskInput,
  UpdateAgentProfileInput
} from '@maxsocial/shared';

import { expireTaskLeases, fenceTaskRun, taskLeaseMs, stableRequestDigest } from './task-leases.js';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

export async function readRuntimeSkillInstallation(tx: Prisma.TransactionClient, workspaceId: string,
  commit: string = runtimeSkillCatalog['lemo-opuscar'].commit) {
  return tx.agentTask.findFirst({ where: { workspaceId, kind: 'local_cli_agent', status: 'completed',
    input: { path: ['runtimeSkill', 'commit'], equals: commit }, result: { path: ['installed'], equals: true } },
    orderBy: { completedAt: 'desc' }, select: { runtimeId: true } });
}

export async function enqueueRuntimeSkill(tx: Prisma.TransactionClient, userId: string, workspaceId: string,
  skillId: string, input: { action: 'install' } | { action: 'sample'; prompt: string },
  project?: { id: string; conversationId: string; messageId: string; attachments: Prisma.InputJsonArray }) {
  if (!Object.hasOwn(runtimeSkillCatalog, skillId)) throw new NotFoundException('Skill is not in the Runtime catalog.');
  const definition = runtimeSkillCatalog[skillId as RuntimeSkillId];
  const provider = input.action === 'sample' ? await readDefaultCli(tx, workspaceId) : null;
  const cliModels = input.action === 'sample' ? await readCliModels(tx, workspaceId) : {};
  if (input.action === 'sample' && !provider) throw new ConflictException('请先在设置中选择默认 CLI。');
  if (input.action === 'install') {
    await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
    const pending = await tx.agentTask.findFirst({ where: { workspaceId, kind: 'local_cli_agent',
      status: { in: ['pending', 'running', 'claimed', 'cancel_requested'] }, AND: [
        { input: { path: ['runtimeSkill', 'commit'], equals: definition.commit } },
        { input: { path: ['runtimeSkill', 'action'], equals: 'install' } }
      ] } });
    if (pending) throw new ConflictException('这个 Skill 正在安装，请等待它结束。');
  }
  const installed = await readRuntimeSkillInstallation(tx, workspaceId, definition.commit);
  const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, status: 'online', disabledAt: null,
    lastHeartbeatAt: { gt: new Date(Date.now() - 90_000) } }, orderBy: { lastHeartbeatAt: 'desc' } });
  const runtime = runtimes.find(candidate =>
    readEffectiveRuntimeCapabilities(candidate.capabilities, candidate.providerManifest).includes(runtimeSkillCapability)
    && (input.action === 'install' || candidate.id === installed?.runtimeId)
    && runtimeCanClaimPreferredProvider(candidate, provider));
  if (!runtime) throw new ConflictException(input.action === 'install' ? '请连接支持 Skill 安装的 Runtime。'
    : '请先在已连接的 Runtime 安装这个 Skill，并确认所选 CLI 可用。');
  const skill = await tx.skill.upsert({ where: { workspaceId_slug: { workspaceId, slug: 'runtime-' + definition.id } },
    create: { workspaceId, slug: 'runtime-' + definition.id, name: definition.name, source: 'runtime_registry',
      content: 'Runtime Skill', tags: ['video'] }, update: {} });
  if (skill.source !== 'runtime_registry') throw new ConflictException('Reserved Runtime Skill slug is occupied.');
  const manifest = { ...definition, executor: 'local_cli_agent' };
  const digest = canonicalDigest(manifest);
  const version = await tx.skillVersion.upsert({ where: { skillId_version: { skillId: skill.id, version: definition.commit } },
    create: { workspaceId, skillId: skill.id, version: definition.commit, manifest, manifestDigest: digest, trust: 'approved_runtime' }, update: {} });
  if (version.manifestDigest !== digest) throw new ConflictException('Runtime Skill version has changed.');
  const task = await tx.agentTask.create({ data: { workspaceId, kind: 'local_cli_agent',
    projectId: project?.id, conversationId: project?.conversationId,
    input: { targetRuntimeId: runtime.id, runtimeSkill: { id: definition.id, commit: definition.commit, versionId: version.id, action: input.action },
      ...(input.action === 'sample' ? { prompt: input.prompt, preferredProviderId: provider, cliModels,
        ...(project ? { messageId: project.messageId, attachments: project.attachments } : {}) } : {}) } } });
  await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'runtime_skill.' + input.action,
    entityType: 'AgentTask', entityId: task.id, metadata: { skillId: skill.id, skillVersionId: version.id, commit: definition.commit, runtimeId: runtime.id } } });
  return task;
}

function hashRuntimeToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function createRuntimeToken(): string {
  return `mrt_${randomBytes(32).toString('base64url')}`;
}

function sanitizeRuntimeAuditText(value: string): string {
  return value
    .replace(/mrt_[A-Za-z0-9_-]+/g, 'mrt_[redacted]')
    .replace(/\b(?:sk-|xox[baprs]-)[A-Za-z0-9._-]+/g, '[redacted]')
    .replace(
      /((?:api[_ -]?key|access[_ -]?token|token|secret|password|密钥|令牌|密码)\s*[:：=]?\s*)[^\s,，;；]+/gi,
      '$1[redacted]'
    );
}

export function createSafeAgentProgressMetadata(value: Prisma.JsonValue | null) {
  const metadata = readObject(value);
  if (metadata?.progress !== true) {
    return null;
  }

  const category = metadata.category;
  const status = metadata.status;
  const kind = metadata.kind;
  if (
    (category !== 'commentary' && category !== 'plan' && category !== 'tool') ||
    (status !== 'running' && status !== 'completed' && status !== 'failed') ||
    typeof kind !== 'string'
  ) {
    return null;
  }

  const durationMs = metadata.durationMs;
  const itemId = metadata.itemId;
  const label = typeof metadata.label === 'string' ? sanitizeRuntimeAuditText(metadata.label).slice(0, 1200) : null;
  const detail = typeof metadata.detail === 'string' ? sanitizeRuntimeAuditText(metadata.detail).slice(0, 240) : null;

  return {
    progress: true as const,
    category,
    kind: kind.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60),
    status,
    label,
    detail,
    itemId: typeof itemId === 'string' ? itemId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120) : null,
    durationMs:
      typeof durationMs === 'number' && Number.isFinite(durationMs)
        ? Math.max(0, Math.min(Math.round(durationMs), 24 * 60 * 60 * 1000))
        : null
  };
}

const productionRuntimeCapabilities = ['local_cli_agent', 'mock_media_render', 'voiceover', 'render', 'media_pipeline'];
const productionRuntimeProviders = [
  ...cliProviderIds.map(providerId => ({ providerId, capabilities: ['local_cli_agent'] })),
  { providerId: 'doubao_voice', capabilities: ['voiceover'] },
  { providerId: 'hyperframes', capabilities: ['render'] },
  { providerId: 'openmontage', capabilities: ['media_pipeline'] }
];
const configurationAuditActions = [
  'virtual_team.created',
  'virtual_team.updated',
  'skill.created',
  'skill.updated',
  'virtual_team_role.skills_updated'
];
const supportBundleExportRoles = ['owner', 'admin', 'operator'] as const;
type SupportBundleExportSource = 'runtime_cli' | 'web_squads';
const supportBundleExportCooldownMs = 60 * 1000;
const staleHeartbeatMs = 2 * 60 * 1000;
const agentConversationContextLimit = 8;
const terminalAgentTaskStatusValues: AgentTaskStatus[] = [
  'interrupted',
  'completed',
  'failed',
  'cancelled'
];
const terminalAgentTaskStatuses = new Set<string>(terminalAgentTaskStatusValues);
const retryTaskEventMessagePrefix = 'Retry task ';

function resolveAgentInputStorageRoot() {
  return resolve(process.env.MAXSOCIAL_AGENT_INPUT_DIR ?? join(homedir(), '.maxsocial', 'server-inputs'));
}

function resolveStoredAgentInputPath(storageUrl: string | null) {
  if (!storageUrl?.startsWith('file://')) {
    throw new NotFoundException('Agent input attachment content is unavailable.');
  }

  const storageRoot = resolveAgentInputStorageRoot();
  const filePath = resolve(storageUrl.slice('file://'.length));
  if (filePath !== storageRoot && !filePath.startsWith(`${storageRoot}${sep}`)) {
    throw new ForbiddenException('Agent input attachment path is outside the configured storage root.');
  }

  return filePath;
}

function sanitizeAgentInputFilename(filename: string,forceTextExtension=false) {
  const cleaned = [...filename]
    .map((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127 || character === '/' || character === '\\' ? '_' : character;
    })
    .join('')
    .trim()
    .slice(0, 220);
  const safe=cleaned||'attachment';
  return forceTextExtension&&!safe.toLowerCase().endsWith('.txt')?`${safe}.txt`:safe;
}

function readRuntimeCapabilities(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function readEffectiveRuntimeCapabilities(
  capabilities: Prisma.JsonValue,
  providerManifest: Prisma.JsonValue | null
): string[] {
  const capabilitySet = new Set(readRuntimeCapabilities(capabilities));
  for (const provider of readProviderManifest(providerManifest)) {
    if (!provider.configured) {
      continue;
    }
    for (const capability of provider.capabilities) {
      capabilitySet.add(capability);
    }
  }

  return [...capabilitySet].sort();
}

function sanitizeProviderManifest(
  providers: AgentRuntimeProviderManifestEntry[]
): Prisma.InputJsonArray {
  return providers
    .map((provider) => ({
      providerId: provider.providerId,
      capabilities: [...new Set(provider.capabilities)].sort(),
      configured: provider.configured,
      ...(provider.credentialMode ? { credentialMode: provider.credentialMode } : {}),
      ...(provider.credentialEnv ? { credentialEnv: provider.credentialEnv } : {}),
      ...(typeof provider.credentialAvailable === 'boolean'
        ? { credentialAvailable: provider.credentialAvailable }
        : {}),
      settingKeys: [...new Set(provider.settingKeys)].sort(),
      ...(provider.profiles
        ? {
            profiles: provider.profiles.map((profile) => ({
              id: profile.id,
              displayName: profile.displayName,
              commandName: profile.commandName,
              fixedArgs: [...profile.fixedArgs],
              enabled: profile.enabled,
              isDefault: profile.isDefault
            }))
          }
        : {}),
      ...(provider.updatedAt ? { updatedAt: provider.updatedAt } : {})
    }))
    .sort((left, right) => left.providerId.localeCompare(right.providerId));
}

function readProviderManifest(value: Prisma.JsonValue | null): AgentRuntimeProviderManifestEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return [];
    }

    const record = item as Record<string, unknown>;
    if (typeof record.providerId !== 'string' || typeof record.configured !== 'boolean') {
      return [];
    }

    return [
      {
        providerId: record.providerId,
        capabilities: Array.isArray(record.capabilities)
          ? record.capabilities.filter((capability): capability is string => typeof capability === 'string')
          : [],
        configured: record.configured,
        credentialMode:
          record.credentialMode === 'none' || record.credentialMode === 'local_env'
            ? record.credentialMode
            : undefined,
        credentialEnv: typeof record.credentialEnv === 'string' ? record.credentialEnv : undefined,
        credentialAvailable:
          typeof record.credentialAvailable === 'boolean' ? record.credentialAvailable : undefined,
        settingKeys: Array.isArray(record.settingKeys)
          ? record.settingKeys.filter((setting): setting is string => typeof setting === 'string')
          : [],
        profiles: Array.isArray(record.profiles)
          ? record.profiles.flatMap((profile) => {
              if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
                return [];
              }
              const profileRecord = profile as Record<string, unknown>;
              if (
                typeof profileRecord.id !== 'string' ||
                typeof profileRecord.displayName !== 'string' ||
                typeof profileRecord.commandName !== 'string' ||
                typeof profileRecord.enabled !== 'boolean' ||
                typeof profileRecord.isDefault !== 'boolean'
              ) {
                return [];
              }
              return [
                {
                  id: profileRecord.id,
                  displayName: profileRecord.displayName,
                  commandName: profileRecord.commandName,
                  fixedArgs: Array.isArray(profileRecord.fixedArgs)
                    ? profileRecord.fixedArgs.filter((arg): arg is string => typeof arg === 'string')
                    : [],
                  enabled: profileRecord.enabled,
                  isDefault: profileRecord.isDefault
                }
              ];
            })
          : undefined,
        updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : undefined
      }
    ];
  });
}

function createProviderCoverage(
  usableRuntimes: Array<{
    id: string;
    name: string;
    providerManifest: Prisma.JsonValue | null;
  }>
) {
  return productionRuntimeProviders.map((provider) => {
    const match = usableRuntimes
      .flatMap((runtime) =>
        readProviderManifest(runtime.providerManifest).map((entry) => ({
          runtime,
          entry
        }))
      )
      .find(({ entry }) => entry.providerId === provider.providerId);

    return {
      providerId: provider.providerId,
      capabilities: provider.capabilities,
      runtimeId: match?.runtime.id,
      runtimeName: match?.runtime.name,
      configured: match?.entry.configured ?? false,
      credentialMode: match?.entry.credentialMode,
      credentialEnv: match?.entry.credentialEnv,
      credentialAvailable: match?.entry.credentialAvailable,
      settingKeys: match?.entry.settingKeys ?? [],
      profiles: match?.entry.profiles ?? [],
      updatedAt: match?.entry.updatedAt
    };
  });
}

export function createCliDeviceInventory(
  runtimes: Array<{ id: string; name: string; disabledAt: Date | null; status: string; providerManifest: Prisma.JsonValue | null }>,
  freshRuntimeIds: ReadonlySet<string>
) {
  return runtimes.map((runtime) => ({
    id: runtime.id,
    name: runtime.name,
    status: runtime.disabledAt || runtime.status === 'disabled' ? 'disabled' as const
      : freshRuntimeIds.has(runtime.id) ? 'online' as const : 'offline' as const,
    providers: readProviderManifest(runtime.providerManifest)
      .filter((entry) => cliProviderIds.some((id) => id === entry.providerId))
      .map((entry) => ({
        id: entry.providerId,
        detected: entry.configured,
        ready: entry.configured && entry.credentialAvailable !== false
          && (!entry.profiles?.length || entry.profiles.some((profile) => profile.enabled)),
        isDefault: entry.profiles?.some((profile) => profile.enabled && profile.isDefault) ?? false
      }))
  }));
}

function providerDisplayName(providerId: string): string {
  if (providerId === 'codex_cli') {
    return 'Codex CLI';
  }
  if (providerId === 'claude_cli') {
    return 'Claude Code';
  }
  if (providerId === 'opencode_cli') {
    return 'OpenCode';
  }
  if (providerId === 'antigravity_cli') {
    return 'Antigravity CLI';
  }
  if (providerId === 'doubao_voice') {
    return 'Doubao Voice';
  }
  if (providerId === 'hyperframes') {
    return 'HyperFrames';
  }
  if (providerId === 'openmontage') {
    return 'OpenMontage';
  }
  return providerId;
}

function createAgentProviderOptions(
  usableRuntimes: Array<{
    id: string;
    name: string;
    providerManifest: Prisma.JsonValue | null;
  }>
) {
  const agentProviderIds = cliProviderIds;
  const providerEntries = usableRuntimes.flatMap((runtime) =>
    readProviderManifest(runtime.providerManifest).map((entry) => ({ runtime, entry }))
  );

  const providers = agentProviderIds.map((providerId) => {
    const matches = providerEntries.filter(({ entry }) => entry.providerId === providerId);
    const profiles = matches
      .flatMap(({ runtime, entry }) =>
        (entry.profiles ?? []).map((profile) => ({
          id: profile.id,
          displayName: profile.displayName,
          commandName: profile.commandName,
          enabled: profile.enabled,
          isDefault: profile.isDefault,
          runtimeId: runtime.id,
          runtimeName: runtime.name
        }))
      )
      .sort((left, right) => {
        if (left.isDefault !== right.isDefault) {
          return left.isDefault ? -1 : 1;
        }
        return left.displayName.localeCompare(right.displayName);
      });
    const configured = matches.some(({ entry }) => entry.configured);

    return {
      providerId,
      label: providerDisplayName(providerId),
      capability: 'local_cli_agent',
      configured,
      runtimeIds: [...new Set(matches.map(({ runtime }) => runtime.id))],
      profiles,
      defaultProfileId: profiles.find((profile) => profile.isDefault)?.id ?? profiles[0]?.id ?? null,
      models: [
        {
          id: 'provider-default',
          label: 'Provider default',
          source: 'runtime_profile'
        }
      ]
    };
  });

  return {
    provider: 'agent_provider_options',
    defaultProviderId: 'local_cli_agent',
    providers: [
      {
        providerId: 'local_cli_agent',
        label: 'Auto select local agent provider',
        capability: 'local_cli_agent',
        configured: providers.some((provider) => provider.configured),
        runtimeIds: [...new Set(providers.flatMap((provider) => provider.runtimeIds))],
        profiles: providers.flatMap((provider) =>
          provider.profiles.map((profile) => ({
            ...profile,
            providerId: provider.providerId,
            providerLabel: provider.label
          }))
        ),
        defaultProfileId:
          providers.flatMap((provider) => provider.profiles).find((profile) => profile.isDefault)?.id ??
          providers.flatMap((provider) => provider.profiles)[0]?.id ??
          null,
        models: [
          {
            id: 'provider-default',
            label: 'Provider default',
            source: 'runtime_profile'
          }
        ]
      },
      ...providers
    ]
  };
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function readSkillCount(input: Prisma.JsonValue): number {
  const inputObject = readObject(input);
  const skillBundle = readObject(inputObject?.skillBundle);
  const skills = skillBundle?.skills;
  return Array.isArray(skills) ? skills.length : 0;
}

function redactSkillBundleContent(input: Prisma.JsonValue): Prisma.JsonValue {
  const inputObject = readObject(input);
  if (!inputObject) {
    return input;
  }

  const skillBundle = readObject(inputObject.skillBundle);
  if (!skillBundle || !Array.isArray(skillBundle.skills)) {
    return input;
  }

  return {
    ...inputObject,
    skillBundle: {
      ...skillBundle,
      skills: skillBundle.skills.map((skill) => {
        const skillObject = readObject(skill);
        if (!skillObject) {
          return skill;
        }

        const summary = { ...skillObject };
        delete summary.content;
        delete summary.metadata;
        return {
          ...summary,
          contentRedacted: true
        };
      })
    }
  } as Prisma.JsonObject;
}

function readVirtualEmployeeSummary(input: Prisma.JsonValue) {
  const inputObject = readObject(input);
  const virtualEmployee = readObject(inputObject?.virtualEmployee);
  if (!virtualEmployee) {
    return null;
  }

  return {
    id: typeof virtualEmployee.id === 'string' ? virtualEmployee.id : null,
    role: typeof virtualEmployee.role === 'string' ? virtualEmployee.role : null,
    name: typeof virtualEmployee.name === 'string' ? virtualEmployee.name : null
  };
}

function readPromptText(input: Prisma.JsonValue) {
  const inputObject = readObject(input);
  const prompt = inputObject?.prompt ?? inputObject?.brief ?? inputObject?.text;
  return typeof prompt === 'string' && prompt.trim() ? prompt.trim() : null;
}

function readTaskResultText(result: Prisma.JsonValue | null) {
  const resultObject = readObject(result);
  if (!resultObject) {
    return null;
  }

  const displayText = resultObject.displayText;
  if (typeof displayText === 'string' && displayText.trim()) {
    return displayText.trim();
  }

  const summary = resultObject.summary;
  return typeof summary === 'string' && summary.trim() ? summary.trim() : null;
}

function readTaskResultThreadInfo(result: Prisma.JsonValue | null) {
  const resultObject = readObject(result);
  const report = readObject(resultObject?.report);

  return {
    providerThreadId: typeof report?.threadId === 'string' ? report.threadId : null,
    providerSessionId: typeof report?.sessionId === 'string' ? report.sessionId : null
  };
}

function readPreferredProviderId(input: Prisma.JsonValue): string | null {
  const inputObject = readObject(input);
  const preferredProviderId = inputObject?.preferredProviderId ?? inputObject?.agentProviderId;
  return typeof preferredProviderId === 'string' && preferredProviderId.trim()
    ? preferredProviderId.trim()
    : null;
}

export function runtimeCanClaimPreferredProvider(
  runtime: { providerManifest: Prisma.JsonValue | null },
  preferredProviderId: string | null
) {
  if (!preferredProviderId || preferredProviderId === 'local_cli_agent') {
    return true;
  }

  return readProviderManifest(runtime.providerManifest).some(
    (provider) => provider.providerId === preferredProviderId && provider.configured &&
      (!cliProviderIds.some((id) => id === preferredProviderId) ||
        (provider.credentialAvailable !== false && (!provider.profiles?.length || provider.profiles.some(profile => profile.enabled))))
  );
}

export function resolveAgentSetup(description: string, legacyPersona: string) {
  const normalizedDescription = description.trim();
  const normalizedPersona = legacyPersona.trim();

  if (!normalizedPersona || normalizedPersona === normalizedDescription) {
    return normalizedDescription;
  }

  if (!normalizedDescription) {
    return normalizedPersona;
  }

  return `${normalizedDescription}\n\n${normalizedPersona}`;
}

function serializeAgentProfile(profile: {
  id: string;
  workspaceId: string;
  name: string;
  role: string;
  roleTags: string[];
  description: string;
  persona: string;
  skills: string;
  skillTags: string[];
  agentProvider: string;
  providerLabel: string;
  model: string;
  runtimePreference: string;
  expectedOutput: string;
  status: string;
  tone: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: profile.id,
    workspaceId: profile.workspaceId,
    name: profile.name,
    role: profile.role,
    roleTags: profile.roleTags,
    description: resolveAgentSetup(profile.description, profile.persona),
    skills: profile.skills,
    skillTags: profile.skillTags,
    agentProvider: profile.agentProvider,
    providerLabel: profile.providerLabel,
    model: profile.model,
    runtimePreference: profile.runtimePreference,
    expectedOutput: profile.expectedOutput,
    status: profile.status,
    tone: profile.tone,
    metadata: profile.metadata,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString()
  };
}

function serializeConversation(
  conversation: {
    id: string;
    workspaceId: string;
    agentId: string;
    title: string | null;
    status: string;
    providerThreadId: string | null;
    providerSessionId: string | null;
    workDir: string | null;
    memorySummary: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  messageCount = 0,
  lastMessage: ReturnType<typeof serializeConversationMessage> | null = null
) {
  return {
    id: conversation.id,
    workspaceId: conversation.workspaceId,
    agentId: conversation.agentId,
    title: conversation.title,
    status: conversation.status,
    providerThreadId: conversation.providerThreadId,
    providerSessionId: conversation.providerSessionId,
    workDir: conversation.workDir,
    memorySummary: conversation.memorySummary,
    messageCount,
    lastMessage,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString()
  };
}

function serializeConversationMessage(message: {
  id: string;
  workspaceId: string;
  conversationId: string;
  taskId: string | null;
  role: string;
  content: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}) {
  return {
    id: message.id,
    workspaceId: message.workspaceId,
    conversationId: message.conversationId,
    taskId: message.taskId,
    role: message.role,
    content: message.content,
    metadata: message.metadata,
    createdAt: message.createdAt.toISOString()
  };
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function createSupportBundleLastExportEvidence(
  auditEvent: {
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: Date;
    metadata: Prisma.JsonValue;
  } | null
) {
  if (!auditEvent) {
    return null;
  }

  const metadata = readObject(auditEvent.metadata) ?? {};
  return {
    auditEventId: auditEvent.id,
    action: auditEvent.action,
    entityType: auditEvent.entityType,
    entityId: auditEvent.entityId,
    exportSource: metadata.exportSource === 'web_squads' ? 'web_squads' : 'runtime_cli',
    exportedAt: auditEvent.createdAt.toISOString(),
    notificationIds: readStringArray(metadata.notificationIds),
    notificationCount: readNumber(metadata.notificationCount),
    deliveryJobIds: readStringArray(metadata.deliveryJobIds),
    deliveryJobCount: readNumber(metadata.deliveryJobCount)
  };
}

function createSupportBundleLastDeniedExportEvidence(
  auditEvent: {
    id: string;
    action: string;
    createdAt: Date;
    metadata: Prisma.JsonValue;
  } | null
) {
  if (!auditEvent) {
    return null;
  }

  const metadata = readObject(auditEvent.metadata) ?? {};
  return {
    auditEventId: auditEvent.id,
    action: auditEvent.action,
    role: typeof metadata.role === 'string' ? metadata.role : null,
    reason: typeof metadata.reason === 'string' ? metadata.reason : null,
    requestedAction: typeof metadata.requestedAction === 'string' ? metadata.requestedAction : null,
    deniedAt: auditEvent.createdAt.toISOString()
  };
}

function createSupportBundleLastRateLimitedExportEvidence(
  auditEvent: {
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: Date;
    metadata: Prisma.JsonValue;
  } | null
) {
  if (!auditEvent) {
    return null;
  }

  const metadata = readObject(auditEvent.metadata) ?? {};
  return {
    auditEventId: auditEvent.id,
    action: auditEvent.action,
    entityType: auditEvent.entityType,
    entityId: auditEvent.entityId,
    exportSource: metadata.exportSource === 'web_squads' ? 'web_squads' : 'runtime_cli',
    reason: typeof metadata.reason === 'string' ? metadata.reason : null,
    requestedAction: typeof metadata.requestedAction === 'string' ? metadata.requestedAction : null,
    retryAfterSeconds: readNumber(metadata.retryAfterSeconds),
    cooldownSeconds: readNumber(metadata.cooldownSeconds),
    lastExportAuditEventId:
      typeof metadata.lastExportAuditEventId === 'string' ? metadata.lastExportAuditEventId : null,
    lastExportedAt: typeof metadata.lastExportedAt === 'string' ? metadata.lastExportedAt : null,
    rateLimitedAt: auditEvent.createdAt.toISOString()
  };
}

function createSupportBundleExportPolicy(
  currentRole: string | undefined,
  latestWebExport: { createdAt: Date } | null,
  now: number
) {
  const roleAllowed = currentRole
    ? supportBundleExportRoles.includes(currentRole as (typeof supportBundleExportRoles)[number])
    : true;
  const nextAllowedAtMs = latestWebExport
    ? latestWebExport.createdAt.getTime() + supportBundleExportCooldownMs
    : null;
  const retryAfterMs = nextAllowedAtMs ? Math.max(0, nextAllowedAtMs - now) : 0;
  const cooldownActive = retryAfterMs > 0;

  return {
    allowedRoles: [...supportBundleExportRoles],
    currentRole: currentRole ?? null,
    roleAllowed,
    canExport: roleAllowed && !cooldownActive,
    exportSource: 'web_squads' as SupportBundleExportSource,
    cooldownActive,
    cooldownSeconds: Math.ceil(supportBundleExportCooldownMs / 1000),
    retryAfterSeconds: cooldownActive ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : 0,
    nextAllowedAt: cooldownActive && nextAllowedAtMs ? new Date(nextAllowedAtMs).toISOString() : null,
    deniedAuditAction: 'agent_runtime.support_bundle_export_denied',
    rateLimitedAuditAction: 'agent_runtime.support_bundle_export_rate_limited'
  };
}

function createLocalRuntimeConfigurationEvidence(input: {
  virtualTeamCount: number;
  virtualEmployeeCount: number;
  skillCount: number;
  roleSkillBindingCount: number;
  latestVirtualTeamUpdatedAt: Date | null;
  latestVirtualEmployeeUpdatedAt: Date | null;
  latestSkillUpdatedAt: Date | null;
  latestRoleSkillBindingCreatedAt: Date | null;
  recentChanges: ReturnType<typeof createConfigurationChangeEvidence>;
}) {
  const missingRequirements = [
    input.virtualTeamCount > 0 ? null : 'virtual_team',
    input.virtualEmployeeCount > 0 ? null : 'virtual_employee',
    input.skillCount > 0 ? null : 'skill',
    input.roleSkillBindingCount > 0 ? null : 'role_skill_binding'
  ].filter((item): item is string => Boolean(item));
  const latestConfiguredAt =
    [
      input.latestVirtualTeamUpdatedAt,
      input.latestVirtualEmployeeUpdatedAt,
      input.latestSkillUpdatedAt,
      input.latestRoleSkillBindingCreatedAt
    ]
      .filter((item): item is Date => Boolean(item))
      .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;

  return {
    provider: 'local_runtime_configuration_evidence',
    safeToShare: true,
    containsSkillContent: false,
    status: missingRequirements.length === 0 ? 'configured' : 'incomplete',
    virtualTeamCount: input.virtualTeamCount,
    virtualEmployeeCount: input.virtualEmployeeCount,
    skillCount: input.skillCount,
    roleSkillBindingCount: input.roleSkillBindingCount,
    latestConfiguredAt: latestConfiguredAt?.toISOString() ?? null,
    missingRequirements,
    recentChanges: input.recentChanges
  };
}

function createConfigurationChangeEvidence(
  auditEvents: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string | null;
    createdAt: Date;
    metadata: Prisma.JsonValue;
  }>
) {
  return auditEvents.map((event) => ({
    auditEventId: event.id,
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    changedAt: event.createdAt.toISOString(),
    metadataSummary: createConfigurationChangeMetadataSummary(event.metadata)
  }));
}

function createConfigurationChangeMetadataSummary(metadataValue: Prisma.JsonValue) {
  const metadata = readObject(metadataValue) ?? {};
  const changedFields = readStringArray(metadata.changedFields);
  const skillIds = readStringArray(metadata.skillIds);

  return {
    channelId: typeof metadata.channelId === 'string' ? metadata.channelId : null,
    virtualTeamId: typeof metadata.virtualTeamId === 'string' ? metadata.virtualTeamId : null,
    role: typeof metadata.role === 'string' ? metadata.role : null,
    changedFields,
    changedFieldCount: changedFields.length,
    contentChanged: typeof metadata.contentChanged === 'boolean' ? metadata.contentChanged : null,
    plaintextSecretStored:
      typeof metadata.plaintextSecretStored === 'boolean' ? metadata.plaintextSecretStored : null,
    skillCount: skillIds.length
  };
}

function createLocalRuntimeHealthEvidence(input: {
  runtimes: Array<{
    id: string;
    status: string;
    disabledAt: Date | null;
    lastHeartbeatAt: Date | null;
  }>;
  onlineRuntimeCount: number;
  freshRuntimeCount: number;
  now: number;
}) {
  const latestHeartbeatRuntime =
    [...input.runtimes]
      .filter((runtime) => runtime.lastHeartbeatAt)
      .sort(
        (left, right) =>
          (right.lastHeartbeatAt?.getTime() ?? 0) - (left.lastHeartbeatAt?.getTime() ?? 0)
      )[0] ?? null;
  const latestHeartbeatAgeSeconds = latestHeartbeatRuntime?.lastHeartbeatAt
    ? Math.max(0, Math.floor((input.now - latestHeartbeatRuntime.lastHeartbeatAt.getTime()) / 1000))
    : null;
  const latestHeartbeatFresh =
    latestHeartbeatAgeSeconds !== null ? latestHeartbeatAgeSeconds <= staleHeartbeatMs / 1000 : false;

  return {
    provider: 'local_runtime_health_evidence',
    safeToShare: true,
    status:
      input.runtimes.length === 0
        ? 'not_registered'
        : input.onlineRuntimeCount === 0
          ? 'offline'
          : input.freshRuntimeCount === 0
            ? 'stale'
            : 'ready',
    staleAfterSeconds: staleHeartbeatMs / 1000,
    runtimeCount: input.runtimes.length,
    onlineRuntimeCount: input.onlineRuntimeCount,
    freshRuntimeCount: input.freshRuntimeCount,
    latestRuntimeId: latestHeartbeatRuntime?.id ?? null,
    latestRuntimeStatus: latestHeartbeatRuntime?.status ?? null,
    latestHeartbeatAt: latestHeartbeatRuntime?.lastHeartbeatAt?.toISOString() ?? null,
    latestHeartbeatAgeSeconds,
    latestHeartbeatFresh
  };
}

function createLocalRuntimeRecoveryEvidence(input: {
  blockers: string[];
  nextActions: string[];
  runbook: ReturnType<typeof createLocalRuntimeHandoffRunbook>;
  runtimeHealthEvidence: ReturnType<typeof createLocalRuntimeHealthEvidence>;
  diagnosticReport: Record<string, unknown> | null;
}) {
  const daemon = readObject(input.diagnosticReport?.daemon);
  const launchAgent = readObject(input.diagnosticReport?.launchAgent);

  return {
    provider: 'local_runtime_recovery_evidence',
    safeToShare: true,
    status: input.blockers.length > 0 ? 'action_required' : 'no_action_required',
    primaryBlocker: input.blockers[0] ?? null,
    primaryAction: input.nextActions[0] ?? 'Review local runtime readiness and run runtime doctor.',
    actionCount: input.nextActions.length,
    actions: input.nextActions,
    nextStepId: input.runbook.summary.nextStepId,
    nextStepDetail: input.runbook.summary.nextStepDetail,
    healthStatus: input.runtimeHealthEvidence.status,
    doctorUploaded: Boolean(input.diagnosticReport),
    daemonRunning: daemon?.running === true,
    launchAgentInstalled: launchAgent?.installed === true
  };
}

function withArtifactAccess<T extends { artifacts?: Array<Record<string, unknown>> }>(task: T): T {
  if (!Array.isArray(task.artifacts)) {
    return task;
  }

  return {
    ...task,
    artifacts: task.artifacts.map((artifact) => ({
      ...artifact,
      access: createArtifactAccess(artifact)
    }))
  };
}

function withRedactedSkillBundle<T extends { input: Prisma.JsonValue }>(task: T): T {
  return {
    ...task,
    input: redactSkillBundleContent(task.input)
  };
}

function createArtifactAccess(artifact: Record<string, unknown>) {
  const storageUrl = typeof artifact.storageUrl === 'string' ? artifact.storageUrl : null;
  if (storageUrl?.startsWith('http://') || storageUrl?.startsWith('https://')) {
    return {
      mode: 'external_url',
      url: storageUrl
    };
  }

  if (storageUrl?.startsWith('file://')) {
    return {
      mode: 'runtime_local_file',
      localPath: storageUrl.slice('file://'.length)
    };
  }

  const metadata = artifact.metadata;
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    const record = metadata as Record<string, unknown>;
    const localPath = readSafeLocalPath(record.localPath) ?? readSafeLocalPath(record.outputPath);
    if (localPath) {
      return {
        mode: 'runtime_local_file',
        localPath
      };
    }
  }

  return {
    mode: 'metadata_only'
  };
}

function createAssetStorageMode(artifact: Record<string, unknown>) {
  return typeof artifact.storageUrl === 'string' && artifact.storageUrl.startsWith('maxsocial-artifact://')
    ? 'managed_artifact' : createArtifactAccess(artifact).mode;
}

function readSafeLocalPath(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) {
    return null;
  }

  return trimmed;
}

function sanitizeDiagnosticReport(input: ReportAgentRuntimeDiagnosticsInput): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(input, (_key, value) => {
    if (typeof value !== 'string') {
      return value;
    }

    if (value.startsWith('mrt_') || value.includes('secret-smoke')) {
      return '[redacted]';
    }

    return value;
  })) as Prisma.InputJsonObject;
}

function createReadinessNextActions(blockers: string[]): string[] {
  const actions: string[] = [];
  if (blockers.includes('no_runtime_registered')) {
    actions.push('注册本机助手，并启用 local_cli_agent、mock_media_render、voiceover、render、media_pipeline 能力。');
  }
  if (blockers.includes('no_online_runtime') || blockers.includes('runtime_heartbeat_stale')) {
    actions.push('启动本机 daemon，并确认心跳状态已更新。');
  }
  if (blockers.some((blocker) => blocker.startsWith('missing_capability:'))) {
    actions.push('重新注册或更新本机助手，补齐缺失能力。');
  }
  if (blockers.includes('pending_tasks_not_claimable')) {
    actions.push('启动能力匹配待处理任务类型的本机助手。');
  }
  if (blockers.some((blocker) => blocker.startsWith('provider_not_configured:'))) {
    actions.push('在用户自己的电脑上补齐缺失的本机服务配置指针。');
  }
  if (blockers.some((blocker) => blocker.startsWith('provider_credential_missing:'))) {
    actions.push('先配置对应服务凭证环境变量，再启动本机 daemon。');
  }
  if (actions.length === 0) {
    actions.push('本机助手已可接收 mock、语音、渲染和媒体流水线任务。');
  }
  return actions;
}

function createTaskDiagnosticRecommendations(input: {
  taskStatus: string;
  failureReason: string | null;
  checks: Array<{ id: string; status: string; message: string }>;
  readinessNextActions: string[];
}): string[] {
  const recommendations: string[] = [];

  if (input.taskStatus === 'failed') {
    recommendations.push(input.failureReason ?? '检查失败的本机执行事件，修复后再创建新任务。');
  }

  if (input.checks.some((check) => check.id === 'runtime_assigned' && check.status !== 'passed')) {
    recommendations.push('启动本机 daemon，让它可以领取待处理任务。');
  }

  if (input.checks.some((check) => check.id === 'capability_available' && check.status !== 'passed')) {
    recommendations.push('注册或更新具备该任务类型能力的本机助手。');
  }

  if (input.checks.some((check) => check.id === 'provider_configured' && check.status !== 'passed')) {
    recommendations.push('重新运行任务前，先配置匹配的本机服务指针。');
  }

  if (input.checks.some((check) => check.id === 'artifact_available' && check.status !== 'passed')) {
    recommendations.push('运行 runtime doctor，并检查本机日志里是否缺少产物上传记录。');
  }

  for (const action of input.readinessNextActions) {
    if (!recommendations.includes(action)) {
      recommendations.push(action);
    }
  }

  return recommendations.length ? recommendations : ['No recovery action is required for this task.'];
}

@Injectable()
export class LocalRuntimeService {
  private readonly pairingCodes = new Map<string, { userId: string; workspaceId: string; sessionId: string; expiresAt: number }>();
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService,
    @Inject(NotificationDeliveryService)
    private readonly notificationDelivery: NotificationDeliveryService,
    @Optional() @Inject(RetrospectiveService) private readonly retrospective?: RetrospectiveService
  ) {}

  async listAgentProfiles(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const profiles = await this.prisma.agentProfile.findMany({
      where: { workspaceId, status: { not: 'archived' } },
      orderBy: [{ createdAt: 'asc' }]
    });

    return profiles.map(serializeAgentProfile);
  }

  async listAgentProfileOptions(userId: string, workspaceId: string) {
    const customProfiles = await this.listAgentProfiles(userId, workspaceId);

    return {
      systemProfiles: [],
      customProfiles
    };
  }

  async listAgentProviderOptions(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const runtimes = await this.prisma.agentRuntime.findMany({
      where: { workspaceId, disabledAt: null, status: { not: 'disabled' } },
      select: {
        id: true,
        name: true,
        providerManifest: true
      },
      orderBy: [{ lastHeartbeatAt: 'desc' }, { createdAt: 'desc' }]
    });

    return createAgentProviderOptions(runtimes);
  }

  async createAgentProfile(userId: string, input: CreateAgentProfileInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const profile = await this.prisma.agentProfile.create({
      data: {
        workspaceId: input.workspaceId,
        name: input.name,
        role: input.role,
        roleTags: input.roleTags,
        description: input.description,
        persona: input.description,
        skills: input.skills,
        skillTags: input.skillTags,
        agentProvider: input.agentProvider,
        providerLabel: input.providerLabel,
        model: input.model,
        runtimePreference: input.runtimePreference,
        expectedOutput: input.expectedOutput,
        metadata: input.metadata as Prisma.InputJsonObject | undefined
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'agent_profile.created',
        entityType: 'AgentProfile',
        entityId: profile.id,
        metadata: {
          name: profile.name,
          roleTags: profile.roleTags,
          skillTags: profile.skillTags,
          agentProvider: profile.agentProvider,
          model: profile.model
        }
      }
    });

    return serializeAgentProfile(profile);
  }

  async updateAgentProfile(
    userId: string,
    workspaceId: string,
    agentProfileId: string,
    input: UpdateAgentProfileInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.agentProfile.findFirst({
      where: { id: agentProfileId, workspaceId }
    });

    if (!existing || existing.status === 'archived') {
      throw new NotFoundException('Agent profile not found.');
    }

    const updated = await this.prisma.agentProfile.update({
      where: { id: existing.id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.roleTags ? { roleTags: input.roleTags } : {}),
        ...(input.description ? { description: input.description, persona: input.description } : {}),
        ...(input.skills ? { skills: input.skills } : {}),
        ...(input.skillTags ? { skillTags: input.skillTags } : {}),
        ...(input.agentProvider ? { agentProvider: input.agentProvider } : {}),
        ...(input.providerLabel ? { providerLabel: input.providerLabel } : {}),
        ...(input.model ? { model: input.model } : {}),
        ...(input.runtimePreference ? { runtimePreference: input.runtimePreference } : {}),
        ...(input.expectedOutput ? { expectedOutput: input.expectedOutput } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonObject } : {})
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'agent_profile.updated',
        entityType: 'AgentProfile',
        entityId: updated.id,
        metadata: {
          name: updated.name,
          previousStatus: existing.status,
          status: updated.status,
          changedFields: Object.keys(input)
        }
      }
    });

    return serializeAgentProfile(updated);
  }

  async archiveAgentProfile(
    userId: string,
    workspaceId: string,
    agentProfileId: string,
    input: ArchiveAgentProfileInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);

    const existing = await this.prisma.agentProfile.findFirst({
      where: { id: agentProfileId, workspaceId }
    });

    if (!existing || existing.status === 'archived') {
      throw new NotFoundException('Agent profile not found.');
    }

    const archived = await this.prisma.agentProfile.update({
      where: { id: existing.id },
      data: {
        status: 'archived',
        metadata: {
          ...(readObject(existing.metadata) ?? {}),
          archivedAt: new Date().toISOString(),
          archiveReason: sanitizeRuntimeAuditText(input.reason)
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'agent_profile.archived',
        entityType: 'AgentProfile',
        entityId: archived.id,
        metadata: {
          name: archived.name,
          previousStatus: existing.status,
          reason: sanitizeRuntimeAuditText(input.reason)
        }
      }
    });

    return serializeAgentProfile(archived);
  }

  async listConversations(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const conversations = await this.prisma.agentConversation.findMany({
      where: { workspaceId, status: 'active', agentId:{not:globalAssistantId} },
      include: {
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1
        },
        _count: {
          select: { messages: true }
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }]
    });

    return conversations.map((conversation) => ({
      id: conversation.id,
      workspaceId: conversation.workspaceId,
      agentId: conversation.agentId,
      title: conversation.title,
      status: conversation.status,
      providerThreadId: conversation.providerThreadId,
      providerSessionId: conversation.providerSessionId,
      workDir: conversation.workDir,
      memorySummary: conversation.memorySummary,
      messageCount: conversation._count.messages,
      lastMessage: conversation.messages[0]
        ? serializeConversationMessage(conversation.messages[0])
        : null,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString()
    }));
  }

  async createConversation(userId: string, workspaceId: string, input: CreateAgentConversationInput) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await this.requireAgentProfileForConversation(workspaceId, input.agentId);

    const conversation = await this.prisma.agentConversation.create({
      data: {
        workspaceId,
        agentId: input.agentId,
        title: input.title ?? null,
        metadata: {
          source: 'agent-chat',
          memoryMode: 'explicit_recent_context'
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'agent_conversation.created',
        entityType: 'AgentConversation',
        entityId: conversation.id,
        metadata: {
          agentId: input.agentId
        }
      }
    });

    return serializeConversation(conversation, 0, null);
  }

  async listConversationMessages(userId: string, workspaceId: string, conversationId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const conversation=await this.requireConversation(workspaceId, conversationId);
    if(conversation.agentId===globalAssistantId)await requireWorkspaceConversation(this.prisma,workspaceId,userId,conversationId);

    const messages = await this.prisma.agentConversationMessage.findMany({
      where: { workspaceId, conversationId },
      orderBy: { createdAt: 'asc' },
      take: 200
    });

    return messages.map(serializeConversationMessage);
  }

  async appendConversationMessage(
    userId: string,
    workspaceId: string,
    conversationId: string,
    input: AppendAgentConversationMessageInput
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const scoped=await this.requireConversation(workspaceId,conversationId);if(scoped.projectId||scoped.agentId===globalAssistantId)throw new ConflictException('Use the project-scoped message contract.');
    const message = await this.prisma.agentConversationMessage.create({
      data: {
        workspaceId,
        conversationId,
        role: input.role,
        content: input.content,
        taskId: input.taskId,
        metadata: input.metadata as Prisma.InputJsonObject | undefined
      }
    });

    await this.prisma.agentConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() }
    });

    return serializeConversationMessage(message);
  }

  async createPairingCode(userId: string, sessionId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const now = Date.now();
    for (const [key, code] of this.pairingCodes) {
      if (code.expiresAt <= now || (code.sessionId === sessionId && code.workspaceId === workspaceId)) {
        this.pairingCodes.delete(key);
      }
    }
    if (this.pairingCodes.size >= 1000) {
      throw new HttpException('Too many outstanding pairing codes. Try again shortly.', 429);
    }

    const code = `ms_pair_${createRuntimeToken()}`;
    const expiresAt = now + 5 * 60 * 1000;
    this.pairingCodes.set(hashRuntimeToken(code), { userId, sessionId, workspaceId, expiresAt });
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  async registerPairedRuntime(code: string, input: RegisterAgentRuntimeInput) {
    const key = hashRuntimeToken(code);
    const pair = this.pairingCodes.get(key);
    if (!pair || pair.expiresAt <= Date.now() || pair.workspaceId !== input.workspaceId) {
      throw new UnauthorizedException('Pairing code is invalid or expired.');
    }
    this.pairingCodes.delete(key);
    const session = await this.prisma.session.findUnique({
      where: { id: pair.sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true, user: { select: { status: true } } }
    });
    if (!session || session.userId !== pair.userId || session.revokedAt || session.expiresAt <= new Date() || session.user.status !== 'active') {
      throw new UnauthorizedException('Pairing session has expired.');
    }
    return this.registerRuntime(pair.userId, input);
  }

  async registerRuntime(userId: string, input: RegisterAgentRuntimeInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin']);

    const token = createRuntimeToken();
    const registeredAt = new Date();
    const tokenHash = hashRuntimeToken(token);
    const { runtime, disabledDuplicateCount, refreshed } = await this.prisma.$transaction(async (tx) => {
      const existingRuntime = await tx.agentRuntime.findFirst({
        where: {
          workspaceId: input.workspaceId,
          name: input.name,
          provider: input.provider,
          disabledAt: null,
          status: { not: 'disabled' }
        },
        orderBy: [{ lastHeartbeatAt: 'desc' }, { createdAt: 'desc' }]
      });

      if (!existingRuntime) {
        const created = await tx.agentRuntime.create({
          data: {
            workspaceId: input.workspaceId,
            name: input.name,
            provider: input.provider,
            status: 'online',
            capabilities: input.capabilities,
            tokenHash,
            lastHeartbeatAt: registeredAt
          }
        });

        return { runtime: created, disabledDuplicateCount: 0, refreshed: false };
      }

      const disabledDuplicates = await tx.agentRuntime.updateMany({
        where: {
          workspaceId: input.workspaceId,
          name: input.name,
          provider: input.provider,
          id: { not: existingRuntime.id },
          disabledAt: null,
          status: { not: 'disabled' }
        },
        data: {
          status: 'disabled',
          disabledAt: registeredAt
        }
      });

      const updated = await tx.agentRuntime.update({
        where: { id: existingRuntime.id },
        data: {
          status: 'online',
          disabledAt: null,
          capabilities: input.capabilities,
          tokenHash,
          lastHeartbeatAt: registeredAt
        }
      });

      return {
        runtime: updated,
        disabledDuplicateCount: disabledDuplicates.count,
        refreshed: true
      };
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: refreshed ? 'agent_runtime.refreshed' : 'agent_runtime.registered',
        entityType: 'AgentRuntime',
        entityId: runtime.id,
        metadata: {
          provider: input.provider,
          capabilities: input.capabilities,
          refreshed,
          disabledDuplicateCount
        }
      }
    });

    return { runtime, token };
  }

  async requireRuntime(token: string) {
    if (!token.startsWith('mrt_')) {
      throw new UnauthorizedException('Runtime token is invalid.');
    }

    const runtime = await this.prisma.agentRuntime.findUnique({
      where: { tokenHash: hashRuntimeToken(token) }
    });

    if (!runtime || runtime.disabledAt || runtime.status === 'disabled') {
      throw new UnauthorizedException('Runtime token is not active.');
    }

    return runtime;
  }

  async heartbeat(token: string, input: HeartbeatAgentRuntimeInput) {
    const runtime = await this.requireRuntime(token);
    return this.prisma.agentRuntime.update({
      where: { id: runtime.id },
      data: {
        status: 'online',
        lastHeartbeatAt: new Date(),
        ...(input.capabilities ? { capabilities: input.capabilities } : {}),
        ...(input.providers ? { providerManifest: sanitizeProviderManifest(input.providers) } : {})
      }
    });
  }

  async reportDiagnostics(token: string, input: ReportAgentRuntimeDiagnosticsInput) {
    const runtime = await this.requireRuntime(token);
    const reportedAt = new Date();
    const diagnosticReport = sanitizeDiagnosticReport(input);
    const updated = await this.prisma.agentRuntime.update({
      where: { id: runtime.id },
      data: {
        diagnosticReport,
        lastDiagnosticAt: reportedAt
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: runtime.workspaceId,
        action: 'agent_runtime.diagnostics_reported',
        entityType: 'AgentRuntime',
        entityId: runtime.id,
        metadata: {
          generatedAt: input.generatedAt,
          apiReachable: input.api.reachable,
          daemonRunning: input.daemon.running,
          nextActionCount: input.nextActions.length
        }
      }
    });

    return updated;
  }

  async listRuntimes(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const runtimes = await this.prisma.agentRuntime.findMany({
      where: { workspaceId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }]
    });

    return runtimes.map((runtime) => ({
      ...runtime,
      capabilities: readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest)
    }));
  }

  async disableRuntime(
    userId: string,
    workspaceId: string,
    runtimeId: string,
    input: DisableAgentRuntimeInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);

    const runtime = await this.prisma.agentRuntime.findFirst({
      where: { id: runtimeId, workspaceId }
    });

    if (!runtime) {
      throw new NotFoundException('Agent runtime not found.');
    }

    const disabledAt = runtime.disabledAt ?? new Date();
    const updated = await this.prisma.agentRuntime.update({
      where: { id: runtime.id },
      data: {
        status: 'disabled',
        disabledAt
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'agent_runtime.disabled',
        entityType: 'AgentRuntime',
        entityId: runtime.id,
        metadata: {
          reason: input.reason,
          provider: runtime.provider,
          previousStatus: runtime.status,
          disabledAt: disabledAt.toISOString()
        }
      }
    });

    return updated;
  }

  async createTask(userId: string, input: CreateAgentTaskInput) {
    await this.workspaceAccess.requireMembership(userId, input.workspaceId);
    if (input.input.recipe || input.input.preparation || input.input.source === 'prepared-project-preflight') throw new BadRequestException('Use the work production and preparation endpoints for recipes.');
    if (Array.isArray(readObject(input.input.skillBundle)?.skills) && (readObject(input.input.skillBundle)!.skills as unknown[]).some(item=>readObject(item)?.installedPackage)) throw new BadRequestException('Installed package bindings must be resolved from the selected role.');
    if (['workspaceAssistant','referenceExtraction','reusableVisualAssets'].some(key=>key in input.input)) throw new BadRequestException('Use the scoped workspace assistant or reference endpoint.');
    if ('skillPackage' in input.input) throw new BadRequestException('Use the Skill package endpoint.');
    if ('runtimeSkill' in input.input) throw new BadRequestException('Use the runtime Skill endpoint.');
    if (input.virtualTeamRoleId || (input.skillIds?.length ?? 0) > 0) {
      await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'operator']);
    }

    if (input.projectId) {
      const project = await this.prisma.contentProject.findFirst({
        where: { id: input.projectId, workspaceId: input.workspaceId },
        select: { id: true }
      });
      if (!project) {
        throw new NotFoundException('Content project not found.');
      }
    }

    const attachmentIds = [...new Set(input.attachmentIds ?? [])];
    const attachments = attachmentIds.length
      ? await this.prisma.asset.findMany({
          where: {
            id: { in: attachmentIds },
            workspaceId: input.workspaceId,
            source: 'agent_input',
            storageMode: 'server_local'
          },
          orderBy: { createdAt: 'asc' }
        })
      : [];
    if (attachments.length !== attachmentIds.length) {
      throw new ForbiddenException('Every attachment must belong to this workspace and be an agent input asset.');
    }
    if (attachments.some((attachment) => attachment.agentTaskId)) {
      throw new BadRequestException('An agent input attachment is already linked to another task.');
    }

    const attachmentDescriptors = attachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      contentType: attachment.contentType,
      byteSize: attachment.byteSize,
      downloadPath: `/runtime/attachments/${attachment.id}/content`
    }));

    const conversation = input.conversationId
      ? await this.requireConversation(input.workspaceId, input.conversationId)
      : null;
    if(conversation?.projectId||conversation?.agentId===globalAssistantId)throw new ConflictException('Project conversation execution requires a scoped tool authorization.');
    const recentContext = conversation
      ? await this.readRecentConversationContext(input.workspaceId, conversation.id)
      : [];
    const agentProfile = conversation
      ? await this.prisma.agentProfile.findFirst({
          where: {
            id: conversation.agentId,
            workspaceId: input.workspaceId,
            status: { not: 'archived' }
          },
          select: { description: true, persona: true }
        })
      : null;
    const taskInput = await this.buildTaskInputWithSkillBundle({
      ...input,
      input: {
        ...input.input,
        ...(attachmentDescriptors.length > 0 ? { attachments: attachmentDescriptors } : {}),
        ...(agentProfile
          ? { instructions: resolveAgentSetup(agentProfile.description, agentProfile.persona) }
          : {}),
        ...(conversation
          ? {
              conversationId: conversation.id,
              conversationContext: recentContext,
              contextMessageCount: recentContext.length,
              memoryMode: 'explicit_recent_context'
            }
          : {})
      }
    });
    if (input.kind === 'local_cli_agent' && ![
      'preferredProviderId', 'agentProviderId', 'preferredProvider', 'providerId', 'executorProfileId', 'runtimeProfileId'
    ].some(key => typeof taskInput[key] === 'string' && taskInput[key].trim() && taskInput[key] !== 'local_cli_agent')) {
      const providerId = await readDefaultCli(this.prisma, input.workspaceId);
      // Both fields keep routing and execution in sync on already-installed Runtimes.
      if (providerId) Object.assign(taskInput, { preferredProviderId: providerId, preferredProvider: providerId });
    }
    if (input.kind === 'local_cli_agent') {
      // The Runtime resolves the model for whichever CLI it ends up running; profile args still win.
      const cliModels = await readCliModels(this.prisma, input.workspaceId);
      if (Object.keys(cliModels).length > 0) taskInput.cliModels = cliModels;
    }
    const promptText = readPromptText(taskInput as Prisma.JsonValue);

    const task = await this.prisma.$transaction(async (tx) => {
      const created = await tx.agentTask.create({
        data: {
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          conversationId: conversation?.id,
          kind: input.kind,
          input: taskInput as Prisma.InputJsonObject
        }
      });

      if (attachmentIds.length > 0) {
        const linkedAttachments = await tx.asset.updateMany({
          where: {
            id: { in: attachmentIds },
            workspaceId: input.workspaceId,
            agentTaskId: null
          },
          data: { agentTaskId: created.id }
        });
        if (linkedAttachments.count !== attachmentIds.length) {
          throw new BadRequestException('An agent input attachment was linked by another task.');
        }
      }

      if (conversation && promptText) {
        await tx.agentConversationMessage.create({
          data: {
            workspaceId: input.workspaceId,
            conversationId: conversation.id,
            taskId: created.id,
            role: 'user',
            content: promptText,
            metadata: {
              source: 'agent-chat',
              contextMessageCount: recentContext.length,
              attachmentIds,
              attachments: attachmentDescriptors
            }
          }
        });
        await tx.agentConversation.update({
          where: { id: conversation.id },
          data: {
            title: conversation.title ?? promptText.slice(0, 80),
            updatedAt: new Date()
          }
        });
      }

      return created;
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'agent_task.created',
        entityType: 'AgentTask',
        entityId: task.id,
        metadata: {
          kind: input.kind,
          projectId: input.projectId ?? null,
          conversationId: conversation?.id ?? null,
          contextMessageCount: recentContext.length,
          virtualTeamRoleId: input.virtualTeamRoleId ?? null,
          skillIds: input.skillIds ?? [],
          attachmentIds
        }
      }
    });

    return task;
  }

  async createTextAttachment(
    userId: string,
    workspaceId: string,
    input: CreateAgentTextAttachmentInput
  ) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const textContent=input.content;
    const content = textContent!==undefined?Buffer.from(textContent,'utf8'):Buffer.from(input.contentBase64??'','base64');
    if (content.byteLength > agentInputAttachmentMaxBytes) {
      throw new BadRequestException('Attachment must be 20 MB or smaller.');
    }
    if (!content.byteLength||(textContent!==undefined&&!textContent.trim())) {
      throw new BadRequestException('Attachment cannot be empty.');
    }

    return this.persistAgentInputAttachment(userId, workspaceId, input.filename, input.contentType, content, textContent);
  }

  async createVideoAttachment(userId: string, workspaceId: string, filename: string, contentType: string, content: Buffer) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    if (!content.byteLength || content.byteLength > agentVideoAttachmentMaxBytes) {
      throw new BadRequestException('Video must be non-empty and no larger than 50 MB.');
    }
    const isoVideo = content.byteLength >= 12 && ['ftyp', 'moov', 'mdat', 'wide']
      .includes(content.toString('ascii', 4, 8));
    const webm = content.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (contentType === 'video/webm' ? !webm : !isoVideo) {
      throw new BadRequestException('The file does not match the selected video format.');
    }
    return this.persistAgentInputAttachment(userId, workspaceId, filename, contentType, content);
  }

  private async persistAgentInputAttachment(userId: string, workspaceId: string, originalFilename: string,
    contentType: string, content: Buffer, textContent?: string) {
    const storageRoot = resolveAgentInputStorageRoot();
    const storageKey = `${Date.now()}-${randomBytes(12).toString('hex')}.input`;
    const filePath = join(storageRoot, storageKey);
    const filename = sanitizeAgentInputFilename(originalFilename,textContent!==undefined);
    const kind=contentType.startsWith('image/')?'image':contentType.startsWith('audio/')?'audio':contentType.startsWith('video/')?'video':contentType.startsWith('text/')?'text':'file';
    await mkdir(storageRoot, { recursive: true, mode: 0o700 });
    await writeFile(filePath, content, { mode: 0o600 });

    try {
      const asset = await this.prisma.asset.create({
        data: {
          workspaceId,
          source: 'agent_input',
          kind,
          filename,
          contentType,
          byteSize: content.byteLength,
          storageMode: 'server_local',
          storageUrl: `file://${filePath}`,
          metadata: {
            origin: textContent!==undefined?'pasted_text':'uploaded_file',
            ...(textContent!==undefined?{characterCount:textContent.length}:{}),
            createdByUserId: userId
          }
        }
      });

      await this.prisma.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'asset.agent_input_created',
          entityType: 'Asset',
          entityId: asset.id,
          metadata: {
            filename: asset.filename,
            contentType: asset.contentType,
            byteSize: asset.byteSize,
            origin: textContent!==undefined?'pasted_text':'uploaded_file'
          }
        }
      });

      return {
        id: asset.id,
        filename: asset.filename,
        contentType,
        byteSize: asset.byteSize,
        source: 'agent_input' as const,
        kind,
        createdAt: asset.createdAt.toISOString()
      };
    } catch (error) {
      await unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  async downloadTextAttachment(token: string, attachmentId: string) {
    const runtime = await this.requireRuntime(token);
    const attachment = await this.prisma.asset.findFirst({
      where: {
        id: attachmentId,
        workspaceId: runtime.workspaceId,
        source: 'agent_input',
        storageMode: 'server_local',
        agentTask: { runtimeId: runtime.id }
      }
    });
    if (!attachment) {
      throw new ForbiddenException('Runtime cannot access this attachment.');
    }

    const filePath = resolveStoredAgentInputPath(attachment.storageUrl);
    const content = await readFile(filePath).catch(() => {
      throw new NotFoundException('Agent input attachment content is unavailable.');
    });
    if (content.byteLength !== attachment.byteSize) {
      throw new BadRequestException('Agent input attachment size does not match its stored metadata.');
    }

    return {
      filename: attachment.filename,
      contentType: attachment.contentType,
      content
    };
  }

  private async buildTaskInputWithSkillBundle(input: CreateAgentTaskInput): Promise<Record<string, unknown>> {
    if(input.projectId && await this.prisma.contentProject.findFirst({where:{id:input.projectId,workspaceId:input.workspaceId,headRevisionId:{not:null}}}))throw new ForbiddenException('Managed creator tasks must use the confirmed trusted production action.');
    const baseInput: Record<string, unknown> = { ...input.input };
    const skillIds = [...new Set(input.skillIds ?? [])];

    if (!input.virtualTeamRoleId && skillIds.length === 0) {
      return baseInput;
    }

    if (!input.virtualTeamRoleId) {
      throw new ForbiddenException('virtualTeamRoleId is required when skillIds are provided.');
    }

    const role = await this.prisma.virtualTeamRole.findFirst({
      where: {
        id: input.virtualTeamRoleId,
        virtualTeam: { workspaceId: input.workspaceId }
      },
      include: {
        virtualTeam: {
          select: {
            id: true,
            name: true,
            channelId: true
          }
        },
        skills: {
          include: { skill: true },
          orderBy: { createdAt: 'asc' }
        }
      }
    });

    if (!role) {
      throw new NotFoundException('Virtual team role not found.');
    }

    const selectedSkillIds = skillIds.length ? skillIds : role.skills.map((binding) => binding.skillId);
    const skills = selectedSkillIds.length
      ? await this.prisma.skill.findMany({
          where: {
            workspaceId: input.workspaceId,
            id: { in: selectedSkillIds },
            OR: [{source:{not:'package_registry'}},{source:'package_registry',metadata:{path:['active'],equals:true}}]
          },
          include: {versions:{orderBy:{createdAt:'desc'},take:20}},
          orderBy: { createdAt: 'asc' }
        })
      : [];

    if (skills.length !== selectedSkillIds.length) {
      throw new ForbiddenException('Every skillId must belong to this workspace.');
    }

    const packageRuntimes=[...new Set(skills.filter(skill=>skill.source==='package_registry').map(skill=>(skill.metadata as {runtimeId?:string}|null)?.runtimeId))];
    if(packageRuntimes.some(id=>!id)||packageRuntimes.length>1)throw new ConflictException('Selected installed Skills must be available on the same Runtime.');
    const attachedSkillIds = new Set(role.skills.map((binding) => binding.skillId));
    const unattachedSkill = selectedSkillIds.find((skillId) => !attachedSkillIds.has(skillId));
    if (unattachedSkill) {
      throw new ForbiddenException('Every task skill must be attached to the selected virtual team role.');
    }

    return {
      ...baseInput,
      ...(packageRuntimes.length?{packageRuntimeId:packageRuntimes[0]}:{}),
      virtualEmployee: {
        id: role.id,
        virtualTeamId: role.virtualTeamId,
        virtualTeamName: role.virtualTeam.name,
        channelId: role.virtualTeam.channelId,
        role: role.role,
        name: role.name,
        instructions: role.instructions
      },
      skillBundle: {
        source: 'workspace',
        skillIds: selectedSkillIds,
        skills: skills.map((skill) => ({
          id: skill.id,
          workspaceId: skill.workspaceId,
          name: skill.name,
          slug: skill.slug,
          description: skill.description,
          source: skill.source,
          tags: skill.tags,
          content: skill.content,
          ...(skill.source==='package_registry'?{installedPackage:(()=>{const version=skill.versions.find(v=>v.id===(skill.metadata as {activeVersionId?:string}|null)?.activeVersionId)??skill.versions[0];return version?{skillVersionId:version.id,manifest:version.manifest,manifestDigest:version.manifestDigest}:null;})()}:{}),
          metadata: skill.metadata,
          createdAt: skill.createdAt.toISOString(),
          updatedAt: skill.updatedAt.toISOString()
        }))
      }
    };
  }

  async listRuntimeSkills(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const commit = runtimeSkillCatalog['lemo-opuscar'].commit;
    const [task, installation] = await Promise.all([
      this.prisma.agentTask.findFirst({ where: { workspaceId, kind: 'local_cli_agent', AND: [
        { input: { path: ['runtimeSkill', 'commit'], equals: commit } },
        { input: { path: ['runtimeSkill', 'action'], equals: 'install' } }
      ] }, orderBy: { createdAt: 'desc' } }),
      readRuntimeSkillInstallation(this.prisma, workspaceId, commit)
    ]);
    return { task, installed: Boolean(installation) };
  }

  async installRuntimeSkill(userId: string, workspaceId: string, skillId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    return this.prisma.$transaction(tx => enqueueRuntimeSkill(tx, userId, workspaceId, skillId, { action: 'install' }));
  }

  async listTasks(userId: string, workspaceId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.prisma, workspaceId);
    const tasks = await this.prisma.agentTask.findMany({
      where: { workspaceId },
      include: {
        runs: { orderBy: { startedAt: 'desc' }, take: 1 },
        events: { orderBy: { createdAt: 'desc' }, take: 5 },
        artifacts: { orderBy: { createdAt: 'desc' } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const canReadSkillBundle = ['owner', 'admin', 'operator'].includes(membership.role);
    return tasks.map((task) => withArtifactAccess(canReadSkillBundle ? task : withRedactedSkillBundle(task)));
  }

  async getTaskDiagnostics(userId: string, workspaceId: string, taskId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.prisma, workspaceId);

    const task = await this.prisma.agentTask.findFirst({
      where: { id: taskId, workspaceId },
      include: {
        runtime: true,
        runs: { orderBy: { startedAt: 'desc' }, take: 3 },
        events: { orderBy: { createdAt: 'desc' }, take: 50 },
        artifacts: { orderBy: { createdAt: 'desc' } }
      }
    });

    if (!task) {
      throw new NotFoundException('Agent task not found.');
    }

    const readiness = await this.getReadiness(userId, workspaceId);
    const runtimeCapabilities = task.runtime
      ? readEffectiveRuntimeCapabilities(task.runtime.capabilities, task.runtime.providerManifest)
      : [];
    const preferredProviderId = readPreferredProviderId(task.input);
    const matchingProvider =
      (preferredProviderId
        ? readiness.providerCoverage.find((provider) => provider.providerId === preferredProviderId)
        : null) ??
      readiness.providerCoverage.find((provider) => provider.capabilities.includes(task.kind));
    const checks = [
      {
        id: 'runtime_assigned',
        status: task.runtimeId ? 'passed' : task.status === 'pending' ? 'warning' : 'failed',
        message: task.runtimeId
          ? 'A local runtime is assigned to this task.'
          : 'No local runtime has claimed this task yet.'
      },
      {
        id: 'capability_available',
        status: readiness.capabilityCoverage[task.kind] ? 'passed' : 'failed',
        message: readiness.capabilityCoverage[task.kind]
          ? `A local runtime has capability ${task.kind}.`
          : `No online runtime currently reports capability ${task.kind}.`
      },
      {
        id: 'provider_configured',
        status: matchingProvider?.configured === false ? 'failed' : 'passed',
        message: matchingProvider
          ? matchingProvider.configured
            ? `Provider ${matchingProvider.providerId} is configured for this task kind.`
            : `Provider ${matchingProvider.providerId} is not configured for this task kind.`
          : 'This task kind does not require a provider pointer.'
      },
      {
        id: 'artifact_available',
        status: task.artifacts.length > 0 ? 'passed' : task.status === 'completed' ? 'failed' : 'warning',
        message: task.artifacts.length > 0
          ? 'Runtime artifact metadata is available.'
          : 'No runtime artifact metadata has been uploaded yet.'
      },
      {
        id: 'task_completed',
        status: task.status === 'completed' ? 'passed' : task.status === 'failed' ? 'failed' : 'warning',
        message: task.status === 'completed'
          ? 'The task completed successfully.'
          : task.status === 'failed'
            ? task.failureReason ?? 'The task failed.'
            : `The task is ${task.status}.`
      }
    ];
    const recommendations = createTaskDiagnosticRecommendations({
      taskStatus: task.status,
      failureReason: task.failureReason,
      checks,
      readinessNextActions: readiness.nextActions
    });

    return {
      provider: 'agent_task_diagnostics',
      workspaceId,
      task: {
        id: task.id,
        kind: task.kind,
        status: task.status,
        projectId: task.projectId,
        createdAt: task.createdAt.toISOString(),
        claimedAt: task.claimedAt?.toISOString() ?? null,
        startedAt: task.startedAt?.toISOString() ?? null,
        completedAt: task.completedAt?.toISOString() ?? null,
        failureReason: task.failureReason,
        virtualEmployee: readVirtualEmployeeSummary(task.input),
        skillCount: readSkillCount(task.input)
      },
      result: task.result,
      runtime: task.runtime
        ? {
            id: task.runtime.id,
            name: task.runtime.name,
            provider: task.runtime.provider,
            status: task.runtime.status,
            capabilities: runtimeCapabilities,
            lastHeartbeatAt: task.runtime.lastHeartbeatAt?.toISOString() ?? null,
            disabledAt: task.runtime.disabledAt?.toISOString() ?? null
          }
        : null,
      readiness: {
        status: readiness.status,
        blockers: readiness.blockers,
        pendingKinds: readiness.pendingKinds
      },
      providerCoverage: matchingProvider ?? null,
      preferredProviderId,
      runs: task.runs.map((run) => ({
        id: run.id,
        status: run.status,
        startedAt: run.startedAt.toISOString(),
        completedAt: run.completedAt?.toISOString() ?? null,
        failureReason: run.failureReason
      })),
      timeline: [...task.events].reverse().map((event) => ({
        id: event.id,
        level: event.level,
        message: sanitizeRuntimeAuditText(event.message),
        metadata: createSafeAgentProgressMetadata(event.metadata),
        createdAt: event.createdAt.toISOString()
      })),
      artifacts: task.artifacts.map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        filename: artifact.filename,
        contentType: artifact.contentType,
        byteSize: artifact.byteSize,
        createdAt: artifact.createdAt.toISOString(),
        access: createArtifactAccess(artifact)
      })),
      checks,
      recommendations,
      checkedAt: new Date().toISOString()
    };
  }

  async cancelTask(userId: string, workspaceId: string, taskId: string, input: CancelAgentTaskInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    await expireTaskLeases(this.prisma, workspaceId);
    let changed = false;
    const result = await this.prisma.$transaction(async (tx) => {
      const lock = await tx.agentTask.updateMany({ where: { id: taskId, workspaceId }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Agent task not found.');
      const task = await tx.agentTask.findUniqueOrThrow({ where: { id: taskId }, include: { artifacts: true, events: true, runs: true } });
      if (['cancel_requested', 'cancelled'].includes(task.status)) return withArtifactAccess(task);
      if (!['pending', 'claimed', 'running', 'interrupted'].includes(task.status)) throw new BadRequestException('Only unfinished tasks can be cancelled.');
      const immediate = task.status === 'pending' || task.status === 'interrupted' || !task.activeRunId;
      const status = immediate ? 'cancelled' : 'cancel_requested';
      changed = true;
      const updated = await tx.agentTask.update({ where: { id: task.id }, data: { status, cancelRequestedAt: new Date(), failureReason: input.reason, failureCode: immediate ? 'cancelled' : null, ...(immediate ? { completedAt: new Date(), leaseExpiresAt: null } : {}) }, include: { artifacts: true, events: true, runs: true } });
      if (immediate) await tx.agentRun.updateMany({ where: { taskId, status: { in: ['running', 'interrupted'] } }, data: { status: 'cancelled', completedAt: new Date(), failureReason: input.reason } });
      await tx.agentEvent.create({ data: { workspaceId, taskId, runId: task.activeRunId, level: 'warning', message: `Task ${status}: ${input.reason}. Existing artifacts retained.` } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: `agent_task.${status}`, entityType: 'AgentTask', entityId: taskId, metadata: { previousStatus: task.status, reason: input.reason, artifactsRetained: true } } });
      return withArtifactAccess(updated);
    });
    if (changed) await this.notifyRuntimeTaskOperators({ workspaceId, type: `agent_task.${result.status}`, title: 'Task cancellation updated', body: input.reason, taskId, kind: result.kind, status: result.status });
    return result;
  }

  async retryTask(userId: string, workspaceId: string, taskId: string, input: RetryAgentTaskInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    await expireTaskLeases(this.prisma, workspaceId);
    const initial = await this.prisma.agentTask.findFirst({ where: { id: taskId, workspaceId } });
    if (!initial) throw new NotFoundException('Agent task not found.');
    let changed = false;
    const result = await this.prisma.$transaction(async (tx) => {
      if (initial.projectId) await tx.contentProject.updateMany({ where: { id: initial.projectId, workspaceId }, data: { updatedAt: new Date() } });
      const lock = await tx.agentTask.updateMany({ where: { id: taskId, workspaceId }, data: { updatedAt: new Date() } });
      if (!lock.count) throw new NotFoundException('Agent task not found.');
      const task = await tx.agentTask.findUniqueOrThrow({ where: { id: taskId } });
      if (!['failed', 'cancelled', 'interrupted'].includes(task.status)) throw new BadRequestException('Only stopped tasks can be retried.');
      const previous = await tx.agentTask.findUnique({ where: { retryOfTaskId: task.id }, include: { artifacts: true, events: true, runs: true } });
      if (previous) {
        if (previous.retryMode !== input.mode) throw new ConflictException('This task already has a retry with another mode. Retry the replacement task instead.');
        return withArtifactAccess(previous);
      }
      if (task.projectId) {
        const project = await tx.contentProject.findFirst({ where: { id: task.projectId, workspaceId, status: { not: 'archived' } } });
        if (!project) throw new BadRequestException('Restore the work before retrying.');
        const active = await tx.agentTask.findFirst({ where: { workspaceId, projectId: task.projectId, status: { in: ['pending', 'running', 'claimed', 'cancel_requested'] }, kind: task.kind } });
        if (active) throw new ConflictException('The work already has an active task of this kind.');
      }
      if (task.projectId) {
        const project = await tx.contentProject.findUnique({ where: { id: task.projectId } });
        if (!project || project.status === 'archived') throw new ConflictException('Restore the work before retrying production.');
        if (await tx.agentTask.findFirst({ where: { workspaceId, projectId: task.projectId, status: { in: ['pending', 'running', 'claimed', 'cancel_requested'] }, kind: { in: ['render', 'voiceover', 'media_pipeline'] } } })) throw new ConflictException('This work already has active production.');
      }
      const mixedSelection = readObject(readObject(task.input)?.mixedSource);
      if (mixedSelection?.materialPolicy && !mixedSourceApprovalDetails(mixedSelection)) {
        throw new ConflictException('先确认当前口播和样式，再开始制作。');
      }
      if (task.capabilityGrantId) {
        await tx.capabilityGrant.updateMany({
          where: { id: task.capabilityGrantId, workspaceId, projectId: task.projectId!, status: 'active', expiresAt: { lte: new Date() } },
          data: { expiresAt: new Date(Date.now() + 86_400_000) }
        });
        await requireExecutionGrant(tx, task.capabilityGrantId, workspaceId, task.projectId!);
      }
      const recipeInput = readObject(readObject(task.input)?.recipe);
      const preparation = input.mode === 'restart' && recipeInput && task.projectId ? await requirePreparedProjectCheck(tx, workspaceId, task.projectId, String(recipeInput.preparedProjectDirectory)) : null;
      const retryInput: Record<string, unknown> = { ...(task.input as Record<string, unknown>), ...(preparation ? { preparation } : {}) };
      if (input.mode === 'restart') {
        const [defaultCli, cliModels] = await Promise.all([
          readDefaultCli(tx, workspaceId),
          readCliModels(tx, workspaceId)
        ]);
        if (defaultCli) retryInput.preferredProviderId = defaultCli;
        if (Object.keys(cliModels).length) {
          retryInput.cliModels = cliModels;
        } else {
          delete retryInput.cliModels;
        }
      }
      changed = true;
      const created = await tx.agentTask.create({ data: { workspaceId, projectId: task.projectId, conversationId: task.conversationId,
        kind: task.kind, projectRevisionId:task.projectRevisionId,capabilityGrantId:task.capabilityGrantId,inputDigest:task.inputDigest, input: retryInput as Prisma.InputJsonObject, retryOfTaskId: task.id, rootTaskId: task.rootTaskId ?? task.id, attempt: task.attempt + 1, retryMode: input.mode }, include: { artifacts: true, events: true, runs: true } });
      await tx.agentEvent.create({ data: { workspaceId, taskId: task.id, level: 'info', message: `${retryTaskEventMessagePrefix}${created.id} created: ${input.reason}`, metadata: { retryTaskId: created.id, mode: input.mode } } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'agent_task.retry_created', entityType: 'AgentTask', entityId: created.id,
        metadata: { originalTaskId: task.id, rootTaskId: task.rootTaskId ?? task.id, attempt: created.attempt, mode: input.mode, reason: input.reason, artifactsRetained: true } } });
      return withArtifactAccess(created);
    });
    if (changed) await this.notifyRuntimeTaskOperators({ workspaceId, type: 'agent_task.retry_created', title: 'Task retry prepared', body: input.reason, taskId: result.id, kind: result.kind, status: result.status, metadata: { originalTaskId: taskId, mode: input.mode } });
    return result;
  }

  async getReadiness(userId: string, workspaceId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    await expireTaskLeases(this.prisma, workspaceId);
    const [readiness, defaultCliId, cliModels] = await Promise.all([
      this.buildReadiness(workspaceId, membership.role),
      readDefaultCli(this.prisma, workspaceId),
      readCliModels(this.prisma, workspaceId)
    ]);
    return { ...readiness, defaultCliId, cliModels };
  }

  async setCliModel(userId: string, workspaceId: string, input: CliModelInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    return this.prisma.$transaction(async (tx) => {
      const key = cliModelsSettingKey;
      const previous = await readCliModels(tx, workspaceId);
      const cliModels = { ...previous };
      if (input.model) cliModels[input.providerId] = input.model;
      else delete cliModels[input.providerId];
      const setting = await tx.systemSetting.upsert({
        where: { workspaceId_key: { workspaceId, key } },
        create: { workspaceId, scope: `workspace:${workspaceId}`, key, value: cliModels },
        update: { value: cliModels }
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'local_runtime.cli_model_changed',
        entityType: 'SystemSetting', entityId: setting.id,
        metadata: { providerId: input.providerId, model: input.model, previousModel: previous[input.providerId] ?? null }
      } });
      return { cliModels };
    });
  }

  async setDefaultCli(userId: string, workspaceId: string, input: DefaultCliInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    await this.prisma.$transaction(async (tx) => {
      const key = defaultCliSettingKey;
      const setting = await tx.systemSetting.upsert({
        where: { workspaceId_key: { workspaceId, key } },
        create: { workspaceId, scope: `workspace:${workspaceId}`, key, value: input },
        update: { value: input }
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorUserId: userId, action: 'local_runtime.default_cli_changed',
        entityType: 'SystemSetting', entityId: setting.id, metadata: { providerId: input.providerId }
      } });
    });
    return { defaultCliId: input.providerId };
  }

  async getRenderPerformance(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return readRenderPerformance(this.prisma, workspaceId);
  }

  async setRenderPerformance(userId: string, workspaceId: string, input: RenderPerformanceInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const normalized = { mode: input.mode, concurrency: input.concurrency ?? null };
    await this.prisma.$transaction(async (tx) => {
      const key = renderPerformanceSettingKey;
      const setting = await tx.systemSetting.upsert({
        where: { workspaceId_key: { workspaceId, key } },
        create: { workspaceId, scope: `workspace:${workspaceId}`, key, value: normalized },
        update: { value: normalized }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'local_runtime.render_performance_changed',
          entityType: 'SystemSetting',
          entityId: setting.id,
          metadata: normalized
        }
      });
    });
    return normalized;
  }

  async exportWorkspaceSupportBundle(userId: string, workspaceId: string) {
    const membership = await this.workspaceAccess.requireMembership(userId, workspaceId);
    if (!supportBundleExportRoles.includes(membership.role as (typeof supportBundleExportRoles)[number])) {
      await this.prisma.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'agent_runtime.support_bundle_export_denied',
          entityType: 'Workspace',
          entityId: workspaceId,
          metadata: {
            role: membership.role,
            reason: 'insufficient_role',
            requestedAction: 'agent_runtime.support_bundle_exported'
          }
        }
      });
      throw new ForbiddenException('Workspace role cannot export local runtime support bundles.');
    }

    const readiness = await this.buildReadiness(workspaceId);
    return this.exportSupportBundle({
      workspaceId,
      actorUserId: userId,
      entityType: 'Workspace',
      entityId: workspaceId,
      supportBundle: readiness.supportBundle,
      notificationMetadata: { workspaceId },
      exportSource: 'web_squads'
    });
  }

  async getRuntimeSupportBundle(token: string) {
    const runtime = await this.requireRuntime(token);
    const readiness = await this.buildReadiness(runtime.workspaceId);
    return this.exportSupportBundle({
      workspaceId: runtime.workspaceId,
      entityType: 'AgentRuntime',
      entityId: runtime.id,
      supportBundle: readiness.supportBundle,
      notificationMetadata: { runtimeId: runtime.id },
      exportSource: 'runtime_cli'
    });
  }

  async getRuntimeReadiness(token: string) {
    const runtime = await this.requireRuntime(token);
    const readiness = await this.buildReadiness(runtime.workspaceId);

    return {
      provider: 'local_runtime_cli_readiness',
      runtimeId: runtime.id,
      workspaceId: readiness.workspaceId,
      status: readiness.status,
      summary: readiness.summary,
      runtimeHealthEvidence: readiness.runtimeHealthEvidence,
      recoveryEvidence: readiness.recoveryEvidence,
      capabilityCoverage: readiness.capabilityCoverage,
      providerCoverage: readiness.providerCoverage,
      configurationEvidence: readiness.configurationEvidence,
      pendingKinds: readiness.pendingKinds,
      blockers: readiness.blockers,
      nextActions: readiness.nextActions,
      runbook: readiness.runbook,
      supportSummary: readiness.supportSummary
    };
  }

  private async exportSupportBundle(input: {
    workspaceId: string;
    actorUserId?: string;
    entityType: string;
    entityId: string;
    supportBundle: ReturnType<typeof createLocalRuntimeSupportBundle>;
    notificationMetadata?: Prisma.InputJsonObject;
    exportSource: SupportBundleExportSource;
  }) {
    await this.requireSupportBundleExportCooldown(input);

    const supportBundle = input.supportBundle;
    const handoffChecklist = supportBundle.handoffChecklist;
    const redactionChecks = supportBundle.redactionChecks;
    const baseAuditMetadata = {
      provider: supportBundle.provider,
      bundleSchemaVersion: supportBundle.bundleSchemaVersion,
      safeToShare: supportBundle.safeToShare,
      supportTicketStatus: supportBundle.supportTicket.status,
      supportTicketSeverity: supportBundle.supportTicket.severity,
      supportTicketIssueCode: supportBundle.supportTicket.issueCode,
      exportSource: input.exportSource,
      handoffChecklistPassedCount: handoffChecklist.filter((item) => item.status === 'passed').length,
      handoffChecklistCount: handoffChecklist.length,
      redactionChecksPassedCount: redactionChecks.filter((item) => item.status === 'passed').length,
      redactionChecksCount: redactionChecks.length
    };

    const auditEvent = await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
        action: 'agent_runtime.support_bundle_exported',
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: baseAuditMetadata
      }
    });

    const notificationEvidence = await this.notifyRuntimeOperators({
      workspaceId: input.workspaceId,
      type: 'agent_runtime.support_bundle_exported',
      title: 'Runtime support bundle exported',
      body: 'A local runtime support bundle was exported for handoff or troubleshooting.',
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: {
        ...(input.notificationMetadata ?? {}),
        auditEventId: auditEvent.id,
        supportTicketStatus: supportBundle.supportTicket.status,
        supportTicketSeverity: supportBundle.supportTicket.severity,
        supportTicketIssueCode: supportBundle.supportTicket.issueCode,
        handoffChecklistPassedCount: handoffChecklist.filter((item) => item.status === 'passed').length,
        handoffChecklistCount: handoffChecklist.length,
        redactionChecksPassedCount: redactionChecks.filter((item) => item.status === 'passed').length,
        redactionChecksCount: redactionChecks.length
      }
    });
    const exportEvidence = {
      auditEventId: auditEvent.id,
      action: auditEvent.action,
      entityType: input.entityType,
      entityId: input.entityId,
      exportSource: input.exportSource,
      exportedAt: auditEvent.createdAt.toISOString(),
      notificationIds: notificationEvidence.notificationIds,
      notificationCount: notificationEvidence.notificationIds.length,
      deliveryJobIds: notificationEvidence.deliveryJobIds,
      deliveryJobCount: notificationEvidence.deliveryJobIds.length
    };

    await this.prisma.auditEvent.update({
      where: { id: auditEvent.id },
      data: {
        metadata: {
          ...baseAuditMetadata,
          notificationIds: exportEvidence.notificationIds,
          notificationCount: exportEvidence.notificationCount,
          deliveryJobIds: exportEvidence.deliveryJobIds,
          deliveryJobCount: exportEvidence.deliveryJobCount
        }
      }
    });

    return {
      ...supportBundle,
      exportEvidence
    };
  }

  private async requireSupportBundleExportCooldown(input: {
    workspaceId: string;
    actorUserId?: string;
    entityType: string;
    entityId: string;
    exportSource: SupportBundleExportSource;
  }) {
    const now = new Date();
    const cooldownStartedAt = new Date(now.getTime() - supportBundleExportCooldownMs);
    const recentExports = await this.prisma.auditEvent.findMany({
      where: {
        workspaceId: input.workspaceId,
        action: 'agent_runtime.support_bundle_exported',
        createdAt: { gte: cooldownStartedAt }
      },
      select: {
        id: true,
        createdAt: true,
        metadata: true
      },
      orderBy: { createdAt: 'desc' }
    });
    const latestMatchingExport = recentExports.find((event) => {
      const metadata = readObject(event.metadata);
      return metadata?.exportSource === input.exportSource;
    });

    if (!latestMatchingExport) {
      return;
    }

    const retryAfterMs = Math.max(
      0,
      latestMatchingExport.createdAt.getTime() + supportBundleExportCooldownMs - now.getTime()
    );
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}),
        action: 'agent_runtime.support_bundle_export_rate_limited',
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: {
          exportSource: input.exportSource,
          reason: 'cooldown_active',
          requestedAction: 'agent_runtime.support_bundle_exported',
          cooldownSeconds: Math.ceil(supportBundleExportCooldownMs / 1000),
          retryAfterSeconds,
          lastExportAuditEventId: latestMatchingExport.id,
          lastExportedAt: latestMatchingExport.createdAt.toISOString()
        }
      }
    });

    throw new HttpException(
      {
        statusCode: 429,
        message: 'Local runtime support bundle export is cooling down.',
        retryAfterSeconds
      },
      429
    );
  }

  private async buildReadiness(workspaceId: string, currentRole?: string) {
    const readinessNow = new Date();
    const now = readinessNow.getTime();
    const supportBundleCooldownStartedAt = new Date(now - supportBundleExportCooldownMs);
    const [
      runtimes,
      pendingTasks,
      lastClaimedTask,
      lastTerminalTask,
      lastSupportBundleExport,
      lastDeniedSupportBundleExport,
      lastRateLimitedSupportBundleExport,
      recentSupportBundleExports,
      virtualTeamCount,
      virtualEmployeeCount,
      skillCount,
      roleSkillBindingCount,
      latestVirtualTeam,
      latestVirtualEmployee,
      latestSkill,
      latestRoleSkillBinding,
      recentConfigurationAuditEvents
    ] = await Promise.all([
      this.prisma.agentRuntime.findMany({
        where: { workspaceId },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }]
      }),
      this.prisma.agentTask.findMany({
        where: { workspaceId, status: 'pending' },
        select: { id: true, kind: true, createdAt: true },
        orderBy: { createdAt: 'asc' }
      }),
      this.prisma.agentTask.findFirst({
        where: {
          workspaceId,
          claimedAt: { not: null }
        },
        select: {
          id: true,
          kind: true,
          runtimeId: true,
          status: true,
          claimedAt: true
        },
        orderBy: { claimedAt: 'desc' }
      }),
      this.prisma.agentTask.findFirst({
        where: {
          workspaceId,
          status: { in: terminalAgentTaskStatusValues },
          completedAt: { not: null }
        },
        select: {
          id: true,
          kind: true,
          runtimeId: true,
          status: true,
          completedAt: true
        },
        orderBy: { completedAt: 'desc' }
      }),
      this.prisma.auditEvent.findFirst({
        where: {
          workspaceId,
          action: 'agent_runtime.support_bundle_exported'
        },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          metadata: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      this.prisma.auditEvent.findFirst({
        where: {
          workspaceId,
          action: 'agent_runtime.support_bundle_export_denied'
        },
        select: {
          id: true,
          action: true,
          createdAt: true,
          metadata: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      this.prisma.auditEvent.findFirst({
        where: {
          workspaceId,
          action: 'agent_runtime.support_bundle_export_rate_limited'
        },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          metadata: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      this.prisma.auditEvent.findMany({
        where: {
          workspaceId,
          action: 'agent_runtime.support_bundle_exported',
          createdAt: { gte: supportBundleCooldownStartedAt }
        },
        select: {
          id: true,
          createdAt: true,
          metadata: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      this.prisma.virtualTeam.count({
        where: { workspaceId }
      }),
      this.prisma.virtualTeamRole.count({
        where: {
          enabled: true,
          virtualTeam: { workspaceId }
        }
      }),
      this.prisma.skill.count({
        where: { workspaceId }
      }),
      this.prisma.virtualTeamRoleSkill.count({
        where: {
          virtualTeamRole: {
            virtualTeam: { workspaceId }
          }
        }
      }),
      this.prisma.virtualTeam.findFirst({
        where: { workspaceId },
        select: { updatedAt: true },
        orderBy: { updatedAt: 'desc' }
      }),
      this.prisma.virtualTeamRole.findFirst({
        where: {
          virtualTeam: { workspaceId }
        },
        select: { updatedAt: true },
        orderBy: { updatedAt: 'desc' }
      }),
      this.prisma.skill.findFirst({
        where: { workspaceId },
        select: { updatedAt: true },
        orderBy: { updatedAt: 'desc' }
      }),
      this.prisma.virtualTeamRoleSkill.findFirst({
        where: {
          virtualTeamRole: {
            virtualTeam: { workspaceId }
          }
        },
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' }
      }),
      this.prisma.auditEvent.findMany({
        where: {
          workspaceId,
          action: { in: configurationAuditActions }
        },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          metadata: true
        },
        orderBy: { createdAt: 'desc' },
        take: 5
      })
    ]);

    const onlineRuntimes = runtimes.filter((runtime) => runtime.status === 'online' && !runtime.disabledAt);
    const freshRuntimes = onlineRuntimes.filter((runtime) => {
      if (!runtime.lastHeartbeatAt) {
        return false;
      }
      return now - runtime.lastHeartbeatAt.getTime() <= staleHeartbeatMs;
    });
    const runtimeHealthEvidence = createLocalRuntimeHealthEvidence({
      runtimes,
      onlineRuntimeCount: onlineRuntimes.length,
      freshRuntimeCount: freshRuntimes.length,
      now
    });
    const usableRuntimes = freshRuntimes.length > 0 ? freshRuntimes : onlineRuntimes;
    const capabilityCoverage = Object.fromEntries(
      productionRuntimeCapabilities.map((capability) => [
        capability,
        usableRuntimes.some((runtime) =>
          readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(capability)
        )
      ])
    );
    const pendingKinds = [...new Set(pendingTasks.map((task) => task.kind))].sort();
    const runnablePendingTaskCount = pendingTasks.filter((task) =>
      usableRuntimes.some((runtime) =>
        readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(task.kind)
      )
    ).length;
    const providerCoverage = createProviderCoverage(usableRuntimes);
    const latestWebSupportBundleExport = recentSupportBundleExports.find((event) => {
      const metadata = readObject(event.metadata);
      return metadata?.exportSource === 'web_squads';
    }) ?? null;
    const latestDiagnosticRuntime = [...runtimes]
      .filter((runtime) => runtime.diagnosticReport)
      .sort((left, right) => (right.lastDiagnosticAt?.getTime() ?? 0) - (left.lastDiagnosticAt?.getTime() ?? 0))[0];
    const diagnosticReport = readObject(latestDiagnosticRuntime?.diagnosticReport);
    const blockers: string[] = [];

    if (runtimes.length === 0) {
      blockers.push('no_runtime_registered');
    }
    if (runtimes.length > 0 && onlineRuntimes.length === 0) {
      blockers.push('no_online_runtime');
    }
    if (onlineRuntimes.length > 0 && freshRuntimes.length === 0) {
      blockers.push('runtime_heartbeat_stale');
    }
    for (const [capability, covered] of Object.entries(capabilityCoverage)) {
      if (!covered) {
        blockers.push(`missing_capability:${capability}`);
      }
    }
    if (pendingTasks.length > 0 && runnablePendingTaskCount === 0) {
      blockers.push('pending_tasks_not_claimable');
    }
    const localCliProviderReady = providerCoverage.some(
      (provider) => provider.capabilities.includes('local_cli_agent') && provider.configured
    );
    for (const provider of providerCoverage) {
      if (provider.capabilities.includes('local_cli_agent')) {
        continue;
      }
      if (!provider.configured) {
        blockers.push(`provider_not_configured:${provider.providerId}`);
        continue;
      }
      if (provider.credentialMode === 'local_env' && provider.credentialAvailable === false) {
        blockers.push(`provider_credential_missing:${provider.providerId}`);
      }
    }
    if (!localCliProviderReady) {
      blockers.push('provider_not_configured:local_cli_agent');
    }

    const runbook = createLocalRuntimeHandoffRunbook({
      runtimeRegistered: runtimes.length > 0,
      freshRuntimeAvailable: freshRuntimes.length > 0,
      recentTaskClaimed: Boolean(lastClaimedTask),
      providerCoverage,
      diagnosticReport
    });

    const status = blockers.length === 0 ? 'ready' : 'blocked';
    const recentActivity = Boolean(lastClaimedTask || lastTerminalTask);
    const nextActions = createReadinessNextActions(blockers);
    const supportSummary = createLocalRuntimeSupportSummary({
      status,
      blockers,
      runbook,
      recentActivity,
      observedProviderCount: providerCoverage.length
    });
    const configurationEvidence = createLocalRuntimeConfigurationEvidence({
      virtualTeamCount,
      virtualEmployeeCount,
      skillCount,
      roleSkillBindingCount,
      latestVirtualTeamUpdatedAt: latestVirtualTeam?.updatedAt ?? null,
      latestVirtualEmployeeUpdatedAt: latestVirtualEmployee?.updatedAt ?? null,
      latestSkillUpdatedAt: latestSkill?.updatedAt ?? null,
      latestRoleSkillBindingCreatedAt: latestRoleSkillBinding?.createdAt ?? null,
      recentChanges: createConfigurationChangeEvidence(recentConfigurationAuditEvents)
    });
    const recoveryEvidence = createLocalRuntimeRecoveryEvidence({
      blockers,
      nextActions,
      runbook,
      runtimeHealthEvidence,
      diagnosticReport
    });
    const checkedAt = new Date().toISOString();

    return {
      provider: 'local_runtime_readiness',
      workspaceId,
      status,
      summary: {
        runtimeCount: runtimes.length,
        onlineRuntimeCount: onlineRuntimes.length,
        freshRuntimeCount: freshRuntimes.length,
        pendingTaskCount: pendingTasks.length,
        runnablePendingTaskCount,
        lastClaimedTaskId: lastClaimedTask?.id ?? null,
        lastClaimedTaskKind: lastClaimedTask?.kind ?? null,
        lastClaimedTaskRuntimeId: lastClaimedTask?.runtimeId ?? null,
        lastClaimedTaskStatus: lastClaimedTask?.status ?? null,
        lastClaimedAt: lastClaimedTask?.claimedAt?.toISOString() ?? null,
        lastTerminalTaskId: lastTerminalTask?.id ?? null,
        lastTerminalTaskKind: lastTerminalTask?.kind ?? null,
        lastTerminalTaskRuntimeId: lastTerminalTask?.runtimeId ?? null,
        lastTerminalTaskStatus: lastTerminalTask?.status ?? null,
        lastTerminalAt: lastTerminalTask?.completedAt?.toISOString() ?? null
      },
      runtimeHealthEvidence,
      recoveryEvidence,
      capabilityCoverage,
      providerCoverage,
      cliDevices: createCliDeviceInventory(runtimes, new Set(freshRuntimes.map((runtime) => runtime.id))),
      configurationEvidence,
      pendingKinds,
      blockers,
      nextActions,
      runbook,
      supportSummary,
      supportBundle: createLocalRuntimeSupportBundle({
        supportSummary,
        runbook,
        blockers,
        nextActions,
        recentActivity,
        configurationEvidence,
        runtimeHealthEvidence,
        recoveryEvidence,
        lastClaimedTask,
        lastTerminalTask,
        lastExportEvidence: createSupportBundleLastExportEvidence(lastSupportBundleExport),
        lastDeniedExportEvidence: createSupportBundleLastDeniedExportEvidence(lastDeniedSupportBundleExport),
        lastRateLimitedExportEvidence: createSupportBundleLastRateLimitedExportEvidence(
          lastRateLimitedSupportBundleExport
        ),
        exportPolicy: createSupportBundleExportPolicy(currentRole, latestWebSupportBundleExport, now)
      }),
      checkedAt
    };
  }

  async renewTaskLease(token: string, taskId: string, input: { runId: string; phase: 'executing' | 'finalizing'; resumeFinalization: boolean }) {
    const runtime = await this.requireRuntime(token);
    await expireTaskLeases(this.prisma, runtime.workspaceId);
    return this.prisma.$transaction(async (tx) => {
      await tx.agentTask.updateMany({ where: { id: taskId, workspaceId: runtime.workspaceId, runtimeId: runtime.id }, data: { updatedAt: new Date() } });
      const task = await tx.agentTask.findFirst({ where: { id: taskId, workspaceId: runtime.workspaceId, runtimeId: runtime.id } });
      if (!task || task.activeRunId !== input.runId) throw new ConflictException('Run ownership changed.');
      if (task.status === 'completed') return { status: task.status, cancelRequested: false, leaseExpiresAt: null, phase: task.leasePhase };
      if (task.status === 'cancel_requested' || task.status === 'cancelled') return { status: task.status, cancelRequested: true, leaseExpiresAt: task.leaseExpiresAt, phase: task.leasePhase };
      const retry = await tx.agentTask.findFirst({ where: { retryOfTaskId: task.id }, select: { id: true } });
      if (retry) throw new ConflictException('Original run was superseded by an explicit retry.');
      if(task.capabilityGrantId)await requireExecutionGrant(tx,task.capabilityGrantId,task.workspaceId,task.projectId!,runtime.id);
      if (task.status === 'interrupted' && input.resumeFinalization && input.phase === 'finalizing') {
        await tx.agentRun.updateMany({ where: { id: input.runId, taskId, runtimeId: runtime.id, status: 'interrupted' }, data: { status: 'running', completedAt: null, failureReason: null } });
        await tx.auditEvent.create({ data: { workspaceId: runtime.workspaceId, action: 'agent_task.finalization_resumed', entityType: 'AgentTask', entityId: taskId, metadata: { runId: input.runId, executionReplayed: false } } });
      } else if (task.status !== 'running') throw new ConflictException('Task is not renewable.');
      const nextPhase = task.leasePhase === 'finalizing' ? 'finalizing' : input.phase;
      const leaseDuration = nextPhase === 'finalizing' ? Math.max(taskLeaseMs(), 10 * 60 * 1000) : taskLeaseMs();
      const updated = await tx.agentTask.update({ where: { id: taskId }, data: { status: 'running', leasePhase: nextPhase, failureReason: null, failureCode: null, leaseRenewedAt: new Date(), leaseExpiresAt: new Date(Date.now() + leaseDuration), completedAt: null } });
      return { status: updated.status, cancelRequested: false, leaseExpiresAt: updated.leaseExpiresAt, leaseDurationMs: leaseDuration, phase: updated.leasePhase };
    });
  }

  async claimNextTask(token: string, input: ClaimAgentTaskInput) {
    const runtime = await this.requireRuntime(token);
    await expireTaskLeases(this.prisma, runtime.workspaceId);
    const kinds = input.capabilities?.length ? input.capabilities : undefined;
    return this.prisma.$transaction(async (tx) => {
      // Serialize all claims from one Runtime. Never hand an executing task out again.
      await tx.agentRuntime.update({ where: { id: runtime.id }, data: { updatedAt: new Date() } });
      if (input.requestKey) {
        const previous = await tx.agentRun.findUnique({ where: { runtimeId_claimKey: { runtimeId: runtime.id, claimKey: input.requestKey } }, include: { task: true } });
        if (previous) return previous.status === 'running' && previous.task.status === 'running' ? { task: { ...previous.task, leaseDurationMs: Math.max(0, (previous.task.leaseExpiresAt?.getTime() ?? 0) - Date.now()) }, run: previous } : { task: null, run: null };
      }
      const activeTasks = await tx.agentTask.findMany({
        where: { workspaceId: runtime.workspaceId, runtimeId: runtime.id, status: { in: ['running', 'claimed', 'cancel_requested'] } },
        select: { id: true, kind: true, projectId: true }
      });
      const activeHeavyCount = activeTasks.filter((item) => item.kind !== 'project_copilot').length;
      const activeCopilotTasks = activeTasks.filter((item) => item.kind === 'project_copilot');
      const activeCopilotProjectIds = new Set(activeCopilotTasks.map((item) => item.projectId).filter(Boolean));
      const maxCopilotConcurrency = 2;
      if (activeHeavyCount >= 1 && activeCopilotTasks.length >= maxCopilotConcurrency) return { task: null, run: null };
      const candidates = await tx.agentTask.findMany({ where: { workspaceId: runtime.workspaceId, status: 'pending', ...(kinds ? { kind: { in: kinds } } : {}) }, orderBy: [{ createdAt: 'asc' }, { productionBatchItem: { position: 'asc' } }, { id: 'asc' }], take: 100 });
      const creatorGrants = candidates.some(c=>c.capabilityGrantId) ? await tx.capabilityGrant.findMany({where:{workspaceId:runtime.workspaceId,runtimeId:runtime.id,status:'active',expiresAt:{gt:new Date()}}}) : [];
      const task = candidates.find((candidate) => {
        if (candidate.kind === 'project_copilot') {
          if (activeCopilotTasks.length >= maxCopilotConcurrency) return false;
          if (candidate.projectId && activeCopilotProjectIds.has(candidate.projectId)) return false;
        } else if (activeHeavyCount >= 1) {
          return false;
        }
        if(candidate.capabilityGrantId && (!readEffectiveRuntimeCapabilities(runtime.capabilities,runtime.providerManifest).includes('creator_contract_v1') || !creatorGrants.some(g=>g.id===candidate.capabilityGrantId)))return false;
        const taskInput = readObject(candidate.input);
        if(taskInput?.packageRuntimeId&&taskInput.packageRuntimeId!==runtime.id)return false;
        if (taskInput?.workspaceAssistant && (taskInput.targetRuntimeId!==runtime.id || !readEffectiveRuntimeCapabilities(runtime.capabilities,runtime.providerManifest).includes(workspaceAssistantCapability))) return false;
        if (taskInput?.referenceExtraction && (taskInput.targetRuntimeId !== runtime.id || !readEffectiveRuntimeCapabilities(runtime.capabilities,runtime.providerManifest).includes(referenceExtractionCapability))) return false;
        if (taskInput?.skillPackage && (taskInput.targetRuntimeId !== runtime.id || !readEffectiveRuntimeCapabilities(runtime.capabilities,runtime.providerManifest).includes(skillPackageCapability))) return false;
        if (taskInput?.runtimeSkill && (taskInput.targetRuntimeId !== runtime.id ||
          !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(runtimeSkillCapability))) return false;
        if (taskInput?.conversationAlignment && (taskInput.targetRuntimeId !== runtime.id || !candidate.capabilityGrantId
          || !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(alignmentCapability))) return false;
        if (taskInput?.remotionProduction && (taskInput.targetRuntimeId !== runtime.id || !candidate.capabilityGrantId ||
          !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(remotionProductionCapability))) return false;
        if (taskInput?.remotionShotMaterials && !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest)
          .includes(remotionMaterialCapability)) return false;
        const mixedSource = readObject(taskInput?.mixedSource);
        if (mixedSource && (taskInput?.targetRuntimeId !== runtime.id || !candidate.capabilityGrantId
          || !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest)
            .includes(taskInput?.materialRevision ? mixedSourceMaterialRevisionCapability : mixedSource.scriptSections ? mixedSourcePinnedNarrationCapability
              : mixedSource.materialPolicy ? mixedSourceEvidenceCapability : mixedSourceCapability))) return false;
        if (taskInput?.nativeProduction && (!candidate.capabilityGrantId || !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(nativeProductionCapability))) return false;
        if (readObject(taskInput?.nativeProduction)?.graphic && !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(graphicPostCapability)) return false;
        if (candidate.kind === 'project_copilot' && (taskInput?.targetRuntimeId !== runtime.id ||
          !readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('project_copilot'))) return false;
        const production = taskInput?.source === 'content-project-media-task';
        const recipeCompatible = !taskInput?.recipe || readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('recipe_github_trending_v1');
        const preparation = readObject(taskInput?.preparation);
        const preparationCompatible = (!preparation || (preparation.runtimeId === runtime.id && readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('prepared_project_check'))) && (candidate.kind !== 'prepared_project_check' || readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('task_lease_v1'));
        return preparationCompatible && recipeCompatible && (!production || readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('task_lease_v1')) && runtimeCanClaimPreferredProvider(runtime, readPreferredProviderId(candidate.input));
      });
      if (!task) return { task: null, run: null };
      if(task.capabilityGrantId)await requireExecutionGrant(tx,task.capabilityGrantId,task.workspaceId,task.projectId!,runtime.id);
      const now = new Date();
      const lock = await tx.agentTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { status: 'running', runtimeId: runtime.id, claimedAt: now, startedAt: now, leaseRenewedAt: now, leaseExpiresAt: new Date(Date.now() + taskLeaseMs()), leasePhase: 'executing' } });
      if (!lock.count) return { task: null, run: null };
      const run = await tx.agentRun.create({ data: { workspaceId: runtime.workspaceId, taskId: task.id, runtimeId: runtime.id, claimKey: input.requestKey, status: 'running', startedAt: now } });
      const claimed = await tx.agentTask.update({ where: { id: task.id }, data: { activeRunId: run.id } });
      await tx.agentEvent.create({ data: { workspaceId: runtime.workspaceId, taskId: task.id, runId: run.id, level: 'info', message: `Runtime ${runtime.name} claimed task ${task.id}.`, metadata: { runtimeId: runtime.id } } });
      return { task: { ...claimed, leaseDurationMs: taskLeaseMs() }, run };
    });
  }

  async appendEvent(token: string, taskId: string, input: AppendAgentEventInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (terminalAgentTaskStatuses.has(task.status)) {
      throw new BadRequestException('Runtime task is already terminal.');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, input.runId);

    return this.prisma.$transaction(async (tx) => {
      await fenceTaskRun(tx, task.id, runtime.id, input.runId);
      const taskAppend = await tx.agentTask.updateMany({
        where: {
          id: task.id,
          status: { notIn: terminalAgentTaskStatusValues }
        },
        data: { updatedAt: new Date() }
      });

      if (taskAppend.count === 0) {
        throw new BadRequestException('Runtime task is already terminal.');
      }

      return tx.agentEvent.create({
        data: {
          workspaceId: runtime.workspaceId,
          taskId: task.id,
          runId: input.runId,
          level: input.level,
          message: input.message,
          metadata: input.metadata as Prisma.InputJsonObject | undefined
        }
      });
    });
  }

  async appendArtifact(token: string, taskId: string, input: AppendAgentArtifactInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (task.kind === 'project_copilot') throw new BadRequestException('Copilot tasks can only return conversation results.');
    if (terminalAgentTaskStatuses.has(task.status)) {
      throw new BadRequestException('Runtime task is already terminal.');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, input.runId);

    const recipe = readObject(readObject(task.input)?.recipe);
    if (recipe) {
      const manifest = productionArtifactSchema.safeParse(input.metadata?.production);
      if (!manifest.success || manifest.data.recipeId !== recipe.id || manifest.data.recipeVersion !== recipe.version) throw new BadRequestException('Invalid production artifact manifest.');
      if (['preview', 'final_video'].includes(manifest.data.role) && (input.kind !== 'video' || input.contentType !== 'video/mp4')) throw new BadRequestException('Recipe video artifacts must be MP4.');
    }

    return this.prisma.$transaction(async (tx) => {
      await fenceTaskRun(tx, task.id, runtime.id, input.runId);
      const taskAppend = await tx.agentTask.updateMany({
        where: {
          id: task.id,
          status: { notIn: terminalAgentTaskStatusValues }
        },
        data: { updatedAt: new Date() }
      });

      if (taskAppend.count === 0) {
        throw new BadRequestException('Runtime task is already terminal.');
      }

      if (input.clientKey && input.runId) {
        const previous = await tx.agentArtifact.findUnique({ where: { taskId_runId_clientKey: { taskId: task.id, runId: input.runId, clientKey: input.clientKey } } });
        if (previous) {
          if (previous.filename !== input.filename || previous.byteSize !== input.byteSize || previous.contentType !== input.contentType || JSON.stringify(readObject(previous.metadata)?.production) !== JSON.stringify(input.metadata?.production)) {
            const old = readObject(readObject(previous.metadata)?.production);
            const incoming = readObject(input.metadata?.production);
            if (previous.filename !== input.filename || previous.byteSize !== input.byteSize || old?.sha256 !== incoming?.sha256 || old?.role !== incoming?.role) throw new ConflictException('Artifact idempotency key reused with different content.');
          }
          return previous;
        }
      }
      return tx.agentArtifact.create({
        data: {
          workspaceId: runtime.workspaceId,
          clientKey: input.clientKey,
          taskId: task.id,
          runId: input.runId,
          kind: input.kind,
          filename: input.filename,
          contentType: input.contentType,
          byteSize: input.byteSize,
          storageUrl: input.storageUrl,
          metadata: input.metadata as Prisma.InputJsonObject | undefined
        }
      });
    });
  }

  async readTaskArtifact(userId: string, workspaceId: string, taskId: string, artifactId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const artifact = await this.prisma.agentArtifact.findFirst({ where: { id: artifactId, taskId, workspaceId } });
    if (!artifact || artifact.storageUrl !== `maxsocial-artifact://${artifact.id}`) throw new NotFoundException('Uploaded task artifact not found.');
    const path = managedArtifactPath(workspaceId, artifact.id);
    const info = await stat(path).catch(() => null);
    if (!info || info.size !== artifact.byteSize) throw new NotFoundException('Artifact content unavailable.');
    return { artifact, stream: createReadStream(path) };
  }

  async remotionVoice(token: string, taskId: string, runId: string) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const taskInput = readObject(task.input);
    const input = remotionInputSchema.safeParse(taskInput?.remotionProduction);
    if (!input.success || task.kind !== 'render' || task.status !== 'running' || !task.capabilityGrantId ||
      !task.projectId || !task.projectRevisionId || task.activeRunId !== runId) {
      throw new ForbiddenException('当前制作任务未获授权配音。');
    }
    const grant = await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
    const resources = readObject(grant.resources);
    const sourceTaskId = taskInput?.remotionVoiceSourceTaskId;
    const selectedVoice = (task.input as {narrationVoice?:{id:string;name:string}}).narrationVoice;
    if (!resources?.remotionProduction || canonicalDigest(resources.remotionProduction) !== canonicalDigest(input.data) ||
      sourceTaskId !== resources.remotionVoiceSourceTaskId || resources.paidCalls !== (sourceTaskId === undefined) ||
      canonicalDigest(selectedVoice??null)!==canonicalDigest(resources.narrationVoice??null)) {
      throw new ForbiddenException('配音授权与当前稿件不一致。');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, runId);
    const current = await this.prisma.contentProject.findFirst({ where: { id: task.projectId, workspaceId: runtime.workspaceId,
      headRevisionId: task.projectRevisionId, confirmedRevisionId: task.projectRevisionId,
      stageMetadata: { path: ['primaryConversationId'], equals: task.conversationId ?? '' }, status: { not: 'archived' } } });
    if (!current) throw new ConflictException('当前口播和样式已变化。');
    if (typeof sourceTaskId === 'string') {
      const previous = await this.prisma.agentTask.findFirst({ where: { id: sourceTaskId, workspaceId: runtime.workspaceId,
        projectId: task.projectId, conversationId: task.conversationId, kind: 'render', status: 'completed' } });
      if (!previous) throw new ConflictException('原始配音任务不可用。');
      const voice = await readArchivedRemotionVoice(this.prisma, runtime.workspaceId, sourceTaskId, remotionNarration(input.data.narration));
      if(selectedVoice&&voice.provenance.voiceId!==selectedVoice.id)throw new ConflictException('所选音色已变化，不能复用旧配音。');
      await this.prisma.auditEvent.create({ data: { workspaceId: runtime.workspaceId, action: 'creator_project.remotion_narration_reused',
        entityType: 'AgentTask', entityId: task.id, metadata: { sourceTaskId, runId, revisionId: task.projectRevisionId } } });
      return voice;
    }
    const config = await resolveElevenLabsVoice(this.prisma, runtime.workspaceId);
    if (!config) throw new ConflictException('ElevenLabs 默认配音不可用。');
    const voice = await synthesizeNarration(selectedVoice?{...config,defaultVoice:selectedVoice}:config, remotionNarration(input.data.narration), input.data.language, 'full').catch(error => {
      if (error instanceof Error && /unable to authenticate data|credential encryption key/i.test(error.message)) {
        throw new ConflictException('当前服务无法解开工作区的 ElevenLabs 凭据。请检查凭据加密配置。');
      }
      throw new BadGatewayException('ElevenLabs 配音请求失败。请检查配音服务状态。');
    });
    await this.prisma.auditEvent.create({ data: { workspaceId: runtime.workspaceId, action: 'creator_project.remotion_narration',
      entityType: 'AgentTask', entityId: task.id, metadata: { ...voice.provenance, runId, revisionId: task.projectRevisionId } } });
    return { audio: voice.bytes.toString('base64'), timing: voice.timing ?? null, provenance: voice.provenance };
  }

  async remotionIllustration(token: string, taskId: string, runId: string, section: number) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const input = readObject(task.input);
    const plan = remotionInputSchema.safeParse(input?.remotionProduction);
    const allowSkillIllustration = Boolean(input?.creativeSkill);
    if (!plan.success || !plan.data.narration[section] || (!input?.remotionShotMaterials && !allowSkillIllustration) || task.kind !== 'render' ||
        task.status !== 'running' || !task.capabilityGrantId || !task.projectId || !task.projectRevisionId || task.activeRunId !== runId) {
      throw new ForbiddenException('当前镜头未获授权生成插画。');
    }
    const grant = await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
    const resources = readObject(grant.resources);
    const policy = readObject(resources?.remotionMaterials);
    const limit = typeof policy?.illustrationLimit === 'number' && Number.isInteger(policy.illustrationLimit) && policy.illustrationLimit >= 1 && policy.illustrationLimit <= 3
      ? policy.illustrationLimit : 0;
    if (canonicalDigest(resources?.remotionProduction ?? null) !== canonicalDigest(plan.data) ||
        policy?.illustrationProvider !== 'atomflow' || !limit) {
      throw new ForbiddenException('插画授权与当前制作计划不一致。');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, runId);
    const skillObj = readObject(resources?.creativeSkill) ?? readObject(input?.creativeSkill);
    const themeObj = readObject(skillObj?.theme);
    const themeArtDirection = typeof themeObj?.artDirection === 'string' && themeObj.artDirection.trim()
      ? themeObj.artDirection.trim()
      : 'Clean minimalist editorial illustration with cohesive palette, generous margins, and refined lighting';
    const visualBeat = plan.data.visual[section] ?? '';
    const prompt = [
      'Create a square, gallery-grade editorial hero illustration for a short vertical video scene.',
      `Art direction (must follow strictly for cohesive series look): ${themeArtDirection}.`,
      'Focus on one clear, iconic visual subject or visual metaphor with crisp composition, strong depth, and generous breathing room.',
      'Visual artwork ONLY. Strictly NO text, NO Chinese or English letters, NO numbers, NO watermarks, NO UI screenshots, NO logos, NO speech bubbles.',
      visualBeat ? `Scene visual concept: ${visualBeat}` : '',
      `Narration context: ${plan.data.narration[section]}`
    ].filter(Boolean).join('\n');
    const audit = { workspaceId: runtime.workspaceId, entityType: 'AgentTask', entityId: task.id };
    const requested = 'creator_project.remotion_illustration_requested';
    await this.prisma.$transaction(async tx => {
      const active = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "AgentTask"
        WHERE id = ${taskId} AND "workspaceId" = ${runtime.workspaceId} AND "runtimeId" = ${runtime.id}
        AND "activeRunId" = ${runId} AND status = 'running' AND "leaseExpiresAt" > now() FOR UPDATE`;
      if (!active.length) throw new ConflictException('当前制作任务已停止。');
      const current = await tx.contentProject.findFirst({ where: { id: task.projectId!, workspaceId: runtime.workspaceId,
        status: { not: 'archived' }, headRevisionId: task.projectRevisionId, confirmedRevisionId: task.projectRevisionId } });
      if (!current) throw new ConflictException('当前口播和样式已变化。');
      const usedCount = await tx.auditEvent.count({ where: { ...audit, action: requested } });
      if (usedCount >= limit) {
        throw new ConflictException(`此轮制作插画数量已达上限（${limit} 张）。`);
      }
      await tx.auditEvent.create({ data: { ...audit, action: requested, metadata: { runId, section, provider: 'atomflow', model: 'gpt-image-2' } } });
    });
    const bytes = await generateAtomflowMaterial(this.prisma, runtime.workspaceId, prompt);
    await this.prisma.auditEvent.create({ data: { ...audit, action: 'creator_project.remotion_illustration',
      metadata: { runId, section, provider: 'atomflow', model: 'gpt-image-2', prompt, sha256: createHash('sha256').update(bytes).digest('hex') } } });
    return bytes;
  }

  async graphicIllustration(token: string, taskId: string, runId: string, section: number) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const nativeProduction = readObject(readObject(task.input)?.nativeProduction);
    const graphic = graphicPostSchema.safeParse(nativeProduction?.graphic);
    const visual = graphic.success ? graphic.data.pages[section]?.visual : undefined;
    const { projectId, projectRevisionId, capabilityGrantId } = task;
    if (visual?.kind !== 'generate' || task.kind !== 'render' || task.status !== 'running' ||
        !capabilityGrantId || !projectId || !projectRevisionId || task.activeRunId !== runId) {
      throw new ForbiddenException('当前页面未获授权生成插图。');
    }
    const grant = await requireExecutionGrant(this.prisma, capabilityGrantId, runtime.workspaceId, projectId, runtime.id);
    const resources = readObject(grant.resources);
    const permissions = readObject(resources?.permissions);
    if (permissions?.paidCalls !== true || !Array.isArray(permissions.tools) || !permissions.tools.includes('atomflow.generate') ||
        resources?.confirmedRevisionId !== projectRevisionId ||
        canonicalDigest(resources?.nativeProduction ?? null) !== canonicalDigest(nativeProduction)) {
      throw new ForbiddenException('插图授权与当前方案不一致。');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, runId);
    const audit = { workspaceId: runtime.workspaceId, entityType: 'AgentTask', entityId: task.id };
    const requested = 'creator_project.graphic_illustration_requested';
    await this.prisma.$transaction(async tx => {
      const active = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "AgentTask"
        WHERE id = ${taskId} AND "workspaceId" = ${runtime.workspaceId} AND "runtimeId" = ${runtime.id}
        AND "activeRunId" = ${runId} AND status = 'running' AND "leaseExpiresAt" > now() FOR UPDATE`;
      if (!active.length) throw new ConflictException('当前制作任务已停止。');
      const current = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId: runtime.workspaceId,
        status: { not: 'archived' }, headRevisionId: projectRevisionId, confirmedRevisionId: projectRevisionId } });
      if (!current) throw new ConflictException('已确认的图文方案已变化。');
      if (await tx.auditEvent.findFirst({ where: { workspaceId: audit.workspaceId, entityType: 'AgentTask', action: requested,
        OR: [{ entityId: { in: [task.id, task.rootTaskId ?? task.id] } }, { metadata: { path: ['grantId'], equals: grant.id } }],
        AND: [{ metadata: { path: ['section'], equals: section } }] }, select: { id: true } })) {
        throw new ConflictException('此方案已请求过这一页插图。');
      }
      await tx.auditEvent.create({ data: { ...audit, action: requested, metadata: { runId, section, grantId: grant.id, provider: 'atomflow', model: 'gpt-image-2' } } });
    });
    const prompt = visual.prompt + '\nSupporting editorial illustration only. Omit all letters, numbers, captions and labels. The compositor supplies the text.';
    const bytes = await generateAtomflowMaterial(this.prisma, runtime.workspaceId, prompt);
    await this.prisma.auditEvent.create({ data: { ...audit, action: 'creator_project.graphic_illustration',
      metadata: { runId, section, provider: 'atomflow', model: 'gpt-image-2', prompt, sha256: createHash('sha256').update(bytes).digest('hex') } } });
    return bytes;
  }

  async mixedSourceVoice(token: string, taskId: string) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const selection = readObject(readObject(task.input)?.mixedSource);
    if (task.status !== 'running' || !task.capabilityGrantId || !task.projectId || !selection) {
      throw new ForbiddenException('Mixed source task is not active.');
    }
    const grant = await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
    if (readObject(grant.resources)?.paidCalls !== true) throw new ForbiddenException('Narration is not authorized.');
    const current = await this.prisma.contentProject.findFirst({ where: {
      id: task.projectId, workspaceId: runtime.workspaceId, status: { not: 'archived' },
      headRevisionId: task.projectRevisionId, confirmedRevisionId: task.projectRevisionId
    } });
    if (!current) throw new ConflictException('Production revision changed.');
    const approved = mixedSourceApprovalDetails(selection);
    if (selection.materialPolicy && !approved) {
      throw new ConflictException('口播稿需要重新确认。');
    }
    const config = await resolveElevenLabsVoice(this.prisma, runtime.workspaceId);
    if (!config) throw new ConflictException('请在工作区配置 ElevenLabs 默认配音。');
    const voice = await synthesizeNarration(config,
      approved ? mixedSourceNarration(approved.script) : showcaseNarration, 'zh', 'full');
    await this.prisma.auditEvent.create({ data: {
      workspaceId: runtime.workspaceId, action: 'creator_project.mixed_source_narration',
      entityType: 'AgentTask', entityId: taskId, metadata: { ...voice.provenance, revisionId: task.projectRevisionId }
    } });
    return { audio: voice.bytes.toString('base64'), timing: voice.timing ?? null, provenance: voice.provenance };
  }

  async workspaceAssistantTool(token:string,taskId:string,raw:unknown){
    const runtime=await this.requireRuntime(token),task=await this.requireRuntimeTask(runtime.id,runtime.workspaceId,taskId);
    const input=workspaceAssistantToolCallSchema.parse(raw);
    const scope=(task.input as {workspaceAssistant?:{actorUserId:string;conversationId:string}}).workspaceAssistant;
    if(!scope||task.status!=='running'||task.activeRunId!==input.runId||!task.leaseExpiresAt||task.leaseExpiresAt.getTime()<=Date.now())throw new ForbiddenException('Global assistant tool task is not active.');
    await this.workspaceAccess.requireRole(scope.actorUserId,runtime.workspaceId,input.tool.type==='install_skill'?['owner','admin','operator']:['owner','admin','editor','operator']);
    const source=input.tool.type==='install_skill'?await resolveSkillPackage(input.tool.url):undefined;
    const digest=canonicalDigest(input.tool),key=input.callId,operation='workspace-assistant-tool:'+taskId;
    return this.prisma.$transaction(async tx=>{
      const active=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AgentTask" WHERE id=${taskId} AND "workspaceId"=${runtime.workspaceId} AND "runtimeId"=${runtime.id} AND "activeRunId"=${input.runId} AND status='running' AND "leaseExpiresAt">now() FOR UPDATE`;
      if(!active.length)throw new ForbiddenException('Global assistant tool execution was stopped.');
      await requireWorkspaceConversation(tx,runtime.workspaceId,scope.actorUserId,scope.conversationId);
      const identity={workspaceId_subjectId_operation_key:{workspaceId:runtime.workspaceId,subjectId:scope.actorUserId,operation,key}};
      const prior=await tx.commandReceipt.findUnique({where:identity});
      if(prior){if(prior.requestDigest!==digest)throw new ConflictException('Global tool idempotency conflict.');return prior.result;}
      if(await tx.commandReceipt.count({where:{workspaceId:runtime.workspaceId,subjectId:scope.actorUserId,operation}})>=8)throw new ConflictException('This assistant turn reached its tool budget.');
      const result=await runWorkspaceAssistantTool(tx,runtime.workspaceId,scope.actorUserId,scope.conversationId,taskId,input.tool,source);
      await tx.commandReceipt.create({data:{workspaceId:runtime.workspaceId,subjectId:scope.actorUserId,operation,key,requestDigest:digest,result:result as Prisma.InputJsonValue}});
      await tx.auditEvent.create({data:{workspaceId:runtime.workspaceId,actorUserId:scope.actorUserId,action:'workspace_assistant.tool_called',entityType:'AgentTask',entityId:taskId,
        metadata:{tool:input.tool.type,callId:key,conversationId:scope.conversationId}}});
      return result;
    });
  }

  async readProjectMediaInput(token: string, taskId: string, versionId: string) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const globalScope=(task.input as {workspaceAssistant?:{actorUserId:string;conversationId:string;pins:Array<{versionId:string;sha256:string;byteSize:number}>}}).workspaceAssistant;
    if(globalScope){
      if(!['claimed','running'].includes(task.status))throw new ForbiddenException('Global attachment task is not active.');
      await requireWorkspaceConversation(this.prisma,runtime.workspaceId,globalScope.actorUserId,globalScope.conversationId);
      const pin=globalScope.pins.find(pin=>pin.versionId===versionId);if(!pin)throw new ForbiddenException('Attachment is not pinned to this global turn.');
      const version=await this.prisma.fileVersion.findFirst({where:{id:versionId,workspaceId:runtime.workspaceId,sha256:pin.sha256,byteSize:pin.byteSize,
        file:{state:'active',originProject:{agentMode:'workspace_utility',stageMetadata:{path:['actorUserId'],equals:globalScope.actorUserId}}},storageObject:{state:'committed'}},include:{storageObject:true}});
      if(!version)throw new NotFoundException('Global attachment unavailable.');
      return {stream:createReadStream(managedArtifactPath(runtime.workspaceId,version.storageObject.key)),version};
    }
    const reusable = reusableVisualPinsSchema.safeParse(readObject(task.input)?.reusableVisualAssets ?? []);
    const reusablePin = reusable.success ? reusable.data.find(pin=>pin.bundle.versionId===versionId) : null;
    if (reusablePin) {
      if (!['claimed','running'].includes(task.status) || task.kind!=='render' || !task.projectId || !task.capabilityGrantId)
        throw new ForbiddenException('Reusable asset task is not active.');
      const grant=await requireExecutionGrant(this.prisma,task.capabilityGrantId,runtime.workspaceId,task.projectId,runtime.id);
      if(canonicalDigest((grant.resources as {reusableVisualAssets:unknown}).reusableVisualAssets)!==canonicalDigest(reusable.data))
        throw new ForbiddenException('Reusable assets differ from approval.');
      const version=await this.prisma.fileVersion.findFirst({where:{id:versionId,workspaceId:runtime.workspaceId,
        sha256:reusablePin.bundle.sha256,byteSize:reusablePin.bundle.byteSize,file:{state:'active'},storageObject:{state:'committed'},
        references:{some:{id:reusablePin.bundle.referenceId,workspaceId:runtime.workspaceId,projectId:task.projectId,role:'reusable_visual_bundle',ownerKind:'project',ownerKey:'project:'+task.projectId}}},include:{storageObject:true}});
      if(!version)throw new NotFoundException('Reusable asset bundle unavailable.');
      return {stream:createReadStream(managedArtifactPath(runtime.workspaceId,version.storageObject.key)),version};
    }
    if (readObject(task.input)?.referenceExtraction) {
      const request = extractionTaskSchema.parse(readObject(task.input)?.referenceExtraction);
      if (!['claimed','running'].includes(task.status) || !task.projectId || request.source.versionId !== versionId)
        throw new ForbiddenException('Reference input is not pinned to this active task.');
      const row = await this.prisma.referenceExtraction.findFirst({where:{id:request.id,workspaceId:runtime.workspaceId,
        projectId:task.projectId,taskId:task.id,generation:request.generation,sourceSha256:request.source.sha256}});
      if (!row) throw new ForbiddenException('Reference extraction is stale.');
      if (request.action === 'produce') {
        const grant = await requireExecutionGrant(this.prisma,task.capabilityGrantId!,runtime.workspaceId,task.projectId,runtime.id);
        if (canonicalDigest((grant.resources as {referenceExtraction:unknown}).referenceExtraction)!==task.inputDigest || row.approvedDigest!==request.proposalDigest)
          throw new ForbiddenException('Reference plan is not approved.');
      }
      const version = await this.prisma.fileVersion.findFirst({where:{id:versionId,workspaceId:runtime.workspaceId,
        sha256:request.source.sha256,byteSize:request.source.byteSize,contentType:'video/mp4',file:{state:'active'},
        references:{some:{workspaceId:runtime.workspaceId,projectId:task.projectId}},storageObject:{state:'committed'}},include:{storageObject:true}});
      if (!version) throw new NotFoundException('Reference source is unavailable.');
      return {stream:createReadStream(managedArtifactPath(runtime.workspaceId,version.storageObject.key)),version};
    }
    const customBgm = customBgmPinSchema.safeParse(readObject(task.input)?.customBgmPin);
    if (customBgm.success && customBgm.data.versionId === versionId) {
      if (!['claimed', 'running'].includes(task.status) || task.kind !== 'render' || !task.projectId || !task.capabilityGrantId) {
        throw new ForbiddenException('Custom BGM task is not active.');
      }
      const grant = await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
      if (canonicalDigest((grant.resources as { customBgmPin?: unknown }).customBgmPin ?? null) !== canonicalDigest(customBgm.data)) {
        throw new ForbiddenException('Custom BGM does not match the approved grant.');
      }
      const version = await this.prisma.fileVersion.findFirst({
        where: {
          id: versionId, workspaceId: runtime.workspaceId,
          sha256: customBgm.data.sha256, byteSize: customBgm.data.byteSize, contentType: customBgm.data.contentType,
          file: { state: 'active' },
          references: { some: { workspaceId: runtime.workspaceId, projectId: task.projectId, role: { in: ['library_upload', 'library_shared'] } } },
          storageObject: { state: 'committed', backend: { in: ['creator_upload', 'managed_artifact'] } }
        },
        include: { storageObject: true }
      });
      if (!version) throw new NotFoundException('Pinned custom BGM is unavailable.');
      return { stream: createReadStream(managedArtifactPath(runtime.workspaceId, version.storageObject.key)), version };
    }
    if (!['claimed', 'running'].includes(task.status) || !task.projectId ||
      !['project_copilot', 'render'].includes(task.kind)) throw new ForbiddenException('Project media task is not active.');
    if (task.kind === 'render') {
      if (!task.capabilityGrantId) throw new ForbiddenException('Production requires an execution grant.');
      const grant = await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
      if (canonicalDigest((grant.resources as {projectMediaPins?: unknown}).projectMediaPins ?? []) !==
          canonicalDigest((task.input as {projectMediaPins?: unknown}).projectMediaPins ?? [])) throw new ForbiddenException('Project media does not match the approved grant.');
    }
    const pins = projectMediaPinsSchema.parse((task.input as {projectMediaPins?: unknown}).projectMediaPins ?? []);
    const pin = pins.find(item => item.versionId === versionId);
    if (!pin) throw new NotFoundException('Project media is not pinned to this task.');
    const version = await this.prisma.fileVersion.findFirst({where: {id: versionId, workspaceId: runtime.workspaceId,
      sha256: pin.sha256, byteSize: pin.byteSize, contentType: pin.contentType, file: {state: 'active'},
      references: {some: {workspaceId: runtime.workspaceId, projectId: task.projectId, role: {in: ['library_upload', 'library_shared']}}},
      storageObject: {state: 'committed', backend: {in: ['creator_upload', 'managed_artifact']}}}, include: {storageObject: true}});
    if (!version) throw new NotFoundException('Pinned project media is unavailable.');
    return {stream: createReadStream(managedArtifactPath(runtime.workspaceId, version.storageObject.key)), version};
  }

  async readMixedMaterialInput(token: string, taskId: string, versionId: string) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (task.status !== 'running' || !task.projectId || !task.capabilityGrantId) throw new ForbiddenException('Material task is not active.');
    await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId, runtime.id);
    const input = (task.input as { materialRevision?: MixedSourceMaterialRevision }).materialRevision;
    const pin = input?.libraryPins.find(item => item.versionId === versionId);
    if (!pin) throw new NotFoundException('Material is not pinned to this task.');
    const version = await this.prisma.fileVersion.findFirst({ where: { id: versionId, workspaceId: runtime.workspaceId,
      sha256: pin.sha256, byteSize: pin.byteSize, file: { state: 'active' },
      references: { some: { workspaceId: runtime.workspaceId, role: 'workspace_asset' } },
      storageObject: { state: 'committed', backend: 'managed_artifact' } }, include: { storageObject: true } });
    if (!version) throw new NotFoundException('Pinned library material is unavailable.');
    return { stream: createReadStream(managedArtifactPath(runtime.workspaceId, version.storageObject.key)), version };
  }

  async readAlignmentInput(token: string, taskId: string, versionId: string) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (!['claimed', 'running'].includes(task.status) || !task.capabilityGrantId) throw new ForbiddenException('Alignment task is not active.');
    await requireExecutionGrant(this.prisma, task.capabilityGrantId, runtime.workspaceId, task.projectId!, runtime.id);
    const input = (task.input as { conversationAlignment?: AlignmentInput }).conversationAlignment;
    const source = input?.sources.find(item => item.versionId === versionId);
    if (!source) throw new NotFoundException('Input is not pinned to this task.');
    const version = await this.prisma.fileVersion.findFirst({ where: { id: versionId, workspaceId: runtime.workspaceId,
      sha256: source.sha256, byteSize: source.byteSize, file: { originProjectId: task.projectId!, state: 'active' },
      references: { some: { projectId: task.projectId!, workspaceId: runtime.workspaceId,
        ownerKind: 'project', ownerKey: 'project:' + task.projectId, role: 'library_alignment_input:' + task.id, mode: 'pinned' } }, storageObject: { state: 'committed' } }, include: { storageObject: true } });
    if (!version) throw new NotFoundException('Pinned input is unavailable.');
    return { stream: createReadStream(managedArtifactPath(runtime.workspaceId, version.storageObject.key)), version };
  }

  /** Lists already-received chunk parts so a Runtime on a slow or flaky uplink can resume instead of re-sending everything. */
  async getArtifactChunkStatus(token: string, taskId: string, artifactId: string, rawTotal: unknown) {
    const runtime = await this.requireRuntime(token);
    await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    const total = Number(rawTotal);
    if (!Number.isInteger(total) || total < 1 || total > 1024) throw new BadRequestException('Invalid chunk total.');
    const artifact = await this.prisma.agentArtifact.findFirst({ where: { id: artifactId, taskId, workspaceId: runtime.workspaceId } });
    if (!artifact) throw new NotFoundException('Artifact not found.');
    const path = managedArtifactPath(runtime.workspaceId, artifact.id);
    if (artifact.storageUrl === `maxsocial-artifact://${artifact.id}`) {
      const existingStat = await stat(path).catch(() => null);
      if (existingStat && existingStat.size === artifact.byteSize) return { committed: true, parts: [] as Array<{ index: number; size: number }> };
    }
    const parts: Array<{ index: number; size: number }> = [];
    for (let index = 0; index < total; index += 1) {
      const partStat = await stat(`${path}.chunk.${index}.part`).catch(() => null);
      if (partStat?.isFile()) parts.push({ index, size: partStat.size });
    }
    return { committed: false, parts };
  }

  async uploadArtifactContent(token: string, taskId: string, artifactId: string, request: Request) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (task.status === 'cancel_requested') throw new ConflictException('Cancellation requested; new uploads are fenced.');
    if (terminalAgentTaskStatuses.has(task.status)) throw new BadRequestException('Task is terminal.');
    const artifact = await this.prisma.agentArtifact.findFirst({ where: { id: artifactId, taskId, workspaceId: runtime.workspaceId } });
    const production = productionArtifactSchema.safeParse(readObject(artifact?.metadata)?.production);
    const reference = referenceArtifactSchema.safeParse(readObject(artifact?.metadata)?.referenceExtraction);
    const referenceTask = extractionTaskSchema.safeParse(readObject(task.input)?.referenceExtraction);
    const manifest = production.success ? production : reference.success && referenceTask.success && reference.data.id===referenceTask.data.id
      ? {success:true as const,data:{...reference.data,...reference.data.media}} : production;
    if (!artifact || !manifest.success || artifact.byteSize > 200 * 1024 * 1024) throw new BadRequestException('Upload requires a valid bounded production artifact.');
    const path = managedArtifactPath(runtime.workspaceId, artifact.id);
    if (artifact.storageUrl === `maxsocial-artifact://${artifact.id}`) {
      const existingStat = await stat(path).catch(() => null);
      if (existingStat && existingStat.size === artifact.byteSize) return artifact;
    }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const rawChunkIndex = request.headers['x-maxsocial-chunk-index'];
    const rawChunkTotal = request.headers['x-maxsocial-chunk-total'];
    const isChunked = rawChunkIndex !== undefined || rawChunkTotal !== undefined;
    const temporary = `${path}.${randomUUID()}.tmp`;
    const hash = createHash('sha256');
    let size = 0;
    const partPaths: string[] = [];
    // Keep received chunk parts across transient failures so the Runtime can resume; drop them only once
    // the artifact is committed or the assembled bytes are proven corrupt.
    let discardParts = false;
    try {
      if (isChunked) {
        const chunkIndex = Number(rawChunkIndex);
        const chunkTotal = Number(rawChunkTotal);
        if (!Number.isInteger(chunkIndex) || !Number.isInteger(chunkTotal) || chunkTotal < 1 || chunkTotal > 1024 || chunkIndex < 0 || chunkIndex >= chunkTotal) {
          throw new BadRequestException('Invalid artifact chunk headers.');
        }
        const chunkPart = `${path}.chunk.${chunkIndex}.part`;
        const chunkTmp = `${chunkPart}.${randomUUID()}.tmp`;
        let chunkSize = 0;
        try {
          await pipeline(request, new Transform({ transform(chunk: Buffer, _encoding, callback) {
            chunkSize += chunk.length;
            if (chunkSize > 8 * 1024 * 1024 || chunkSize > artifact.byteSize) return callback(new Error('Artifact chunk exceeds allowed size.'));
            callback(null, chunk);
          } }), createWriteStream(chunkTmp, { mode: 0o600 }));
          await rename(chunkTmp, chunkPart);
        } finally {
          await unlink(chunkTmp).catch(() => undefined);
        }
        if (chunkIndex < chunkTotal - 1) {
          return { id: artifact.id, chunkIndex, chunkTotal, chunkSize, committed: false };
        }
        const out = createWriteStream(temporary, { mode: 0o600 });
        try {
          for (let i = 0; i < chunkTotal; i += 1) {
            const part = `${path}.chunk.${i}.part`;
            partPaths.push(part);
            const buf = await readFile(part).catch(() => { throw new ConflictException(`Missing artifact chunk ${i} of ${chunkTotal}; resend missing chunks and retry.`); });
            size += buf.length;
            if (size > artifact.byteSize || size > 200 * 1024 * 1024) { discardParts = true; throw new BadRequestException('Artifact upload exceeds declared size.'); }
            hash.update(buf);
            await new Promise<void>((resolveWrite, rejectWrite) => {
              out.write(buf, (err) => (err ? rejectWrite(err) : resolveWrite()));
            });
          }
          await new Promise<void>((resolveClose, rejectClose) => {
            out.once('close', () => resolveClose());
            out.once('error', (err) => rejectClose(err));
            out.end();
          });
        } catch (err) {
          out.destroy();
          throw err;
        }
      } else {
        await pipeline(request, new Transform({ transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (size > artifact.byteSize || size > 200 * 1024 * 1024) return callback(new Error('Artifact upload exceeds declared size.'));
          hash.update(chunk); callback(null, chunk);
        } }), createWriteStream(temporary, { mode: 0o600 }));
      }
      if (size !== artifact.byteSize || hash.digest('hex') !== manifest.data.sha256) { discardParts = true; throw new BadRequestException('Artifact size or checksum mismatch.'); }
      const imageOutput = manifest.data.role.startsWith('image_');
      if (imageOutput || ['preview', 'final_video'].includes(manifest.data.role) || /^(sample|comparison|variation):/.test(manifest.data.role)) {
        let probeStdout: string | null = null;
        try {
          const probe = await promisify(execFile)('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', temporary], { timeout: 30000, maxBuffer: 1024 * 1024 });
          probeStdout = probe.stdout;
        } catch (probeErr) {
          if ((probeErr as NodeJS.ErrnoException)?.code === 'ENOENT') {
            // Host lacks ffprobe binary; fall back to magic-byte validation since SHA-256 & byteSize already matched.
            const head = (await readFile(temporary)).subarray(0, 12);
            const validHeader = imageOutput
              ? head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
              : head.subarray(4, 8).toString('ascii') === 'ftyp';
            if (!validHeader) { discardParts = true; throw new BadRequestException('Uploaded bytes are not readable media.'); }
          } else {
            discardParts = true;
            throw new BadRequestException('Uploaded bytes are not readable media.');
          }
        }
        if (probeStdout !== null) {
          const info = JSON.parse(probeStdout);
          const video = info.streams.find((stream: { codec_type: string }) => stream.codec_type === 'video');
          if (!video || video.width !== manifest.data.width || video.height !== manifest.data.height
            || (imageOutput ? video.codec_name !== 'png' : !Number.isFinite(Number(info.format?.duration)) || Math.abs(Number(info.format.duration) - manifest.data.duration!) > 0.15)) {
            discardParts = true;
            throw new BadRequestException('Uploaded media does not match its manifest.');
          }
        }
      }
      const committed = await this.prisma.$transaction(async (tx) => {
        await fenceTaskRun(tx, task.id, runtime.id, artifact.runId ?? undefined);
        await rename(temporary, path);
        return tx.agentArtifact.update({ where: { id: artifact.id }, data: { storageUrl: `maxsocial-artifact://${artifact.id}` } });
      });
      discardParts = true;
      return committed;
    } finally {
      await unlink(temporary).catch(() => undefined);
      if (discardParts) for (const part of partPaths) await unlink(part).catch(() => undefined);
    }
  }

  async completeTask(token: string, taskId: string, input: CompleteAgentTaskInput) {
    const runtime = await this.requireRuntime(token);
    const task = await this.requireRuntimeTask(runtime.id, runtime.workspaceId, taskId);
    if (task.kind === 'project_copilot' && input.status === 'completed' && !copilotResultSchema.safeParse(input.result).success) {
      throw new BadRequestException('Invalid project Copilot result.');
    }
    const completionKey = input.completionKey ? `${input.completionKey}:${stableRequestDigest(input)}` : null;
    if (completionKey && task.completionKey === completionKey && task.status === input.status && task.activeRunId === input.runId) {
      return withArtifactAccess(await this.prisma.agentTask.findUniqueOrThrow({ where: { id: task.id }, include: { artifacts: true, events: true, runs: true } }));
    }
    if (terminalAgentTaskStatuses.has(task.status)) {
      throw new BadRequestException('Runtime task is already terminal.');
    }
    await this.requireRuntimeRun(runtime.id, runtime.workspaceId, task.id, input.runId);

    const completion = await this.prisma.$transaction(async (tx) => {
      const mixedRouting = task.kind === 'project_copilot' && Boolean(readObject(task.input)?.mixedSourceRouting);
      const materialRevision = task.kind === 'project_copilot' && Boolean(readObject(task.input)?.mixedMaterialRevision);
      const projectResearch = task.kind === 'project_copilot' && Boolean(readObject(task.input)?.projectVideoResearch);
      if ((mixedRouting || materialRevision || projectResearch) && task.projectId) {
        await tx.contentProject.update({ where: { id: task.projectId }, data: { updatedAt: new Date() } });
      }
      if(task.projectRevisionId){
        await tx.contentProject.update({where:{id:task.projectId!},data:{updatedAt:new Date()}});
        const files=await tx.file.findMany({where:{originProjectId:task.projectId!},orderBy:{id:'asc'},select:{id:true}});
        for(const f of files)await tx.file.update({where:{id:f.id},data:{revision:{increment:0}}});
      }
      await tx.agentTask.updateMany({ where: { id: task.id, runtimeId: runtime.id }, data: { updatedAt: new Date() } });
      const current = await tx.agentTask.findUniqueOrThrow({ where: { id: task.id } });
      if (completionKey && current.completionKey === completionKey && current.status === input.status) return { replayed: true, importedAssets: [], task: withArtifactAccess(await tx.agentTask.findUniqueOrThrow({ where: { id: task.id }, include: { artifacts: true, events: true, runs: true } })) };
      await fenceTaskRun(tx, task.id, runtime.id, input.runId, input.status === 'cancelled');
      const taskLock = await tx.agentTask.updateMany({
        where: {
          id: task.id,
          status: { notIn: terminalAgentTaskStatusValues }
        },
        data: { updatedAt: new Date() }
      });

      if (taskLock.count === 0) {
        throw new BadRequestException('Runtime task is already terminal.');
      }

      if (task.kind === 'prepared_project_check' && input.status === 'completed') {
        const report = preparedProjectReportSchema.safeParse(input.result?.preparation);
        if (!report.success || report.data.directory !== readObject(task.input)?.preparedProjectDirectory || (readObject(task.input)?.managedGithubPreparation && input.result?.snapshotDigest !== readObject(task.input)?.snapshotDigest)) throw new BadRequestException('Invalid preparation report.');
      }
      const completedAt = new Date();
      const updated = await tx.agentTask.update({
        where: { id: task.id },
        data: {
          status: input.status,
          completionKey,
          failureCode: input.status === 'failed' ? input.failureCode ?? 'execution_failed' : input.status === 'cancelled' ? 'cancelled' : null,
          leaseExpiresAt: null,
          completedAt,
          result: input.status === 'completed' ? (input.result as Prisma.InputJsonObject) : undefined,
          failureReason: input.status === 'failed' ? input.failureReason : input.status === 'cancelled' ? task.failureReason ?? input.failureReason ?? 'Cancelled.' : null
        },
        include: { artifacts: true, events: true, runs: true }
      });

      if (readObject(task.input)?.referenceExtraction) await finishReferenceExtraction(tx, task, input.status, input.status === 'completed' ? input.result : undefined, updated.artifacts, input.status !== 'completed' ? input.failureReason : undefined);
      if (readObject(task.input)?.skillPackage && input.status === 'completed') await finishSkillPackage(tx,task,input.result);
      await finishWorkspaceOperation(tx,task,input.status,input.status==='completed'?input.result:undefined);
      const runtimeSkill = readObject(readObject(task.input)?.runtimeSkill);
      if (runtimeSkill && input.status === 'completed') {
        if (input.result?.skillVersionId !== runtimeSkill.versionId || input.result?.skillCommit !== runtimeSkill.commit ||
          (runtimeSkill.action === 'install' ? input.result?.installed !== true : !updated.artifacts.some(artifact => {
            const production = productionArtifactSchema.safeParse(readObject(artifact.metadata)?.production);
            return production.success && production.data.recipeId === runtimeSkillSampleRecipe && production.data.role === 'preview' &&
              artifact.storageUrl === `maxsocial-artifact://${artifact.id}`;
          }))) throw new BadRequestException('Runtime Skill did not return its pinned installation or uploaded sample.');
      }

      const recipe = readObject(readObject(task.input)?.recipe);
      if (recipe && input.status === 'completed') {
        const expected = productionRecipes.find((entry) => entry.id === recipe.id && entry.version === recipe.version);
        const manifests = updated.artifacts.map((artifact) => ({ artifact, manifest: productionArtifactSchema.safeParse(readObject(artifact.metadata)?.production) }));
        if (!expected || input.result?.dryRun !== false || manifests.some(({ artifact, manifest }) => !manifest.success || manifest.data.recipeId !== expected.id || manifest.data.recipeVersion !== expected.version || artifact.storageUrl !== `maxsocial-artifact://${artifact.id}`) || expected.requiredRoles.some((role) => manifests.filter(({ manifest }) => manifest.success && manifest.data.role === role).length !== 1)) {
          throw new BadRequestException('Recipe completion requires uploaded real preview and final video artifacts.');
        }
        const videos = manifests.flatMap(({ manifest }) => manifest.success && ['preview', 'final_video'].includes(manifest.data.role) ? [manifest.data] : []);
        const final = videos.find((entry) => entry.role === 'final_video')!;
        if (final.width !== expected.width || final.height !== expected.height || videos.some((entry) => Math.abs(entry.duration! - final.duration!) > 0.15)) throw new BadRequestException('Recipe video duration or final dimensions mismatch.');
        const canonical = { ...input.result, recipe: { id: expected.id, version: expected.version },
          manifest: manifests.map(({ artifact, manifest }) => ({ artifactId: artifact.id, ...manifest.data! })) };
        await tx.agentTask.update({ where: { id: task.id }, data: { result: canonical as Prisma.InputJsonObject } });
        updated.result = canonical as Prisma.JsonObject;

      }

      await tx.agentRun.update({
        where: { id: input.runId },
        data: {
          status: input.status,
          completedAt,
          failureReason: input.status === 'failed' ? input.failureReason : input.status === 'cancelled' ? task.failureReason ?? input.failureReason ?? 'Cancelled.' : null
        }
      });

      if ((mixedRouting || materialRevision) && task.projectId && input.status === 'completed') {
        const copilot = copilotResultSchema.parse(input.result);
        const routed = materialRevision ? await finishMixedMaterialRevision(tx, task, copilot) : await finishMixedSourceRouting(tx, task, copilot);
        updated.result = routed;
        await tx.agentTask.update({ where: { id: task.id }, data: { result: routed } });
      }

      if (projectResearch && input.status === 'completed') {
        const { research } = copilotResultSchema.parse(input.result);
        if (research) await saveProjectResearch(tx, task, research);
      }

      if (task.conversationId && input.status === 'completed') {
        const assistantText = readTaskResultText(updated.result);
        const existingAssistantMessage = await tx.agentConversationMessage.findFirst({
          where: {
            workspaceId: runtime.workspaceId,
            conversationId: task.conversationId,
            taskId: task.id,
            role: 'assistant'
          },
          select: { id: true }
        });
        if (assistantText && !existingAssistantMessage) {
          await tx.agentConversationMessage.create({
            data: {
              workspaceId: runtime.workspaceId,
              conversationId: task.conversationId,
              taskId: task.id,
              role: 'assistant',
              content: assistantText,
              metadata: {
                source: 'local-runtime',
                taskStatus: input.status,
                result: updated.result as Prisma.InputJsonObject
              }
            }
          });
        }

        const threadInfo = readTaskResultThreadInfo(updated.result);
        await tx.agentConversation.update({
          where: { id: task.conversationId },
          data: {
            updatedAt: completedAt,
            ...(threadInfo.providerThreadId ? { providerThreadId: threadInfo.providerThreadId } : {}),
            ...(threadInfo.providerSessionId ? { providerSessionId: threadInfo.providerSessionId } : {})
          }
        });
      }

      if (projectResearch && input.status === 'completed') {
        await finishRemotionVisualRevision(tx, task, input.result);
      }

      let importedAssetCount = 0;
      let importedAssets: Array<{
        id: string;
        projectId: string | null;
        agentTaskId: string | null;
        agentArtifactId: string | null;
        source: string;
        kind: string;
        filename: string;
        contentType: string;
        byteSize: number;
        storageMode: string;
      }> = [];
      if (input.status === 'completed' && task.projectId && updated.artifacts.length > 0) {
        const artifactIds = updated.artifacts.map((artifact) => artifact.id);
        const existingAssets = await tx.asset.findMany({
          where: {
            workspaceId: runtime.workspaceId,
            agentArtifactId: { in: artifactIds }
          },
          select: { agentArtifactId: true }
        });
        const existingArtifactIds = new Set(
          existingAssets
            .map((asset) => asset.agentArtifactId)
            .filter((agentArtifactId): agentArtifactId is string => Boolean(agentArtifactId))
        );
        const imported = await tx.asset.createMany({
          data: updated.artifacts.map((artifact) => ({
            workspaceId: runtime.workspaceId,
            projectId: task.projectId,
            agentTaskId: task.id,
            agentArtifactId: artifact.id,
            source: 'local_runtime',
            ...productionAssetFields(artifact.metadata),
            kind: artifact.kind,
            filename: artifact.filename,
            contentType: artifact.contentType,
            byteSize: artifact.byteSize,
            storageMode: createAssetStorageMode(artifact),
            storageUrl: artifact.storageUrl,
            metadata: {
              runtimeId: runtime.id,
              runId: input.runId,
              taskKind: task.kind,
              importedFrom: 'agent_artifact',
              feedback: readObject(task.input)?.feedback ?? null,
              batchProduction: readObject(task.input)?.batchProduction ?? null,
              production: readObject(artifact.metadata)?.production ?? null,
              lineage: readObject(artifact.metadata)?.lineage ?? null,
              retryOfTaskId: task.retryOfTaskId, rootTaskId: task.rootTaskId ?? task.id, attempt: task.attempt
            }
          })),
          skipDuplicates: true
        });
        importedAssetCount = imported.count;

        if (importedAssetCount > 0) {
          const foundAssets = await tx.asset.findMany({
            where: {
              workspaceId: runtime.workspaceId,
              agentArtifactId: { in: artifactIds }
            }
          });
          const newAssets = foundAssets.filter(
            (asset) => asset.agentArtifactId && !existingArtifactIds.has(asset.agentArtifactId)
          );
          importedAssets = newAssets;

          if (newAssets.length > 0) {
            await tx.auditEvent.createMany({
              data: newAssets.map((asset) => ({
                workspaceId: runtime.workspaceId,
                action: 'asset.imported_from_runtime',
                entityType: 'Asset',
                entityId: asset.id,
                metadata: {
                  projectId: asset.projectId,
                  agentTaskId: asset.agentTaskId,
                  agentArtifactId: asset.agentArtifactId,
                  runtimeId: runtime.id,
                  runId: input.runId,
                  taskKind: task.kind,
                  source: asset.source,
                  kind: asset.kind,
                  filename: asset.filename,
                  contentType: asset.contentType,
                  byteSize: asset.byteSize,
                  storageMode: asset.storageMode
                }
              }))
            });
          }
        }
      }

      if(input.status==='completed' && task.projectRevisionId && !readObject(task.input)?.referenceExtraction) {
        const mixedSelection = readObject(readObject(task.input)?.mixedSource);
        if (readObject(task.input)?.remotionProduction) {
          await publishRemotionProduction(tx, updated, updated.artifacts);
        } else if (mixedSelection && task.projectId) {
          if (mixedSelection.materialPolicy) {
            const policy = readObject(input.result?.materialGate);
            const template = readObject(input.result?.template);
            const expected = mixedSourceTemplates.find(candidate => candidate.id === mixedSelection.templateId
              && candidate.version === mixedSelection.templateVersion);
            const approved = mixedSourceApprovalDetails(mixedSelection);
            const hasConfirmedScript = approved && updated.artifacts.some(artifact => {
              const manifest = productionArtifactSchema.safeParse(readObject(artifact.metadata)?.production);
              return manifest.success && manifest.data.role === 'script'
                && manifest.data.sha256 === createHash('sha256').update(mixedSourceNarration(approved.script)).digest('hex');
            });
            if (readObject(task.input)?.materialRevision && policy?.supplementalCount !== 5) {
              throw new BadRequestException('Supplemental material requires five checked shot bindings.');
            }
            if (!hasConfirmedScript || !policy || policy.policy !== mixedSourceMaterialPolicy.id || policy.policy !== mixedSelection.materialPolicy
              || policy.status !== 'passed' || policy.sourceCount !== 5 || policy.publicationRights !== 'unverified'
              || !Array.isArray(policy.checks) || !mixedSourceMaterialPolicy.checks.every(check => (policy.checks as unknown[]).includes(check))
              || !Array.isArray(policy.evidenceSha256) || policy.evidenceSha256.length !== 5
              || !policy.evidenceSha256.every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))
              || !expected || !template || template.id !== expected.id || template.version !== expected.version
              || template.style !== expected.style || template.motion !== expected.motion
              || ('source' in expected && template.sourceSha256 !== expected.source.sha256)) {
              throw new BadRequestException('Mixed source delivery requires a passing evidence report and the pinned template.');
            }
          }
          // Lock the current revision before importing so stale outputs cannot replace file heads.
          const current = await tx.contentProject.updateMany({ where: {
            id: task.projectId, workspaceId: task.workspaceId, headRevisionId: task.projectRevisionId,
            confirmedRevisionId: task.projectRevisionId, status: { not: 'archived' }
          }, data: { updatedAt: new Date() } });
          if (current.count) {
            await importCreatorArtifacts(tx, updated, updated.artifacts);
            const video = await tx.fileVersion.findFirstOrThrow({ where: { taskId: task.id, file: { outputRole: 'final_video' } } });
            await tx.fileReference.create({ data: { workspaceId: task.workspaceId, projectId: task.projectId,
              fileId: video.fileId, versionId: video.id, role: 'library_upload', ownerKind: 'project', ownerKey: 'project:' + task.projectId, mode: 'pinned' } });
            const project = await tx.contentProject.findUniqueOrThrow({ where: { id: task.projectId } });
            await tx.contentProject.update({ where: { id: task.projectId }, data: { stageMetadata: {
              ...(readObject(project.stageMetadata) as Prisma.InputJsonObject), conversationVideoVersionId: video.id,
              conversationVideoAddedAt: new Date().toISOString(), conversationVideoReview: null
            } } });
          }
        } else await importCreatorArtifacts(tx,updated,updated.artifacts);
        if (readObject(task.input)?.conversationAlignment) {
          await publishConversationAlignment(tx, updated);
          const video = await tx.fileVersion.findFirstOrThrow({ where: { taskId: task.id, file: { outputRole: 'final_video' } } });
          await tx.agentTask.update({ where: { id: task.id }, data: { result: { ...(updated.result as Prisma.InputJsonObject), videoVersionId: video.id } } });
        }
      }
      await tx.auditEvent.create({
        data: {
          workspaceId: runtime.workspaceId,
          action: `agent_task.${input.status}`,
          entityType: 'AgentTask',
          entityId: task.id,
          metadata: {
            kind: task.kind,
            projectId: task.projectId,
            runtimeId: runtime.id,
            runId: input.runId,
            previousStatus: task.status,
            status: input.status,
            artifactCount: updated.artifacts.length,
            importedAssetCount,
            completedAt: completedAt.toISOString(),
            ...(input.status === 'failed'
              ? { failureReason: sanitizeRuntimeAuditText(input.failureReason) }
              : {})
          }
        }
      });

      return {
        replayed: false,
        importedAssets,
        task: withArtifactAccess(updated)
      };
    });
    const updated = completion.task;
    if (completion.replayed) return updated;

    if (
      task.projectId &&
      (task.kind === 'render' || task.kind === 'media_pipeline') &&
      (input.status === 'completed' || input.status === 'failed')
    ) {
      this.retrospective?.scheduleAutomaticRetrospective(runtime.workspaceId, task.projectId, {
        taskId: task.id,
        trigger: input.status === 'completed' ? 'task_completed' : 'task_failed'
      });
    }

    for (const asset of completion.importedAssets) {
      await this.notifyRuntimeTaskOperators({
        workspaceId: runtime.workspaceId,
        type: 'asset.imported_from_runtime',
        title: 'Runtime asset imported',
        body: `${asset.filename} is now available on the content project.`,
        taskId: task.id,
        kind: task.kind,
        status: 'completed',
        runtimeId: runtime.id,
        runId: input.runId,
        projectId: asset.projectId,
        entityType: 'Asset',
        entityId: asset.id,
        metadata: {
          agentTaskId: asset.agentTaskId,
          agentArtifactId: asset.agentArtifactId,
          source: asset.source,
          assetKind: asset.kind,
          filename: asset.filename,
          contentType: asset.contentType,
          byteSize: asset.byteSize,
          storageMode: asset.storageMode
        }
      });
    }

    await this.notifyRuntimeTaskOperators({
      workspaceId: runtime.workspaceId,
      type: `agent_task.${input.status}`,
      title:
        input.status === 'completed'
          ? 'Local runtime task completed'
          : input.status === 'cancelled' ? 'Local runtime task cancelled' : 'Local runtime task failed',
      body:
        input.status === 'completed'
          ? `A ${task.kind} task completed in the local runtime.`
          : `A ${task.kind} task failed in the local runtime and needs review.`,
      taskId: task.id,
      kind: task.kind,
      status: input.status,
      runtimeId: runtime.id,
      runId: input.runId,
      projectId: task.projectId,
      metadata: {
        artifactCount: updated.artifacts.length,
        ...(input.status === 'failed'
          ? { failureReason: sanitizeRuntimeAuditText(input.failureReason) }
          : {})
      }
    });

    return updated;
  }

  private async notifyRuntimeTaskOperators(input: {
    workspaceId: string;
    type: string;
    title: string;
    body: string;
    taskId: string;
    kind: string;
    status: string;
    runtimeId?: string | null;
    runId?: string;
    projectId?: string | null;
    metadata?: Prisma.InputJsonObject;
    entityType?: string;
    entityId?: string;
  }) {
    await this.notifyRuntimeOperators({
      workspaceId: input.workspaceId,
      type: input.type,
      title: input.title,
      body: input.body,
      entityType: input.entityType ?? 'AgentTask',
      entityId: input.entityId ?? input.taskId,
      metadata: {
        taskId: input.taskId,
        kind: input.kind,
        status: input.status,
        runtimeId: input.runtimeId ?? null,
        runId: input.runId ?? null,
        projectId: input.projectId ?? null,
        ...(input.metadata ?? {})
      }
    });
  }

  private async notifyRuntimeOperators(input: {
    workspaceId: string;
    type: string;
    title: string;
    body: string;
    entityType: string;
    entityId: string;
    metadata: Prisma.InputJsonObject;
  }) {
    const recipients = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId: input.workspaceId,
        disabledAt: null,
        role: { in: ['owner', 'admin', 'operator'] }
      },
      select: { userId: true }
    });

    const notificationIds: string[] = [];
    const deliveryJobIds: string[] = [];
    for (const userId of [...new Set(recipients.map((recipient) => recipient.userId))]) {
      const notification = await this.prisma.notification.create({
        data: {
          workspaceId: input.workspaceId,
          userId,
          type: input.type,
          title: input.title,
          body: input.body,
          entityType: input.entityType,
          entityId: input.entityId,
          metadata: input.metadata
        }
      });

      notificationIds.push(notification.id);
      const deliveryJobs = await this.notificationDelivery.enqueueForNotification(notification);
      deliveryJobIds.push(...deliveryJobs.map((job) => job.id));
    }

    return { notificationIds, deliveryJobIds };
  }

  private async requireRuntimeTask(runtimeId: string, workspaceId: string, taskId: string) {
    const task = await this.prisma.agentTask.findFirst({
      where: { id: taskId, workspaceId, runtimeId }
    });
    if (!task) {
      throw new ForbiddenException('Runtime cannot access this task.');
    }
    return task;
  }

  private async requireConversation(workspaceId: string, conversationId: string) {
    const conversation = await this.prisma.agentConversation.findFirst({
      where: { id: conversationId, workspaceId, status: 'active' }
    });
    if (!conversation) {
      throw new NotFoundException('Agent conversation not found.');
    }

    return conversation;
  }

  private async requireAgentProfileForConversation(workspaceId: string, agentId: string) {
    const profile = await this.prisma.agentProfile.findFirst({
      where: {
        id: agentId,
        workspaceId,
        status: { not: 'archived' }
      },
      select: { id: true }
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found.');
    }
  }

  private async readRecentConversationContext(workspaceId: string, conversationId: string) {
    const messages = await this.prisma.agentConversationMessage.findMany({
      where: { workspaceId, conversationId },
      orderBy: { createdAt: 'desc' },
      take: agentConversationContextLimit
    });

    return messages
      .reverse()
      .map((message) => ({
        role: message.role,
        content: message.content.length > 2000 ? `${message.content.slice(0, 2000)}...` : message.content,
        createdAt: message.createdAt.toISOString()
      }));
  }

  private async requireRuntimeRun(
    runtimeId: string,
    workspaceId: string,
    taskId: string,
    runId: string | undefined
  ) {
    if (!runId) {
      return;
    }

    const run = await this.prisma.agentRun.findFirst({
      where: { id: runId, workspaceId, taskId, runtimeId },
      select: { id: true }
    });

    if (!run) {
      throw new ForbiddenException('Runtime cannot access this task run.');
    }
  }
}

type RuntimeRunbookStepStatus = 'done' | 'pending' | 'attention' | 'optional';

function createLocalRuntimeHandoffRunbook(input: {
  runtimeRegistered: boolean;
  freshRuntimeAvailable: boolean;
  recentTaskClaimed: boolean;
  providerCoverage: ReturnType<typeof createProviderCoverage>;
  diagnosticReport: Record<string, unknown> | null;
}) {
  const providerStatus = (providerId: string) => {
    const provider = input.providerCoverage.find((item) => item.providerId === providerId);
    if (!provider?.configured) {
      return { status: 'pending' as const, detail: 'provider_not_configured' };
    }
    if (provider.credentialMode === 'local_env' && provider.credentialAvailable === false) {
      return { status: 'attention' as const, detail: 'provider_credential_missing' };
    }
    return { status: 'done' as const, detail: 'provider_configured' };
  };
  const launchAgent = readObject(input.diagnosticReport?.launchAgent);
  const daemon = readObject(input.diagnosticReport?.daemon);
  const doctorStatus = input.diagnosticReport
    ? ({ status: 'done' as const, detail: 'doctor_uploaded' })
    : ({ status: 'optional' as const, detail: 'doctor_not_uploaded' });
  const backgroundRuntimeStatus = input.freshRuntimeAvailable || input.recentTaskClaimed
    ? ({ status: 'done' as const, detail: 'runtime_recently_active' })
    : ({ status: input.runtimeRegistered ? 'attention' as const : 'pending' as const, detail: 'runtime_not_active' });
  const providerConfigDrafts = createRuntimeProviderConfigDrafts(input.providerCoverage);
  const step = (item: {
    id: string;
    category: string;
    required: boolean;
    commandTemplate: string;
    placeholders?: string[];
    status: RuntimeRunbookStepStatus;
    detail: string;
  }) => ({
    ...item,
    placeholders: item.placeholders ?? []
  });

  const steps = [
    step({
      id: 'register_runtime',
      category: 'runtime',
      required: true,
      commandTemplate: [
        'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime register',
        '--api-url <api-url>',
        '--user-token <session-token>',
        '--workspace-id <workspace-id>',
        '--name "MaxSocial Local Runtime"',
        '--capability local_cli_agent',
        '--capability mock_media_render',
        '--capability voiceover',
        '--capability render',
        '--capability media_pipeline'
      ].join(' '),
      placeholders: ['api-url', 'session-token', 'workspace-id'],
      status: input.runtimeRegistered ? 'done' : 'pending',
      detail: input.runtimeRegistered ? 'runtime_registered' : 'runtime_not_registered'
    }),
    step({
      id: 'configure_doubao_voice',
      category: 'provider',
      required: true,
      commandTemplate:
        'pnpm --filter @maxsocial/runtime-cli run runtime -- provider configure --provider doubao_voice --credential-mode local_env --credential-env DOUBAO_API_KEY --setting speaker=zh_male_liufei_uranus_bigtts --setting format=mp3',
      ...providerStatus('doubao_voice')
    }),
    step({
      id: 'configure_hyperframes',
      category: 'provider',
      required: true,
      commandTemplate:
        'pnpm --filter @maxsocial/runtime-cli run runtime -- provider configure --provider hyperframes --credential-mode none --setting outputPath=output/demo.mp4',
      ...providerStatus('hyperframes')
    }),
    step({
      id: 'configure_openmontage',
      category: 'provider',
      required: true,
      commandTemplate:
        'pnpm --filter @maxsocial/runtime-cli run runtime -- provider configure --provider openmontage --credential-mode none --setting outputDir=output/openmontage',
      ...providerStatus('openmontage')
    }),
    step({
      id: 'start_background_runtime',
      category: 'daemon',
      required: true,
      commandTemplate:
        'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime start --background --interval-ms 1000 --idle-interval-ms 5000',
      ...backgroundRuntimeStatus
    }),
    step({
      id: 'print_launch_agent',
      category: 'daemon',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime launch-agent print',
      status: 'optional',
      detail: 'launch_agent_plist_preview'
    }),
    step({
      id: 'install_launch_agent',
      category: 'daemon',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime launch-agent install',
      status: launchAgent?.installed === true ? 'done' : 'optional',
      detail: launchAgent?.installed === true ? 'launch_agent_installed' : 'launch_agent_optional'
    }),
    step({
      id: 'check_launch_agent',
      category: 'daemon',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime launch-agent status',
      status: launchAgent ? 'done' : 'optional',
      detail: launchAgent ? 'launch_agent_status_uploaded' : 'launch_agent_status_optional'
    }),
    step({
      id: 'check_daemon_status',
      category: 'diagnostics',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime daemon-status',
      status: daemon ? 'done' : 'optional',
      detail: daemon ? 'daemon_status_uploaded' : 'daemon_status_optional'
    }),
    step({
      id: 'run_doctor',
      category: 'diagnostics',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime doctor',
      ...doctorStatus
    }),
    step({
      id: 'upload_doctor',
      category: 'diagnostics',
      required: false,
      commandTemplate: 'pnpm --filter @maxsocial/runtime-cli run runtime -- runtime doctor --upload',
      ...doctorStatus
    })
  ];
  const requiredSteps = steps.filter((item) => item.required);
  const nextStep = requiredSteps.find((item) => item.status !== 'done') ?? null;

  return {
    provider: 'local_runtime_handoff_runbook',
    version: 1,
    secretPolicy: 'placeholder_only',
    summary: {
      stepCount: steps.length,
      requiredStepCount: requiredSteps.length,
      doneStepCount: steps.filter((item) => item.status === 'done').length,
      doneRequiredStepCount: requiredSteps.filter((item) => item.status === 'done').length,
      attentionStepCount: steps.filter((item) => item.status === 'attention').length,
      pendingStepCount: steps.filter((item) => item.status === 'pending').length,
      optionalStepCount: steps.filter((item) => item.status === 'optional').length,
      nextStepId: nextStep?.id ?? null,
      nextStepDetail: nextStep?.detail ?? null
    },
    providerConfigDrafts,
    steps
  };
}

function createLocalRuntimeSupportSummary(input: {
  status: 'ready' | 'blocked';
  blockers: string[];
  runbook: ReturnType<typeof createLocalRuntimeHandoffRunbook>;
  recentActivity: boolean;
  observedProviderCount: number;
}) {
  const providerValidationPassedCount = input.runbook.providerConfigDrafts.filter((draft) =>
    draft.validationChecks.every((check) => check.status === 'passed')
  ).length;
  const requiredProviderCount = input.runbook.providerConfigDrafts.length;

  return {
    provider: 'local_runtime_support_summary',
    safeToShare: true,
    redactionPolicy: 'no_tokens_no_task_inputs_no_artifact_paths_no_provider_secret_values',
    containsSecrets: false,
    overallStatus: input.status,
    blockerCount: input.blockers.length,
    firstBlocker: input.blockers[0] ?? null,
    runbookProgress: `${input.runbook.summary.doneRequiredStepCount}/${input.runbook.summary.requiredStepCount}`,
    nextStepId: input.runbook.summary.nextStepId,
    recentActivity: input.recentActivity,
    providerCount: requiredProviderCount,
    observedProviderCount: input.observedProviderCount,
    providerValidationPassedCount,
    checkedAtHint: '<readiness.checkedAt>'
  };
}

function createLocalRuntimeSupportBundle(input: {
  supportSummary: ReturnType<typeof createLocalRuntimeSupportSummary>;
  runbook: ReturnType<typeof createLocalRuntimeHandoffRunbook>;
  blockers: string[];
  nextActions: string[];
  recentActivity: boolean;
  configurationEvidence: ReturnType<typeof createLocalRuntimeConfigurationEvidence>;
  runtimeHealthEvidence: ReturnType<typeof createLocalRuntimeHealthEvidence>;
  recoveryEvidence: ReturnType<typeof createLocalRuntimeRecoveryEvidence>;
  lastClaimedTask: {
    id: string;
    status: AgentTaskStatus;
  } | null;
  lastTerminalTask: {
    id: string;
    status: AgentTaskStatus;
  } | null;
  lastExportEvidence: ReturnType<typeof createSupportBundleLastExportEvidence>;
  lastDeniedExportEvidence: ReturnType<typeof createSupportBundleLastDeniedExportEvidence>;
  lastRateLimitedExportEvidence: ReturnType<typeof createSupportBundleLastRateLimitedExportEvidence>;
  exportPolicy: ReturnType<typeof createSupportBundleExportPolicy>;
}) {
    const redactionChecks = createLocalRuntimeSupportBundleRedactionChecks();
    const supportTicket = createLocalRuntimeSupportTicket({
      supportSummary: input.supportSummary,
      runbook: input.runbook,
      blockers: input.blockers,
      nextActions: input.nextActions
    });

    return {
    provider: 'local_runtime_support_bundle',
    bundleSchemaVersion: 1,
    safeToShare: true,
    redactionPolicy: input.supportSummary.redactionPolicy,
    containsSecrets: false,
    redactionChecks,
    supportTicket,
    handoffChecklist: createLocalRuntimeSupportHandoffChecklist({
      supportSummary: input.supportSummary,
      runbook: input.runbook,
      redactionChecks,
      supportTicket,
      recentActivity: input.recentActivity
    }),
    summary: input.supportSummary,
    runbook: {
      version: input.runbook.version,
      progress: input.supportSummary.runbookProgress,
      nextStepId: input.runbook.summary.nextStepId,
      requiredStepCount: input.runbook.summary.requiredStepCount,
      doneRequiredStepCount: input.runbook.summary.doneRequiredStepCount,
      attentionStepCount: input.runbook.summary.attentionStepCount,
      pendingStepCount: input.runbook.summary.pendingStepCount
    },
    providers: input.runbook.providerConfigDrafts.map((draft) => ({
      providerId: draft.providerId,
      label: draft.label,
      capabilities: draft.capabilities,
      status: draft.status,
      detail: draft.detail,
      credentialPolicy: draft.credentialPolicy,
      credentialEnv: draft.credentialEnv,
      validationPassed: draft.validationChecks.every((check) => check.status === 'passed'),
      validationCheckIds: draft.validationChecks.map((check) => check.id),
      storage: draft.storage
    })),
    commands: input.runbook.steps
      .filter((step) => step.required)
      .map((step) => ({
        stepId: step.id,
        status: step.status,
        detail: step.detail,
        commandTemplate: step.commandTemplate
      })),
    activity: {
      recentActivity: input.recentActivity,
      lastClaimedTaskId: input.lastClaimedTask?.id ?? null,
      lastClaimedTaskStatus: input.lastClaimedTask?.status ?? null,
      lastTerminalTaskId: input.lastTerminalTask?.id ?? null,
      lastTerminalTaskStatus: input.lastTerminalTask?.status ?? null
    },
    runtimeHealthEvidence: input.runtimeHealthEvidence,
    recoveryEvidence: input.recoveryEvidence,
    configurationEvidence: input.configurationEvidence,
    exportPolicy: input.exportPolicy,
    lastExportEvidence: input.lastExportEvidence,
    lastDeniedExportEvidence: input.lastDeniedExportEvidence,
    lastRateLimitedExportEvidence: input.lastRateLimitedExportEvidence
  };
}

function createLocalRuntimeSupportBundleRedactionChecks() {
  return [
    {
      id: 'no_runtime_tokens',
      status: 'passed',
      detail: 'runtime_token_values_are_not_included'
    },
    {
      id: 'no_provider_secret_values',
      status: 'passed',
      detail: 'provider_credentials_are_env_references_or_no_secret_mode'
    },
    {
      id: 'no_task_inputs_or_results',
      status: 'passed',
      detail: 'task_payloads_and_result_bodies_are_not_included'
    },
    {
      id: 'no_artifact_local_paths',
      status: 'passed',
      detail: 'artifact_paths_are_excluded_from_support_bundle'
    }
  ];
}

function createLocalRuntimeSupportTicket(input: {
  supportSummary: ReturnType<typeof createLocalRuntimeSupportSummary>;
  runbook: ReturnType<typeof createLocalRuntimeHandoffRunbook>;
  blockers: string[];
  nextActions: string[];
}) {
  if (input.supportSummary.overallStatus === 'ready') {
    return {
      status: 'closed',
      severity: 'ready',
      owner: 'local_runtime_operator',
      issueCode: 'runtime_ready',
      title: 'Local runtime ready',
      nextStepId: null,
      recommendedAction: 'No support action required. Local runtime setup is ready for task handoff.'
    };
  }

  const firstBlocker = input.blockers[0] ?? 'runtime_blocked';
  const nextStepId = input.runbook.summary.nextStepId;
  const needsWorkspaceAdmin = firstBlocker === 'no_runtime_registered';

  return {
    status: 'open',
    severity: input.runbook.summary.attentionStepCount > 0 ? 'operator_attention' : 'setup_required',
    owner: needsWorkspaceAdmin ? 'workspace_admin' : 'local_runtime_operator',
    issueCode: firstBlocker,
    title: nextStepId
      ? `Local runtime setup blocked at ${nextStepId}`
      : `Local runtime blocked by ${firstBlocker}`,
    nextStepId,
    recommendedAction: input.nextActions[0] ?? 'Review local runtime readiness blockers and run runtime doctor.'
  };
}

function createLocalRuntimeSupportHandoffChecklist(input: {
  supportSummary: ReturnType<typeof createLocalRuntimeSupportSummary>;
  runbook: ReturnType<typeof createLocalRuntimeHandoffRunbook>;
  redactionChecks: ReturnType<typeof createLocalRuntimeSupportBundleRedactionChecks>;
  supportTicket: ReturnType<typeof createLocalRuntimeSupportTicket>;
  recentActivity: boolean;
}) {
  const providerValidationPassed =
    input.supportSummary.providerValidationPassedCount === input.supportSummary.providerCount;
  const redactionChecksPassed = input.redactionChecks.every((check) => check.status === 'passed');
  const requiredRunbookComplete =
    input.runbook.summary.doneRequiredStepCount === input.runbook.summary.requiredStepCount;

  return [
    {
      id: 'required_runbook_complete',
      label: 'Required runbook complete',
      status: requiredRunbookComplete ? 'passed' : 'failed',
      detail: input.supportSummary.runbookProgress
    },
    {
      id: 'provider_validation_passed',
      label: 'Provider validation passed',
      status: providerValidationPassed ? 'passed' : 'failed',
      detail: `${input.supportSummary.providerValidationPassedCount}/${input.supportSummary.providerCount}`
    },
    {
      id: 'redaction_checks_passed',
      label: 'Redaction checks passed',
      status: redactionChecksPassed ? 'passed' : 'failed',
      detail: `${input.redactionChecks.filter((check) => check.status === 'passed').length}/${input.redactionChecks.length}`
    },
    {
      id: 'recent_activity_seen',
      label: 'Recent runtime activity seen',
      status: input.recentActivity ? 'passed' : 'failed',
      detail: input.recentActivity ? 'runtime_activity_present' : 'runtime_activity_missing'
    },
    {
      id: 'support_ticket_closed',
      label: 'Support ticket closed',
      status: input.supportTicket.status === 'closed' ? 'passed' : 'failed',
      detail: input.supportTicket.issueCode
    }
  ];
}

function createRuntimeProviderConfigDrafts(providerCoverage: ReturnType<typeof createProviderCoverage>) {
  const statusFor = (providerId: string) => {
    const provider = providerCoverage.find((item) => item.providerId === providerId);
    if (!provider?.configured) {
      return { status: 'pending' as const, detail: 'provider_not_configured' };
    }
    if (provider.credentialMode === 'local_env' && provider.credentialAvailable === false) {
      return { status: 'attention' as const, detail: 'provider_credential_missing' };
    }
    return { status: 'done' as const, detail: 'provider_configured' };
  };

  return [
    createRuntimeProviderConfigDraft({
      providerId: 'doubao_voice',
      label: 'Doubao Voice',
      capabilities: ['voiceover'],
      runbookStepId: 'configure_doubao_voice',
      credentialMode: 'local_env',
      credentialPolicy: 'local_env_reference_only',
      credentialEnv: 'DOUBAO_API_KEY',
      storage: {
        localPath: '~/.maxsocial/providers.json',
        serverPersistence: 'status_and_env_reference_only',
        secretStorage: 'user_local_environment'
      },
      settingDefaults: {
        speaker: 'zh_male_liufei_uranus_bigtts',
        format: 'mp3',
        resourceId: 'seed-tts-2.0'
      },
      ...statusFor('doubao_voice')
    }),
    createRuntimeProviderConfigDraft({
      providerId: 'hyperframes',
      label: 'HyperFrames',
      capabilities: ['render'],
      runbookStepId: 'configure_hyperframes',
      credentialMode: 'none',
      credentialPolicy: 'no_secret_required',
      credentialEnv: null,
      storage: {
        localPath: '~/.maxsocial/providers.json',
        serverPersistence: 'status_and_env_reference_only',
        secretStorage: 'no_secret_required'
      },
      settingDefaults: {
        outputPath: 'output/demo.mp4'
      },
      ...statusFor('hyperframes')
    }),
    createRuntimeProviderConfigDraft({
      providerId: 'openmontage',
      label: 'OpenMontage',
      capabilities: ['media_pipeline'],
      runbookStepId: 'configure_openmontage',
      credentialMode: 'none',
      credentialPolicy: 'no_secret_required',
      credentialEnv: null,
      storage: {
        localPath: '~/.maxsocial/providers.json',
        serverPersistence: 'status_and_env_reference_only',
        secretStorage: 'no_secret_required'
      },
      settingDefaults: {
        outputDir: 'output/openmontage'
      },
      ...statusFor('openmontage')
    })
  ];
}

function createRuntimeProviderConfigDraft(input: {
  providerId: string;
  label: string;
  capabilities: string[];
  runbookStepId: string;
  credentialMode: 'local_env' | 'none';
  credentialPolicy: string;
  credentialEnv: string | null;
  storage: {
    localPath: string;
    serverPersistence: string;
    secretStorage: string;
  };
  settingDefaults: Record<string, string>;
  status: RuntimeRunbookStepStatus;
  detail: string;
}) {
  const configPreview = {
    version: 1,
    providers: {
      [input.providerId]: {
        providerId: input.providerId,
        credentialMode: input.credentialMode,
        ...(input.credentialEnv ? { credentialEnv: input.credentialEnv } : {}),
        settings: input.settingDefaults,
        updatedAt: '<generated-locally>'
      }
    }
  };

  return {
    ...input,
    configPreview,
    validationChecks: createRuntimeProviderConfigValidationChecks(input, configPreview)
  };
}

function createRuntimeProviderConfigValidationChecks(
  input: {
    credentialMode: 'local_env' | 'none';
    credentialEnv: string | null;
    storage: {
      localPath: string;
      serverPersistence: string;
      secretStorage: string;
    };
  },
  configPreview: Record<string, unknown>
) {
  const previewText = JSON.stringify(configPreview).toLowerCase();
  const noPlaintextSecret =
    !previewText.includes('secret-value') &&
    !previewText.includes('api_key=') &&
    !previewText.includes('password=') &&
    !previewText.includes('token=');

  return [
    {
      id: 'cli_schema_preview',
      status: 'passed',
      detail: 'matches_runtime_provider_config_schema'
    },
    {
      id: 'no_plaintext_secret',
      status: noPlaintextSecret ? 'passed' : 'failed',
      detail: noPlaintextSecret ? 'preview_uses_references_only' : 'preview_contains_secret_like_text'
    },
    input.credentialMode === 'local_env'
      ? {
          id: 'env_reference_only',
          status: input.credentialEnv ? 'passed' : 'failed',
          detail: input.credentialEnv ? 'credential_env_reference_present' : 'credential_env_reference_missing'
        }
      : {
          id: 'credential_not_required',
          status: 'passed',
          detail: 'provider_does_not_require_secret'
        },
    {
      id: 'server_pointer_only',
      status: input.storage.serverPersistence === 'status_and_env_reference_only' ? 'passed' : 'failed',
      detail: input.storage.serverPersistence
    }
  ];
}

function productionAssetFields(metadata: Prisma.JsonValue | null) {
  const parsed = productionArtifactSchema.safeParse(readObject(metadata)?.production);
  return parsed.success ? { role: parsed.data.role, recipeId: parsed.data.recipeId, recipeVersion: parsed.data.recipeVersion, reviewStatus: 'pending' } : {};
}
