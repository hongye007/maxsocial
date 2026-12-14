import { randomBytes } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  CreateChannelInput,
  TelegramConnectPollInput,
  UpdateChannelInput,
  UpsertVirtualTeamInput
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { readFacebookConfig } from '../publishing/facebook-reels-api.js';
import { readYouTubeOAuthConfig } from '../publishing/youtube-api.js';
import { defaultRoleSkillDefinitions } from '../skills/default-role-skills.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import {
  getChannelProvider,
  listChannelProviderExecutionQueue,
  listChannelProviders
} from './channel-provider.registry.js';

type ChannelWithRelations = Prisma.ChannelGetPayload<{
  include: typeof channelInclude;
}>;

type VirtualTeamWithRoles = Prisma.VirtualTeamGetPayload<{
  include: typeof virtualTeamInclude;
}>;

const telegramBotTokenEnv = 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
const telegramBotUsernameEnv = 'MAXSOCIAL_TELEGRAM_BOT_USERNAME';
const telegramConnectTtlMinutes = 15;
const skillBindingCountInclude = {
  _count: {
    select: {
      roleBindings: true
    }
  }
} satisfies Prisma.SkillInclude;
const roleSkillInclude = {
  skills: {
    include: {
      skill: {
        include: skillBindingCountInclude
      }
    },
    orderBy: {
      createdAt: 'asc'
    }
  }
} satisfies Prisma.VirtualTeamRoleInclude;
const virtualTeamInclude = {
  roles: {
    include: roleSkillInclude
  }
} satisfies Prisma.VirtualTeamInclude;
const channelInclude = {
  credential: true,
  virtualTeam: {
    include: virtualTeamInclude
  }
} satisfies Prisma.ChannelInclude;

@Injectable()
export class ChannelService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  listProviders() {
    return listChannelProviders().map((provider) => {
      if (provider.id === 'youtube') return { ...provider, publishingOAuthConfigured: Boolean(readYouTubeOAuthConfig()) };
      if (provider.id === 'facebook_page') return { ...provider, publishingOAuthConfigured: Boolean(readFacebookConfig()) };
      return provider;
    });
  }

  listProviderExecutionQueue() {
    return listChannelProviderExecutionQueue();
  }

  async listChannels(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const channels = await this.prisma.channel.findMany({
      where: { workspaceId },
      include: channelInclude,
      orderBy: { createdAt: 'asc' }
    });

    return channels.map(toChannelResponse);
  }

  async createChannel(userId: string, input: CreateChannelInput) {
    await this.workspaceAccess.requireRole(userId, input.workspaceId, ['owner', 'admin', 'operator']);

    const provider = getChannelProvider(input.platform);
    const connectionMode = input.connectionMode ?? provider.connectionMode;
    const publishingMode = input.publishingMode ?? provider.publishingMode;
    const authStatus = connectionMode === 'manual' ? 'manual' : 'reconnect_required';

    const channel = await this.prisma.channel.create({
      data: {
        workspaceId: input.workspaceId,
        platform: input.platform,
        accountName: input.accountName.trim(),
        accountHandle: input.accountHandle?.trim() || null,
        connectionMode,
        publishingMode,
        authStatus,
        capabilities: provider.capabilities,
        settings: input.settings as Prisma.InputJsonObject | undefined,
        credential:
          connectionMode === 'manual'
            ? undefined
            : {
                create: {
                  status: 'not_connected',
                  redactedLabel: null
                }
              }
      },
      include: channelInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: input.workspaceId,
        actorUserId: userId,
        action: 'channel.created',
        entityType: 'Channel',
        entityId: channel.id,
        metadata: { platform: input.platform, connectionMode, publishingMode }
      }
    });

    return toChannelResponse(channel);
  }

  async updateChannel(userId: string, workspaceId: string, channelId: string, input: UpdateChannelInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const existing = await this.requireChannel(workspaceId, channelId);
    const credentialMetadataChanged =
      input.credentialSecretStatus !== undefined || input.credentialSecretLabel !== undefined;

    if (credentialMetadataChanged && existing.connectionMode === 'manual') {
      throw new BadRequestException('Manual channels do not store provider credential metadata.');
    }

    const channel = await this.prisma.channel.update({
      where: { id: channelId },
      data: {
        accountName: input.accountName?.trim(),
        accountHandle:
          input.accountHandle === undefined ? undefined : input.accountHandle?.trim() || null,
        authStatus: input.authStatus,
        settings:
          input.settings === undefined
            ? undefined
            : input.settings === null
              ? Prisma.JsonNull
              : (input.settings as Prisma.InputJsonObject),
        credential: credentialMetadataChanged
          ? {
              upsert: {
                create: {
                  status: input.credentialSecretStatus === 'configured' ? 'configured' : 'not_connected',
                  redactedLabel:
                    input.credentialSecretStatus === 'not_configured'
                      ? null
                      : input.credentialSecretLabel?.trim() || null,
                  secretStatus: input.credentialSecretStatus ?? 'not_configured',
                  secretLabel:
                    input.credentialSecretStatus === 'not_configured'
                      ? null
                      : input.credentialSecretLabel === undefined
                        ? null
                        : input.credentialSecretLabel?.trim() || null,
                  secretLastUpdatedAt: new Date(),
                  metadata: {
                    plaintextStored: false,
                    configuredBy: userId
                  }
                },
                update: {
                  status:
                    input.credentialSecretStatus === 'not_configured'
                      ? 'not_connected'
                      : input.credentialSecretStatus === 'configured'
                        ? 'configured'
                        : undefined,
                  redactedLabel:
                    input.credentialSecretStatus === 'not_configured'
                      ? null
                      : input.credentialSecretLabel === undefined
                        ? undefined
                        : input.credentialSecretLabel?.trim() || null,
                  secretStatus: input.credentialSecretStatus,
                  secretLabel:
                    input.credentialSecretStatus === 'not_configured'
                      ? null
                      : input.credentialSecretLabel === undefined
                        ? undefined
                        : input.credentialSecretLabel?.trim() || null,
                  secretLastUpdatedAt: new Date(),
                  metadata: {
                    plaintextStored: false,
                    updatedBy: userId
                  }
                }
              }
            }
          : undefined
      },
      include: channelInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'channel.updated',
        entityType: 'Channel',
        entityId: channel.id,
        metadata: {
          credentialMetadataChanged,
          credentialSecretStatusChanged: input.credentialSecretStatus !== undefined,
          credentialSecretLabelChanged: input.credentialSecretLabel !== undefined
        }
      }
    });

    return toChannelResponse(channel);
  }

  async startTelegramConnect(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const word = createTelegramConnectWord();
    const botUsername = getTelegramBotUsername();
    const expiresAt = new Date(Date.now() + telegramConnectTtlMinutes * 60 * 1000);

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'telegram_connect.started',
        entityType: 'Channel',
        entityId: null,
        metadata: {
          platform: 'telegram',
          mode: 'bot_command',
          connectWord: word,
          expiresAt: expiresAt.toISOString(),
          credentialReference: telegramBotTokenEnv,
          plaintextStored: false
        }
      }
    });

    return {
      provider: 'telegram_connect',
      status: 'started',
      mode: 'bot_command',
      botUsername,
      command: `/connect ${word}`,
      word,
      expiresAt: expiresAt.toISOString(),
      credentialReference: telegramBotTokenEnv,
      instructions: [
        `Add @${botUsername} to the target Telegram group or channel.`,
        `Send /connect ${word} in that Telegram destination.`,
        'Return to MaxSocial and poll the connection until the destination is detected.'
      ],
      plaintextCredentialIncluded: false,
      ttlMinutes: telegramConnectTtlMinutes
    };
  }

  async pollTelegramConnect(userId: string, workspaceId: string, input: TelegramConnectPollInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const botUsername = getTelegramBotUsername();
    const token = process.env[telegramBotTokenEnv];
    const baseResponse = {
      provider: 'telegram_connect',
      mode: 'bot_command',
      botUsername,
      command: `/connect ${input.word}`,
      credentialReference: telegramBotTokenEnv,
      plaintextCredentialIncluded: false
    };
    const commandStarted = await this.hasActiveTelegramConnect(workspaceId, input.word);

    if (!commandStarted) {
      throw new BadRequestException('Telegram connect command must be generated in this workspace and still be active before polling.');
    }

    if (!token) {
      return {
        ...baseResponse,
        status: 'blocked',
        result: 'credential_env_missing',
        credentialEnvAvailable: false,
        message: `${telegramBotTokenEnv} is not available to the API process.`,
        channel: null
      };
    }

    const updates = await requestTelegramUpdates(token, input.lastUpdateId);
    if (!updates.ok) {
      return {
        ...baseResponse,
        status: 'blocked',
        result: updates.mode,
        credentialEnvAvailable: true,
        message: updates.message,
        lastUpdateId: updates.lastUpdateId ?? input.lastUpdateId ?? null,
        channel: null
      };
    }

    const match = findTelegramConnectMatch(updates.updates, input.word);
    if (!match) {
      return {
        ...baseResponse,
        status: 'pending',
        result: 'connect_message_not_found',
        credentialEnvAvailable: true,
        message: 'No matching Telegram /connect command was found yet.',
        lastUpdateId: updates.lastUpdateId ?? input.lastUpdateId ?? null,
        channel: null
      };
    }

    const existingChannels = await this.prisma.channel.findMany({
      where: { workspaceId, platform: 'telegram' },
      include: channelInclude
    });
    const existing = existingChannels.find(
      (channel) => getSettingsString(channel.settings, 'telegramChatId') === match.chatId
    );
    const provider = getChannelProvider('telegram');
    const settings = {
      ...(isRecord(existing?.settings) ? existing?.settings : {}),
      telegramChatId: match.chatId,
      telegramBotTokenEnv,
      publishingAdapterDryRun: false,
      publishingAdapterMode: 'real_send',
      telegramConnectMode: 'bot_command',
      telegramConnectWord: input.word
    };

    const channel = existing
      ? await this.prisma.channel.update({
          where: { id: existing.id },
          data: {
            accountName: match.title || existing.accountName,
            accountHandle: match.username ? `@${match.username}` : existing.accountHandle,
            authStatus: 'connected',
            connectionMode: 'api_key',
            publishingMode: 'automatic',
            settings: settings as Prisma.InputJsonObject,
            credential: {
              upsert: {
                create: {
                  status: 'configured',
                  secretStatus: 'configured',
                  secretLabel: `${telegramBotTokenEnv}:configured`,
                  redactedLabel: `${telegramBotTokenEnv}:configured`,
                  secretLastUpdatedAt: new Date(),
                  metadata: {
                    plaintextStored: false,
                    connectMode: 'bot_command'
                  }
                },
                update: {
                  status: 'configured',
                  secretStatus: 'configured',
                  secretLabel: `${telegramBotTokenEnv}:configured`,
                  redactedLabel: `${telegramBotTokenEnv}:configured`,
                  secretLastUpdatedAt: new Date(),
                  metadata: {
                    plaintextStored: false,
                    connectMode: 'bot_command',
                    updatedBy: userId
                  }
                }
              }
            }
          },
          include: {
            credential: true,
            virtualTeam: { include: virtualTeamInclude }
          }
        })
      : await this.prisma.channel.create({
          data: {
            workspaceId,
            platform: 'telegram',
            accountName: match.title || `Telegram ${match.chatId}`,
            accountHandle: match.username ? `@${match.username}` : null,
            connectionMode: 'api_key',
            publishingMode: 'automatic',
            authStatus: 'connected',
            capabilities: provider.capabilities,
            settings: settings as Prisma.InputJsonObject,
            credential: {
              create: {
                status: 'configured',
                secretStatus: 'configured',
                secretLabel: `${telegramBotTokenEnv}:configured`,
                redactedLabel: `${telegramBotTokenEnv}:configured`,
                secretLastUpdatedAt: new Date(),
                metadata: {
                  plaintextStored: false,
                  connectMode: 'bot_command'
                }
              }
            }
          },
          include: {
            credential: true,
            virtualTeam: { include: virtualTeamInclude }
          }
        });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: existing ? 'telegram_connect.updated_channel' : 'telegram_connect.created_channel',
        entityType: 'Channel',
        entityId: channel.id,
        metadata: {
          platform: 'telegram',
          mode: 'bot_command',
          chatId: match.chatId,
          chatType: match.chatType,
          credentialReference: telegramBotTokenEnv,
          plaintextStored: false
        }
      }
    });

    return {
      ...baseResponse,
      status: 'connected',
      result: existing ? 'channel_updated' : 'channel_created',
      credentialEnvAvailable: true,
      lastUpdateId: updates.lastUpdateId ?? input.lastUpdateId ?? null,
      chat: {
        id: match.chatId,
        title: match.title,
        type: match.chatType,
        username: match.username
      },
      channel: toChannelResponse(channel)
    };
  }

  async refreshChannelCredential(userId: string, workspaceId: string, channelId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const existing = await this.requireChannel(workspaceId, channelId);

    if (existing.connectionMode === 'manual') {
      throw new BadRequestException('Manual channels do not use token refresh.');
    }

    const now = new Date();
    const credential = existing.credential;
    const canRefresh =
      existing.authStatus === 'connected' &&
      credential?.secretStatus === 'configured' &&
      credential.status !== 'not_connected';
    const refreshStatus = canRefresh ? 'succeeded' : 'failed';
    const refreshMessage = canRefresh
      ? 'Local token refresh boundary succeeded. Real provider refresh remains behind the adapter rollout.'
      : 'Token refresh requires connected channel status and configured redacted credential metadata.';

    const channel = await this.prisma.channel.update({
      where: { id: channelId },
      data: {
        authStatus: canRefresh ? 'connected' : 'reconnect_required',
        credential: {
          upsert: {
            create: {
              status: 'not_connected',
              secretStatus: 'not_configured',
              lastRefreshStatus: refreshStatus,
              lastRefreshAttemptAt: now,
              lastRefreshMessage: refreshMessage,
              metadata: {
                plaintextStored: false,
                refreshMode: 'local_boundary'
              }
            },
            update: {
              status: canRefresh ? 'configured' : 'refresh_failed',
              lastRefreshStatus: refreshStatus,
              lastRefreshAttemptAt: now,
              lastRefreshMessage: refreshMessage,
              metadata: {
                plaintextStored: false,
                refreshMode: 'local_boundary',
                refreshedBy: userId
              }
            }
          }
        }
      },
      include: channelInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'channel_credential.refresh_attempted',
        entityType: 'ChannelCredential',
        entityId: channel.credential?.id ?? null,
        metadata: {
          channelId,
          refreshStatus,
          secretStatus: channel.credential?.secretStatus,
          plaintextStored: false
        }
      }
    });

    return {
      provider: 'channel_token_refresh_boundary',
      status: refreshStatus,
      message: refreshMessage,
      channel: toChannelResponse(channel)
    };
  }

  async testChannelApi(userId: string, workspaceId: string, channelId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const existing = await this.requireChannel(workspaceId, channelId);
    const now = new Date();
    const provider = getChannelProvider(existing.platform);
    const testPlan = createChannelApiTestPlan(existing);

    if (existing.connectionMode === 'manual') {
      throw new BadRequestException('Manual channels use publish packages and do not have a provider API test.');
    }

    const result = testPlan.supported
      ? await runSupportedChannelApiTest(testPlan)
      : {
          status: 'failed' as const,
          mode: 'not_wired',
          message: `${provider.name} provider API test is not wired yet. Use publishing preflight and dry-run delivery for this adapter stage.`,
          checks: [
            {
              key: 'provider_registered',
              label: `${provider.name} provider is registered`,
              passed: true
            },
            {
              key: 'provider_test_wired',
              label: 'Provider-specific API test is wired',
              passed: false
            }
          ]
        };

    const channel = await this.prisma.channel.update({
      where: { id: channelId },
      data: {
        authStatus: result.status === 'succeeded' ? 'connected' : existing.authStatus,
        credential: {
          upsert: {
            create: {
              status: result.status === 'succeeded' ? 'configured' : 'refresh_failed',
              secretStatus: existing.credential?.secretStatus ?? 'not_configured',
              lastRefreshStatus: result.status,
              lastRefreshAttemptAt: now,
              lastRefreshMessage: result.message,
              metadata: {
                plaintextStored: false,
                testMode: result.mode
              }
            },
            update: {
              status: result.status === 'succeeded' ? 'configured' : 'refresh_failed',
              lastRefreshStatus: result.status,
              lastRefreshAttemptAt: now,
              lastRefreshMessage: result.message,
              metadata: {
                plaintextStored: false,
                testMode: result.mode,
                testedBy: userId
              }
            }
          }
        }
      },
      include: channelInclude
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'channel_api.test_attempted',
        entityType: 'Channel',
        entityId: channel.id,
        metadata: {
          platform: channel.platform,
          adapter: provider.adapter.id,
          status: result.status,
          mode: result.mode,
          credentialReference: testPlan.credentialReference,
          plaintextStored: false,
          checks: result.checks.map((check) => ({
            key: check.key,
            passed: check.passed
          }))
        }
      }
    });

    return {
      provider: 'channel_api_test',
      status: result.status,
      mode: result.mode,
      message: result.message,
      checks: result.checks,
      channel: toChannelResponse(channel)
    };
  }

  async getChannel(userId: string, workspaceId: string, channelId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    const channel = await this.requireChannel(workspaceId, channelId);
    return toChannelResponse(channel);
  }

  async upsertVirtualTeam(
    userId: string,
    workspaceId: string,
    channelId: string,
    input: UpsertVirtualTeamInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    if (new Set(input.roles.map((role) => role.role)).size !== input.roles.length) {
      throw new BadRequestException('A team can only have one role of each kind.');
    }
    await this.requireChannel(workspaceId, channelId);

    const existing = await this.prisma.virtualTeam.findUnique({
      where: { channelId }
    });

    const virtualTeam = await this.prisma.$transaction(async (tx) => {
      if (existing) {
        const previousRoles = await tx.virtualTeamRole.findMany({
          where: { virtualTeamId: existing.id },
          select: { id: true, role: true }
        });
        await tx.virtualTeam.update({
          where: { id: existing.id },
          data: {
            name: input.name.trim(),
            description: input.description?.trim(),
            styleGuide: input.styleGuide?.trim()
          }
        });
        const newRoleIds: string[] = [];
        for (const role of input.roles) {
          const fields = { name: role.name.trim(), instructions: role.instructions.trim(), enabled: role.enabled };
          const savedRole = await tx.virtualTeamRole.upsert({
            where: { virtualTeamId_role: { virtualTeamId: existing.id, role: role.role } },
            create: { virtualTeamId: existing.id, role: role.role, ...fields },
            update: fields
          });
          if (!previousRoles.some((item) => item.id === savedRole.id)) newRoleIds.push(savedRole.id);
        }
        await tx.virtualTeamRole.deleteMany({
          where: { virtualTeamId: existing.id, role: { notIn: input.roles.map((role) => role.role) } }
        });
        if (newRoleIds.length) await this.ensureDefaultRoleSkillBindings(tx, workspaceId, existing.id, newRoleIds);

        return tx.virtualTeam.findUniqueOrThrow({
          where: { id: existing.id },
          include: virtualTeamInclude
        });
      }

      const created = await tx.virtualTeam.create({
        data: {
          workspaceId,
          channelId,
          name: input.name.trim(),
          description: input.description?.trim(),
          styleGuide: input.styleGuide?.trim(),
          roles: {
            create: input.roles.map((role) => ({
              role: role.role,
              name: role.name.trim(),
              instructions: role.instructions.trim(),
              enabled: role.enabled
            }))
          }
        },
        include: virtualTeamInclude
      });

      await this.ensureDefaultRoleSkillBindings(tx, workspaceId, created.id);

      return tx.virtualTeam.findUniqueOrThrow({
        where: { id: created.id },
        include: virtualTeamInclude
      });
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: existing ? 'virtual_team.updated' : 'virtual_team.created',
        entityType: 'VirtualTeam',
        entityId: virtualTeam.id,
        metadata: { channelId }
      }
    });

    return toVirtualTeamResponse(virtualTeam);
  }

  private async ensureDefaultRoleSkillBindings(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    virtualTeamId: string,
    roleIds?: string[]
  ) {
    const roles = await tx.virtualTeamRole.findMany({
      where: { virtualTeamId, ...(roleIds ? { id: { in: roleIds } } : {}) },
      select: { id: true, role: true }
    });

    for (const role of roles) {
      const definition = defaultRoleSkillDefinitions[role.role];
      if (!definition) {
        continue;
      }

      const skill = await tx.skill.upsert({
        where: {
          workspaceId_slug: {
            workspaceId,
            slug: definition.slug
          }
        },
        update: {},
        create: {
          workspaceId,
          name: definition.name,
          slug: definition.slug,
          description: definition.description,
          content: definition.content,
          source: 'workspace',
          tags: definition.tags,
          metadata: definition.metadata
        },
        select: { id: true }
      });

      await tx.virtualTeamRoleSkill.upsert({
        where: {
          virtualTeamRoleId_skillId: {
            virtualTeamRoleId: role.id,
            skillId: skill.id
          }
        },
        update: {},
        create: {
          virtualTeamRoleId: role.id,
          skillId: skill.id
        }
      });
    }
  }

  private async hasActiveTelegramConnect(workspaceId: string, word: string) {
    const starts = await this.prisma.auditEvent.findMany({
      where: {
        workspaceId,
        action: 'telegram_connect.started',
        createdAt: {
          gte: new Date(Date.now() - telegramConnectTtlMinutes * 60 * 1000)
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 50
    });

    return starts.some((event) => isRecord(event.metadata) && getRecordString(event.metadata, 'connectWord') === word);
  }

  private async requireChannel(workspaceId: string, channelId: string) {
    const channel = await this.prisma.channel.findFirst({
      where: { id: channelId, workspaceId },
      include: channelInclude
    });

    if (!channel) {
      throw new NotFoundException('Channel not found.');
    }

    return channel;
  }
}

type ChannelApiTestCheck = {
  key: string;
  label: string;
  passed: boolean;
};

type ChannelApiTestPlan =
  | {
      supported: true;
      platform: 'telegram' | 'slack' | 'discord';
      credentialReference: string | null;
      credentialReady: boolean;
      rolloutGateEnv: string;
      rolloutGateEnabled: boolean;
      rolloutGateRequiredForTest: boolean;
      destination: string | null;
      channelName: string;
    }
  | {
      supported: false;
      platform: string;
      credentialReference: string | null;
      credentialReady: boolean;
      channelName: string;
    };

type ChannelApiTestResult = {
  status: 'succeeded' | 'failed';
  mode: string;
  message: string;
  checks: ChannelApiTestCheck[];
};

function createChannelApiTestPlan(channel: ChannelWithRelations): ChannelApiTestPlan {
  const platform = channel.platform;
  const credentialReference = getProviderCredentialReference(platform, channel.settings);
  const credentialReady = channel.credential?.secretStatus === 'configured';

  if (platform === 'telegram') {
    return {
      supported: true,
      platform,
      credentialReference,
      credentialReady,
      rolloutGateEnv: 'MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED',
      rolloutGateEnabled: process.env.MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED === 'true',
      rolloutGateRequiredForTest: false,
      destination: getTelegramDestination(channel),
      channelName: channel.accountName
    };
  }

  if (platform === 'slack') {
    return {
      supported: true,
      platform,
      credentialReference,
      credentialReady,
      rolloutGateEnv: 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED',
      rolloutGateEnabled: process.env.MAXSOCIAL_SLACK_REAL_SEND_ENABLED === 'true',
      rolloutGateRequiredForTest: true,
      destination: getSettingsString(channel.settings, 'slackChannelId') ?? channel.accountHandle,
      channelName: channel.accountName
    };
  }

  if (platform === 'discord') {
    return {
      supported: true,
      platform,
      credentialReference,
      credentialReady,
      rolloutGateEnv: 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED',
      rolloutGateEnabled: process.env.MAXSOCIAL_DISCORD_REAL_SEND_ENABLED === 'true',
      rolloutGateRequiredForTest: false,
      destination: getSettingsString(channel.settings, 'discordChannelId') ?? channel.accountHandle,
      channelName: channel.accountName
    };
  }

  return {
    supported: false,
    platform,
    credentialReference,
    credentialReady,
    channelName: channel.accountName
  };
}

async function runSupportedChannelApiTest(plan: Extract<ChannelApiTestPlan, { supported: true }>) {
  const checks = createBaseChannelApiTestChecks(plan);

  if (
    !plan.credentialReady ||
    !plan.credentialReference ||
    (plan.rolloutGateRequiredForTest && !plan.rolloutGateEnabled)
  ) {
    return {
      status: 'failed' as const,
      mode: 'configuration_blocked',
      message: createBlockedChannelApiTestMessage(plan),
      checks
    };
  }

  const secretValue = process.env[plan.credentialReference];
  checks.push({
    key: 'credential_env_available',
    label: `${plan.credentialReference} is available to the API process`,
    passed: Boolean(secretValue)
  });

  if (!secretValue) {
    return {
      status: 'failed' as const,
      mode: 'credential_env_missing',
      message: `${plan.channelName} API test requires ${plan.credentialReference} in the API process environment.`,
      checks
    };
  }

  if (plan.platform === 'telegram') {
    if (!plan.destination) {
      checks.push({
        key: 'destination_configured',
        label: 'Telegram chat id or account handle is configured',
        passed: false
      });

      return {
        status: 'failed' as const,
        mode: 'destination_missing',
        message: 'Telegram API test requires account handle or telegramChatId.',
        checks
      };
    }

    checks.push({
      key: 'destination_configured',
      label: 'Telegram chat id or account handle is configured',
      passed: true
    });

    return testTelegramBotApi(secretValue, plan.destination, checks);
  }

  if (plan.platform === 'slack') {
    return testSlackWebhook(secretValue, plan, checks);
  }

  return testDiscordWebhook(secretValue, checks);
}

function createBaseChannelApiTestChecks(plan: Extract<ChannelApiTestPlan, { supported: true }>): ChannelApiTestCheck[] {
  return [
    {
      key: 'provider_test_wired',
      label: `${plan.platform} provider API test is wired`,
      passed: true
    },
    {
      key: 'credential_metadata_configured',
      label: 'Redacted credential posture is configured',
      passed: plan.credentialReady
    },
    {
      key: 'credential_reference_configured',
      label: 'Credential env reference is configured on channel settings',
      passed: Boolean(plan.credentialReference)
    },
    {
      key: 'rollout_gate_enabled',
      label: plan.rolloutGateRequiredForTest
        ? `${plan.rolloutGateEnv} is enabled`
        : `${plan.rolloutGateEnv} is not required for read-only API test`,
      passed: plan.rolloutGateRequiredForTest ? plan.rolloutGateEnabled : true
    }
  ];
}

function createBlockedChannelApiTestMessage(plan: Extract<ChannelApiTestPlan, { supported: true }>) {
  if (!plan.credentialReady) {
    return `${plan.channelName} API test requires configured redacted credential metadata.`;
  }

  if (!plan.credentialReference) {
    return `${plan.channelName} API test requires a provider credential env reference in channel settings.`;
  }

  return `${plan.channelName} API test is wired but blocked by ${plan.rolloutGateEnv}.`;
}

function createTelegramConnectWord() {
  return randomBytes(4).toString('hex');
}

function getTelegramBotUsername() {
  return process.env[telegramBotUsernameEnv]?.trim().replace(/^@/, '') || 'MaxSocialBot';
}

async function requestTelegramUpdates(token: string, lastUpdateId?: number) {
  const offset = typeof lastUpdateId === 'number' ? lastUpdateId + 1 : undefined;
  const result = await requestProviderUrl(`https://api.telegram.org/bot${token}/getUpdates`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...(offset === undefined ? {} : { offset }),
      allowed_updates: ['message', 'channel_post']
    })
  });

  if (!result.ok) {
    return {
      ok: false as const,
      mode: 'telegram_get_updates_failed',
      message: result.message,
      lastUpdateId
    };
  }

  const body = parseProviderJson(result.text);
  if (body?.ok !== true || !Array.isArray(body.result)) {
    return {
      ok: false as const,
      mode: 'telegram_get_updates_failed',
      message: getProviderDescription(body) ?? 'Telegram Bot API getUpdates did not return ok=true.',
      lastUpdateId
    };
  }

  const updates = body.result.filter(isRecord);
  const latestUpdateId = updates.reduce<number | undefined>((latest, update) => {
    const updateId = getRecordNumber(update, 'update_id');
    return updateId === null ? latest : Math.max(latest ?? updateId, updateId);
  }, lastUpdateId);

  return {
    ok: true as const,
    updates,
    lastUpdateId: latestUpdateId
  };
}

function findTelegramConnectMatch(updates: Record<string, unknown>[], word: string) {
  const expectedText = `/connect ${word}`;

  for (const update of updates) {
    const message = getRecordObject(update, 'message') ?? getRecordObject(update, 'channel_post');
    const text = message ? getRecordString(message, 'text') : null;
    const chat = message ? getRecordObject(message, 'chat') : null;
    const chatId = chat ? getRecordNumber(chat, 'id') : null;

    if (text !== expectedText || chatId === null || !chat) {
      continue;
    }

    return {
      chatId: String(chatId),
      title: getRecordString(chat, 'title') ?? getRecordString(chat, 'first_name') ?? `Telegram ${chatId}`,
      username: getRecordString(chat, 'username'),
      chatType: getRecordString(chat, 'type')
    };
  }

  return null;
}

async function testTelegramBotApi(
  token: string,
  chatId: string,
  checks: ChannelApiTestCheck[]
): Promise<ChannelApiTestResult> {
  const botResult = await requestTelegramApi(token, 'getMe');
  checks.push({
    key: 'telegram_bot_valid',
    label: 'Telegram Bot API accepted getMe',
    passed: botResult.ok
  });

  if (!botResult.ok) {
    return {
      status: 'failed',
      mode: 'telegram_get_me_failed',
      message: botResult.message,
      checks
    };
  }

  const chatResult = await requestTelegramApi(token, 'getChat', { chat_id: chatId });
  checks.push({
    key: 'telegram_chat_accessible',
    label: 'Telegram Bot API accepted getChat for the configured destination',
    passed: chatResult.ok
  });

  if (!chatResult.ok) {
    return {
      status: 'failed',
      mode: 'telegram_get_chat_failed',
      message: chatResult.message,
      checks
    };
  }

  return {
    status: 'succeeded',
    mode: 'telegram_bot_api',
    message: 'Telegram Bot API test succeeded for bot credential and configured chat.',
    checks
  };
}

async function testSlackWebhook(
  webhookUrl: string,
  plan: Extract<ChannelApiTestPlan, { supported: true }>,
  checks: ChannelApiTestCheck[]
): Promise<ChannelApiTestResult> {
  const result = await requestIncomingWebhook(webhookUrl, {
    text: `MaxSocial channel test for ${plan.channelName}.`
  });
  checks.push({
    key: 'slack_webhook_accepted',
    label: 'Slack incoming webhook accepted the test message',
    passed: result.ok
  });

  return {
    status: result.ok ? 'succeeded' : 'failed',
    mode: result.ok ? 'slack_incoming_webhook' : 'slack_webhook_failed',
    message: result.ok
      ? 'Slack incoming webhook test message was accepted.'
      : result.message,
    checks
  };
}

async function testDiscordWebhook(
  webhookUrl: string,
  checks: ChannelApiTestCheck[]
): Promise<ChannelApiTestResult> {
  const result = await requestProviderUrl(webhookUrl, { method: 'GET' });
  checks.push({
    key: 'discord_webhook_readable',
    label: 'Discord webhook endpoint returned webhook metadata',
    passed: result.ok
  });

  return {
    status: result.ok ? 'succeeded' : 'failed',
    mode: result.ok ? 'discord_webhook_metadata' : 'discord_webhook_failed',
    message: result.ok
      ? 'Discord webhook API test succeeded without sending a message.'
      : result.message,
    checks
  };
}

async function requestTelegramApi(token: string, method: 'getMe' | 'getChat', payload?: Record<string, unknown>) {
  const result = await requestProviderUrl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload ?? {})
  });

  if (!result.ok) {
    return result;
  }

  const body = parseProviderJson(result.text);
  if (body?.ok !== true) {
    return {
      ok: false as const,
      statusCode: result.statusCode,
      message: getProviderDescription(body) ?? `Telegram Bot API ${method} did not return ok=true.`
    };
  }

  return {
    ok: true as const,
    statusCode: result.statusCode,
    text: result.text
  };
}

async function requestIncomingWebhook(webhookUrl: string, payload: Record<string, unknown>) {
  const result = await requestProviderUrl(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!result.ok) {
    return result;
  }

  return result.text.trim() === 'ok' || result.statusCode === 204 || result.statusCode === 200
    ? result
    : {
        ok: false as const,
        statusCode: result.statusCode,
        message: result.text.trim() || 'Incoming webhook did not return an accepted response.'
      };
}

async function requestProviderUrl(
  url: string,
  init: Pick<RequestInit, 'body' | 'headers' | 'method'>
): Promise<
  | { ok: true; statusCode: number; text: string }
  | { ok: false; statusCode?: number; message: string }
> {
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(10_000)
    });
    const text = await response.text();

    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status,
        message: text.trim() || `Provider returned HTTP ${response.status}.`
      };
    }

    return {
      ok: true,
      statusCode: response.status,
      text
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Provider request failed before a response was received.'
    };
  }
}

function getProviderCredentialReference(platform: string, settings: Prisma.JsonValue | null) {
  if (platform === 'telegram') {
    return getSettingsString(settings, 'telegramBotTokenEnv') ?? 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
  }

  if (platform === 'slack') {
    return getSettingsString(settings, 'slackWebhookUrlEnv');
  }

  if (platform === 'discord') {
    return getSettingsString(settings, 'discordWebhookUrlEnv');
  }

  return getSettingsString(settings, 'oauthCredentialEnv') ?? getSettingsString(settings, `${platform}ApiKeyEnv`);
}

function getTelegramDestination(channel: ChannelWithRelations) {
  const accountHandle = channel.accountHandle?.trim();
  return accountHandle || getSettingsString(channel.settings, 'telegramChatId');
}

function getSettingsString(settings: Prisma.JsonValue | null, key: string) {
  if (!isRecord(settings)) {
    return null;
  }

  const value = settings[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseProviderJson(text: string) {
  if (!text) {
    return null;
  }

  try {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getRecordObject(value: Record<string, unknown>, key: string) {
  const next = value[key];
  return isRecord(next) ? next : null;
}

function getRecordString(value: Record<string, unknown>, key: string) {
  const next = value[key];
  return typeof next === 'string' && next.trim() ? next.trim() : null;
}

function getRecordNumber(value: Record<string, unknown>, key: string) {
  const next = value[key];
  return typeof next === 'number' ? next : null;
}

function getProviderDescription(body: Record<string, unknown> | null) {
  return typeof body?.description === 'string' ? body.description : null;
}

function toChannelResponse(channel: ChannelWithRelations) {
  const provider = getChannelProvider(channel.platform);

  return {
    id: channel.id,
    workspaceId: channel.workspaceId,
    platform: channel.platform,
    accountName: channel.accountName,
    accountHandle: channel.accountHandle,
    connectionMode: channel.connectionMode,
    authStatus: channel.authStatus,
    publishingMode: channel.publishingMode,
    adapter: provider.adapter,
    capabilities: channel.capabilities,
    settings: channel.settings,
    credential: channel.credential
      ? {
          status: channel.credential.status,
          redactedLabel: channel.credential.redactedLabel,
          expiresAt: channel.credential.expiresAt,
          secretStatus: channel.credential.secretStatus,
          secretLabel: channel.credential.secretLabel,
          secretLastUpdatedAt: channel.credential.secretLastUpdatedAt,
          lastRefreshStatus: channel.credential.lastRefreshStatus,
          lastRefreshAttemptAt: channel.credential.lastRefreshAttemptAt,
          lastRefreshMessage: channel.credential.lastRefreshMessage
        }
      : null,
    virtualTeam: channel.virtualTeam ? toVirtualTeamResponse(channel.virtualTeam) : null,
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt
  };
}

function toVirtualTeamResponse(virtualTeam: VirtualTeamWithRoles) {
  return {
    id: virtualTeam.id,
    workspaceId: virtualTeam.workspaceId,
    channelId: virtualTeam.channelId,
    name: virtualTeam.name,
    description: virtualTeam.description,
    styleGuide: virtualTeam.styleGuide,
    roles: [...virtualTeam.roles]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((role) => ({
        id: role.id,
        virtualTeamId: role.virtualTeamId,
        role: role.role,
        name: role.name,
        instructions: role.instructions,
        enabled: role.enabled,
        skills: role.skills.map((binding) => toSkillSummaryResponse(binding.skill)),
        createdAt: role.createdAt,
        updatedAt: role.updatedAt
      })),
    createdAt: virtualTeam.createdAt,
    updatedAt: virtualTeam.updatedAt
  };
}

function toSkillSummaryResponse(
  skill: Prisma.SkillGetPayload<{
    include: typeof skillBindingCountInclude;
  }>
) {
  return {
    id: skill.id,
    workspaceId: skill.workspaceId,
    name: skill.name,
    slug: skill.slug,
    description: skill.description,
    source: skill.source,
    tags: skill.tags,
    metadata: skill.metadata,
    roleBindingCount: skill._count.roleBindings,
    createdAt: skill.createdAt,
    updatedAt: skill.updatedAt
  };
}
