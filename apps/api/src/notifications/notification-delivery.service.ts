import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type {
  ProcessNotificationDeliveriesInput,
  RecordNotificationDeliveryProviderEventInput,
  UpdateNotificationDeliveryProviderInput
} from '@maxsocial/shared';
import net from 'node:net';
import tls from 'node:tls';

import { PrismaService } from '../prisma.service.js';
import { SystemSettingsService } from '../system-settings/system-settings.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

type NotificationRouteCategory = 'critical' | 'success' | 'failure' | 'review';
type NotificationDeliveryChannel = 'email' | 'weekly_digest';
type NotificationDeliveryProviderStatus = 'ready' | 'disabled' | 'misconfigured';

type NotificationForDelivery = {
  id: string;
  workspaceId: string;
  userId: string | null;
  type: string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
};

type DeliveryJobForProvider = {
  id: string;
  channel: NotificationDeliveryChannel;
  eventType: string;
  provider: string;
  attempts: number;
  metadata: Prisma.JsonValue | null;
  user?: {
    email: string;
    name: string;
  } | null;
};

type NotificationDeliveryProvider = {
  id: string;
  name: string;
  status: NotificationDeliveryProviderStatus;
  channels: NotificationDeliveryChannel[];
  externalDelivery: boolean;
  digestWorker: boolean;
  description: string;
  enabled: boolean;
  dryRun: boolean;
  secretStatus: 'not_configured' | 'configured' | 'rotation_required';
  secretLabel: string | null;
  secretLastUpdatedAt: Date | null;
  fromEmail: string | null;
  replyToEmail: string | null;
  lastTestStatus: 'pending' | 'delivered' | 'skipped' | 'failed' | null;
  lastTestAt: Date | null;
  lastTestMessage: string | null;
};

type NotificationDeliveryProviderResult = {
  status: 'delivered' | 'skipped' | 'failed';
  message: string;
  metadata: Prisma.InputJsonObject;
};

type NotificationProviderResponseCategory =
  | 'not_attempted'
  | 'noop_delivered'
  | 'dry_run_delivered'
  | 'provider_delivered'
  | 'provider_bounced'
  | 'provider_complained'
  | 'provider_deferred'
  | 'rollout_disabled'
  | 'misconfigured'
  | 'validation'
  | 'provider_error'
  | 'provider_unavailable';

type NotificationProviderResponseObservation = {
  category: NotificationProviderResponseCategory;
  retryable: boolean;
  message?: string;
  errorCode?: string;
  statusCode?: number;
  retryAfterSeconds?: number;
};

type NotificationProviderEventRecord = {
  eventType: RecordNotificationDeliveryProviderEventInput['eventType'];
  providerEventId?: string;
  occurredAt: string;
  receivedAt: string;
  message?: string;
  statusCode?: number;
  errorCode?: string;
  retryAfterSeconds?: number;
};

type SmtpDeliveryEnv = {
  realSendEnabled: boolean;
  host: string | null;
  port: number;
  secure: boolean;
  username: string | null;
  password: string | null;
};

type NotificationDeliveryProviderSettingRecord = {
  id: string;
  enabled: boolean;
  dryRun: boolean;
  secretStatus: 'not_configured' | 'configured' | 'rotation_required';
  secretLabel: string | null;
  secretLastUpdatedAt: Date | null;
  fromEmail: string | null;
  replyToEmail: string | null;
  lastTestStatus: 'pending' | 'delivered' | 'skipped' | 'failed' | null;
  lastTestAt: Date | null;
  lastTestMessage: string | null;
};

@Injectable()
export class NotificationDeliveryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SystemSettingsService) private readonly systemSettings: SystemSettingsService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async enqueueForNotification(notification: NotificationForDelivery) {
    if (!notification.userId) {
      return [];
    }

    const preference = await this.ensureNotificationPreference(notification.userId, notification.workspaceId);
    const rule = getNotificationRouteRule(notification.type);
    const provider = await this.getActiveEmailProvider(notification.workspaceId);
    const jobs: Prisma.NotificationDeliveryJobCreateManyInput[] = [];

    const smtpRecipientAllowed = await this.shouldRouteSmtpRecipient(
      notification.workspaceId,
      provider,
      preference.userId
    );

    if (this.shouldRouteEmail(preference, rule.category) && !preference.emailSuppressedAt && smtpRecipientAllowed) {
      jobs.push({
        workspaceId: notification.workspaceId,
        userId: notification.userId,
        notificationId: notification.id,
        channel: 'email',
        eventType: notification.type,
        category: rule.category,
        provider: provider.id,
        idempotencyKey: `email:${notification.id}:${notification.userId}`,
        metadata: createDeliveryMetadata(notification, 'email', provider) as Prisma.InputJsonObject
      });
    }

    if (jobs.length === 0) {
      return [];
    }

    await this.prisma.notificationDeliveryJob.createMany({
      data: jobs,
      skipDuplicates: true
    });

    return this.prisma.notificationDeliveryJob.findMany({
      where: {
        workspaceId: notification.workspaceId,
        notificationId: notification.id,
        userId: notification.userId
      },
      orderBy: { createdAt: 'asc' }
    });
  }

  async listDeliveryJobs(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    return this.prisma.notificationDeliveryJob.findMany({
      where: { workspaceId },
      include: {
        notification: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 50
    });
  }

  async listDeliveryProviders(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);
    return this.listWorkspaceDeliveryProviders(workspaceId);
  }

  async getDeliveryDiagnostics(userId: string, workspaceId: string, deliveryId: string) {
    await this.workspaceAccess.requireMembership(userId, workspaceId);

    const delivery = await this.prisma.notificationDeliveryJob.findFirst({
      where: {
        id: deliveryId,
        workspaceId
      },
      include: {
        notification: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true
          }
        }
      }
    });

    if (!delivery) {
      throw new NotFoundException('Notification delivery job not found.');
    }

    const providers = await this.listWorkspaceDeliveryProviders(workspaceId);
    const provider = providers.find((item) => item.id === delivery.provider) ?? defaultNotificationDeliveryProvider;
    const providerResponse = getNotificationProviderResponse(delivery.metadata);
    const checks = createNotificationDeliveryDiagnosticsChecks(delivery, provider);

    return {
      provider: 'notification_delivery_diagnostics',
      delivery,
      providerState: {
        id: provider.id,
        name: provider.name,
        status: provider.status,
        enabled: provider.enabled,
        dryRun: provider.dryRun,
        externalDelivery: provider.externalDelivery,
        digestWorker: provider.digestWorker,
        secretStatus: provider.secretStatus,
        fromEmailConfigured: Boolean(provider.fromEmail)
      },
      providerResponse,
      providerEvents: getNotificationProviderEvents(delivery.metadata),
      checks,
      recommendedActions: createNotificationDeliveryRecommendedActions(delivery, provider, providerResponse),
      timeline: createNotificationDeliveryTimeline(delivery)
    };
  }

  async retryDelivery(userId: string, workspaceId: string, deliveryId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const existing = await this.prisma.notificationDeliveryJob.findFirst({
      where: {
        id: deliveryId,
        workspaceId
      }
    });

    if (!existing) {
      throw new NotFoundException('Notification delivery job not found.');
    }

    if (!['failed', 'skipped'].includes(existing.status)) {
      throw new BadRequestException('Only failed or skipped notification deliveries can be retried.');
    }

    const retry = await this.prisma.notificationDeliveryJob.create({
      data: {
        workspaceId,
        userId: existing.userId,
        notificationId: existing.notificationId,
        channel: existing.channel,
        eventType: existing.eventType,
        category: existing.category,
        provider: existing.provider,
        idempotencyKey: `retry:${existing.id}:${Date.now()}`,
        scheduledFor: new Date(),
        metadata: mergeMetadata(existing.metadata, {
          retryOfProviderResponse: getNotificationProviderResponse(existing.metadata),
          providerResponse: observeNotificationProviderResponse('not_attempted', false, {
            message: 'Retry delivery has not been processed yet.'
          }),
          retryOfDeliveryId: existing.id,
          retryOfStatus: existing.status,
          retryCreatedBy: userId,
          retryCreatedAt: new Date().toISOString()
        })
      },
      include: {
        notification: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true
          }
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_delivery.retry_created',
        entityType: 'NotificationDeliveryJob',
        entityId: retry.id,
        metadata: {
          originalDeliveryId: existing.id,
          originalStatus: existing.status,
          provider: existing.provider,
          channel: existing.channel
        }
      }
    });

    return {
      provider: 'notification_delivery_retry',
      original: existing,
      retry
    };
  }

  async recordProviderEvent(
    userId: string,
    workspaceId: string,
    deliveryId: string,
    input: RecordNotificationDeliveryProviderEventInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const delivery = await this.prisma.notificationDeliveryJob.findFirst({
      where: {
        id: deliveryId,
        workspaceId
      }
    });

    if (!delivery) {
      throw new NotFoundException('Notification delivery job not found.');
    }

    if (delivery.provider !== smtpNotificationDeliveryProvider.id) {
      throw new BadRequestException('Provider events are currently supported for SMTP deliveries.');
    }

    const providerEvent = createNotificationProviderEvent(input);
    const providerResponse = createProviderResponseFromEvent(providerEvent);
    const nextStatus = getDeliveryStatusFromProviderEvent(providerEvent.eventType, delivery.status);
    const suppression = shouldSuppressEmailForProviderEvent(providerEvent)
      ? await this.suppressEmailForProviderEvent(workspaceId, delivery.userId, delivery.id, providerEvent)
      : null;
    const nextMetadata = mergeMetadata(delivery.metadata, {
      providerEvents: [...getNotificationProviderEvents(delivery.metadata), providerEvent],
      providerEventCount: getNotificationProviderEvents(delivery.metadata).length + 1,
      providerEventLastReceivedAt: providerEvent.receivedAt,
      emailSuppressionApplied: Boolean(suppression),
      providerResponse
    });
    const updatedDelivery = await this.prisma.notificationDeliveryJob.update({
      where: { id: delivery.id },
      data: {
        status: nextStatus,
        lastError:
          nextStatus === 'failed'
            ? providerEvent.message ?? `SMTP provider reported ${providerEvent.eventType}.`
            : delivery.lastError,
        metadata: nextMetadata
      },
      include: {
        notification: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true
          }
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_delivery.provider_event_recorded',
        entityType: 'NotificationDeliveryJob',
        entityId: delivery.id,
        metadata: {
          provider: delivery.provider,
          eventType: providerEvent.eventType,
          providerEventId: providerEvent.providerEventId,
          status: updatedDelivery.status,
          emailSuppressionApplied: Boolean(suppression),
          providerResponse
        }
      }
    });

    return {
      provider: 'notification_delivery_provider_event',
      providerEvent,
      suppression,
      delivery: updatedDelivery
    };
  }

  async getSmtpRealDeliveryReadiness(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    const setting = await this.prisma.notificationDeliveryProviderSetting.findUnique({
      where: {
        workspaceId_provider: {
          workspaceId,
          provider: smtpNotificationDeliveryProvider.id
        }
      }
    });
    const provider = this.toSmtpProvider(setting);
    const env = readSmtpDeliveryEnv();
    const schedulerMonitor = await this.getDeliverySchedulerMonitor(workspaceId);
    const checks = [
      {
        key: 'smtp_provider_enabled',
        label: 'SMTP provider routing is enabled for this workspace.',
        passed: provider.enabled
      },
      {
        key: 'smtp_provider_ready',
        label: 'SMTP provider has configured redacted secret posture and from email.',
        passed: smtpProviderReady(provider)
      },
      {
        key: 'smtp_dry_run_disabled',
        label: 'SMTP provider dry-run is disabled for a reviewed live-send test.',
        passed: !provider.dryRun
      },
      {
        key: 'smtp_rollout_gate_enabled',
        label: 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED is enabled.',
        passed: env.realSendEnabled
      },
      {
        key: 'smtp_host_configured',
        label: 'MAXSOCIAL_SMTP_HOST is configured in the runtime environment.',
        passed: Boolean(env.host)
      },
      {
        key: 'smtp_username_configured',
        label: 'MAXSOCIAL_SMTP_USERNAME is configured in the runtime environment.',
        passed: Boolean(env.username)
      },
      {
        key: 'smtp_password_configured',
        label: 'MAXSOCIAL_SMTP_PASSWORD is configured in the runtime environment.',
        passed: Boolean(env.password)
      },
      {
        key: 'delivery_scheduler_recent',
        label: 'Notification delivery scheduler has processed this workspace recently.',
        passed: schedulerMonitor.recent
      }
    ];
    const blockers = checks.filter((check) => !check.passed).map((check) => check.label);
    const status = !provider.enabled
      ? 'disabled'
      : provider.dryRun
        ? 'dry_run'
        : blockers.length === 0
          ? 'ready'
          : 'blocked';

    return {
      provider: 'notification_smtp_real_delivery_readiness',
      status,
      summary: {
        realSendReady: status === 'ready',
        blockerCount: blockers.length,
        rolloutGateEnabled: env.realSendEnabled,
        dryRun: provider.dryRun,
        providerReady: smtpProviderReady(provider)
      },
      scheduler: schedulerMonitor,
      smtp: {
        providerId: provider.id,
        providerName: provider.name,
        adapter: 'smtp_email',
        enabled: provider.enabled,
        dryRun: provider.dryRun,
        status: provider.status,
        secretStatus: provider.secretStatus,
        secretLabel: provider.secretLabel,
        fromEmail: provider.fromEmail,
        replyToEmail: provider.replyToEmail,
        rolloutGateEnv: 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED',
        rolloutGateEnabled: env.realSendEnabled,
        env: {
          hostEnv: 'MAXSOCIAL_SMTP_HOST',
          hostConfigured: Boolean(env.host),
          portEnv: 'MAXSOCIAL_SMTP_PORT',
          port: env.port,
          secureEnv: 'MAXSOCIAL_SMTP_SECURE',
          secure: env.secure,
          usernameEnv: 'MAXSOCIAL_SMTP_USERNAME',
          usernameConfigured: Boolean(env.username),
          passwordEnv: 'MAXSOCIAL_SMTP_PASSWORD',
          passwordConfigured: Boolean(env.password),
          heloNameEnv: 'MAXSOCIAL_SMTP_HELO_NAME'
        },
        checks,
        blockers,
        runbook: [
          'Keep dry-run enabled until queue routing, provider test, and scheduler processing are green.',
          'Store SMTP host, username, and password in runtime environment variables only.',
          'Disable dry-run for one controlled workspace test and enable MAXSOCIAL_SMTP_REAL_SEND_ENABLED=true.',
          'Process a single queued email delivery, inspect delivery metadata, then disable the gate if any provider error appears.'
        ]
      }
    };
  }

  async updateDeliveryProvider(
    userId: string,
    workspaceId: string,
    providerId: string,
    input: UpdateNotificationDeliveryProviderInput
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    if (providerId !== smtpNotificationDeliveryProvider.id) {
      throw new BadRequestException('Only SMTP delivery provider settings can be updated.');
    }

    const setting = await this.prisma.notificationDeliveryProviderSetting.upsert({
      where: {
        workspaceId_provider: {
          workspaceId,
          provider: providerId
        }
      },
      create: {
        workspaceId,
        provider: providerId,
        enabled: input.enabled ?? false,
        dryRun: input.dryRun ?? true,
        secretStatus: input.secretStatus ?? 'not_configured',
        secretLabel: input.secretStatus === 'not_configured' ? null : input.secretLabel?.trim() || null,
        secretLastUpdatedAt:
          input.secretStatus === undefined ? null : new Date(),
        fromEmail: input.fromEmail?.trim() || null,
        replyToEmail: input.replyToEmail?.trim() || null,
        metadata: {
          plaintextStored: false,
          configuredBy: userId
        }
      },
      update: {
        enabled: input.enabled,
        dryRun: input.dryRun,
        secretStatus: input.secretStatus,
        secretLabel:
          input.secretStatus === 'not_configured'
            ? null
            : input.secretLabel === undefined
              ? undefined
              : input.secretLabel?.trim() || null,
        secretLastUpdatedAt: input.secretStatus === undefined ? undefined : new Date(),
        fromEmail: input.fromEmail === undefined ? undefined : input.fromEmail?.trim() || null,
        replyToEmail: input.replyToEmail === undefined ? undefined : input.replyToEmail?.trim() || null,
        metadata: {
          plaintextStored: false,
          updatedBy: userId
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_delivery_provider.updated',
        entityType: 'NotificationDeliveryProviderSetting',
        entityId: setting.id,
        metadata: {
          provider: providerId,
          enabled: setting.enabled,
          dryRun: setting.dryRun,
          secretStatus: setting.secretStatus,
          plaintextStored: false
        }
      }
    });

    return this.toSmtpProvider(setting);
  }

  async testDeliveryProvider(userId: string, workspaceId: string, providerId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);

    if (providerId !== smtpNotificationDeliveryProvider.id) {
      throw new BadRequestException('Only SMTP delivery provider test is supported.');
    }

    const setting = await this.ensureSmtpProviderSetting(workspaceId);
    const provider = this.toSmtpProvider(setting);
    const testResult = testSmtpProvider(provider);
    const testedAt = new Date();

    const updated = await this.prisma.notificationDeliveryProviderSetting.update({
      where: { id: setting.id },
      data: {
        lastTestStatus: testResult.status,
        lastTestAt: testedAt,
        lastTestMessage: testResult.message,
        metadata: {
          plaintextStored: false,
          testMode: provider.dryRun ? 'dry_run' : 'configured_boundary',
          testedBy: userId
        }
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_delivery_provider.tested',
        entityType: 'NotificationDeliveryProviderSetting',
        entityId: updated.id,
        metadata: {
          provider: providerId,
          status: testResult.status,
          dryRun: updated.dryRun,
          plaintextStored: false
        }
      }
    });

    return {
      provider: 'notification_delivery_provider_test',
      status: testResult.status,
      message: testResult.message,
      deliveryProvider: this.toSmtpProvider(updated)
    };
  }

  async processDeliveryQueue(
    userId: string,
    workspaceId: string,
    input: ProcessNotificationDeliveriesInput = { trigger: 'manual_api' }
  ) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin', 'operator']);
    const digestRun = await this.enqueueDigestJobs(workspaceId);
    const providerSettings = await this.listWorkspaceDeliveryProviders(workspaceId);

    const pendingJobs = await this.prisma.notificationDeliveryJob.findMany({
      where: {
        workspaceId,
        status: 'pending',
        scheduledFor: { lte: new Date() }
      },
      include: {
        user: {
          select: {
            email: true,
            name: true
          }
        }
      },
      orderBy: { scheduledFor: 'asc' },
      take: 50
    });

    const processedAt = new Date();
    const processedJobs: Array<
      Prisma.NotificationDeliveryJobGetPayload<Prisma.NotificationDeliveryJobDefaultArgs>
    > = [];

    for (const job of pendingJobs) {
      const provider = getNotificationDeliveryProvider(job.provider, job.channel, providerSettings);
      const result = await this.deliverWithPolicy(workspaceId, provider.metadata, provider.deliver, job);
      const processedJob = await this.prisma.notificationDeliveryJob.update({
        where: { id: job.id },
        data: {
          status: result.status,
          attempts: { increment: 1 },
          processedAt,
          lastError: result.status === 'failed' ? result.message : null,
          metadata: mergeMetadata(job.metadata, {
            ...result.metadata,
            provider: provider.metadata.id,
            providerName: provider.metadata.name,
            externalDelivery: provider.metadata.externalDelivery,
            processedBy: userId,
            processedAt: processedAt.toISOString()
          })
        }
      });
      processedJobs.push(processedJob);
    }
    const resultSummary = {
      delivered: processedJobs.filter((job) => job.status === 'delivered').length,
      skipped: processedJobs.filter((job) => job.status === 'skipped').length,
      failed: processedJobs.filter((job) => job.status === 'failed').length
    };

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'notification_delivery.processed',
        entityType: 'NotificationDeliveryJob',
        metadata: {
          provider: processedJobs[0]?.provider ?? defaultNotificationDeliveryProvider.id,
          enqueuedDigestJobs: digestRun.jobs.length,
          processedJobs: processedJobs.length,
          resultSummary,
          trigger: input.trigger,
          worker: input.worker ?? null,
          tick: input.tick ?? null,
          workerStartedAt: input.startedAt ?? null,
          digest: {
            candidateUsers: digestRun.candidateUsers,
            notificationCount: digestRun.notificationCount,
            windowStart: digestRun.windowStart,
            windowEnd: digestRun.windowEnd
          }
        }
      }
    });

    return {
      provider: processedJobs[0]?.provider ?? defaultNotificationDeliveryProvider.id,
      providers: providerSettings,
      enqueuedDigestJobs: digestRun.jobs.length,
      processedJobs: processedJobs.length,
      resultSummary,
      trigger: input.trigger,
      worker: input.worker ?? null,
      tick: input.tick ?? null,
      digest: {
        candidateUsers: digestRun.candidateUsers,
        notificationCount: digestRun.notificationCount,
        windowStart: digestRun.windowStart,
        windowEnd: digestRun.windowEnd
      },
      jobs: processedJobs
    };
  }

  private async enqueueDigestJobs(workspaceId: string) {
    const windowStart = oneWeekAgo();
    const windowEnd = new Date();
    const preferences = await this.prisma.notificationPreference.findMany({
      where: { workspaceId, weeklyDigest: true, emailSuppressedAt: null },
      include: { user: true }
    });
    const provider = await this.getActiveEmailProvider(workspaceId);

    const jobs: Prisma.NotificationDeliveryJobCreateManyInput[] = [];
    let notificationCount = 0;

    for (const preference of preferences) {
      const notifications = await this.prisma.notification.findMany({
        where: {
          workspaceId,
          userId: preference.userId,
          createdAt: {
            gte: windowStart,
            lte: windowEnd
          }
        },
        orderBy: { createdAt: 'desc' },
        take: 20
      });

      if (notifications.length === 0) {
        continue;
      }

      const smtpRecipientAllowed = await this.isSmtpRecipientAllowedForProvider(workspaceId, provider, preference.user.email);
      if (!smtpRecipientAllowed) {
        continue;
      }

      const digestDate = new Date().toISOString().slice(0, 10);
      notificationCount += notifications.length;
      jobs.push({
        workspaceId,
        userId: preference.userId,
        channel: 'weekly_digest',
        eventType: 'notification.digest.weekly',
        category: 'review',
        provider: provider.id,
        idempotencyKey: `weekly_digest:${workspaceId}:${preference.userId}:${digestDate}`,
        metadata: {
          notificationCount: notifications.length,
          notificationIds: notifications.map((notification) => notification.id),
          notificationSummaries: notifications.map((notification) => ({
            id: notification.id,
            type: notification.type,
            title: notification.title,
            createdAt: notification.createdAt.toISOString()
          })),
          digestDate,
          digestWindowStart: windowStart.toISOString(),
          digestWindowEnd: windowEnd.toISOString(),
          subject: `MaxSocial weekly digest: ${notifications.length} update(s)`,
          previewText: notifications
            .slice(0, 3)
            .map((notification) => notification.title)
            .join(' / '),
          provider: provider.id,
          providerMode: provider.id,
          externalDelivery: provider.externalDelivery,
          dryRun: provider.dryRun
        }
      });
    }

    if (jobs.length === 0) {
      return {
        candidateUsers: preferences.length,
        notificationCount,
        windowStart: windowStart.toISOString(),
        windowEnd: windowEnd.toISOString(),
        jobs: []
      };
    }

    await this.prisma.notificationDeliveryJob.createMany({
      data: jobs,
      skipDuplicates: true
    });

    const persistedJobs = await this.prisma.notificationDeliveryJob.findMany({
      where: {
        workspaceId,
        idempotencyKey: { in: jobs.map((job) => job.idempotencyKey) }
      },
      orderBy: { createdAt: 'desc' }
    });

    return {
      candidateUsers: preferences.length,
      notificationCount,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      jobs: persistedJobs
    };
  }

  private async ensureNotificationPreference(userId: string, workspaceId: string) {
    const existing = await this.prisma.notificationPreference.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      }
    });

    if (existing) {
      return existing;
    }

    return this.prisma.notificationPreference.create({
      data: {
        workspaceId,
        userId
      }
    });
  }

  private async suppressEmailForProviderEvent(
    workspaceId: string,
    userId: string,
    deliveryId: string,
    providerEvent: NotificationProviderEventRecord
  ) {
    await this.ensureNotificationPreference(userId, workspaceId);

    return this.prisma.notificationPreference.update({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId
        }
      },
      data: {
        emailSuppressedAt: new Date(),
        emailSuppressionReason:
          providerEvent.message ?? `SMTP provider reported ${providerEvent.eventType}.`,
        emailSuppressionSource: providerEvent.eventType,
        emailSuppressionDeliveryId: deliveryId
      }
    });
  }

  private shouldRouteEmail(
    preference: {
      criticalEmails: boolean;
      successEmails: boolean;
      failureEmails: boolean;
      reviewEmails: boolean;
    },
    category: NotificationRouteCategory
  ) {
    if (category === 'critical') {
      return preference.criticalEmails;
    }

    if (category === 'success') {
      return preference.successEmails;
    }

    if (category === 'failure') {
      return preference.failureEmails;
    }

    return preference.reviewEmails;
  }

  private async shouldRouteSmtpRecipient(
    workspaceId: string,
    provider: NotificationDeliveryProvider,
    userId: string
  ) {
    if (provider.id !== smtpNotificationDeliveryProvider.id) {
      return true;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true }
    });

    return this.isSmtpRecipientAllowedForProvider(workspaceId, provider, user?.email ?? null);
  }

  private async isSmtpRecipientAllowedForProvider(
    workspaceId: string,
    provider: NotificationDeliveryProvider,
    email: string | null | undefined
  ) {
    if (provider.id !== smtpNotificationDeliveryProvider.id) {
      return true;
    }

    return this.systemSettings.isSmtpRecipientAllowed(workspaceId, email);
  }

  private async deliverWithPolicy(
    workspaceId: string,
    provider: NotificationDeliveryProvider,
    deliver: (job: DeliveryJobForProvider) => Promise<NotificationDeliveryProviderResult>,
    job: DeliveryJobForProvider
  ) {
    const smtpRecipientAllowed = await this.isSmtpRecipientAllowedForProvider(
      workspaceId,
      provider,
      job.user?.email ?? null
    );

    if (!smtpRecipientAllowed) {
      const message = 'SMTP delivery skipped because the recipient is outside the workspace email allowlist.';
      return {
        status: 'skipped' as const,
        message,
        metadata: {
          providerMode: provider.id,
          smtpAllowlistBlocked: true,
          smtpAllowlistPolicy: 'workspace_email_allowlist',
          providerResponse: {
            category: 'validation',
            retryable: false,
            message
          },
          deliveryMessage: message
        }
      };
    }

    return deliver(job);
  }

  private async getActiveEmailProvider(workspaceId: string) {
    const smtpSetting = await this.prisma.notificationDeliveryProviderSetting.findUnique({
      where: {
        workspaceId_provider: {
          workspaceId,
          provider: smtpNotificationDeliveryProvider.id
        }
      }
    });

    if (smtpSetting?.enabled) {
      return this.toSmtpProvider(smtpSetting);
    }

    return defaultNotificationDeliveryProvider;
  }

  private async listWorkspaceDeliveryProviders(workspaceId: string) {
    const smtpSetting = await this.prisma.notificationDeliveryProviderSetting.findUnique({
      where: {
        workspaceId_provider: {
          workspaceId,
          provider: smtpNotificationDeliveryProvider.id
        }
      }
    });

    return [defaultNotificationDeliveryProvider, this.toSmtpProvider(smtpSetting)];
  }

  private async ensureSmtpProviderSetting(workspaceId: string) {
    return this.prisma.notificationDeliveryProviderSetting.upsert({
      where: {
        workspaceId_provider: {
          workspaceId,
          provider: smtpNotificationDeliveryProvider.id
        }
      },
      create: {
        workspaceId,
        provider: smtpNotificationDeliveryProvider.id
      },
      update: {}
    });
  }

  private async getDeliverySchedulerMonitor(workspaceId: string) {
    const [pendingJobs, skippedJobs, failedJobs, deliveredJobs, latestRun] = await Promise.all([
      this.prisma.notificationDeliveryJob.count({
        where: {
          workspaceId,
          status: 'pending',
          scheduledFor: { lte: new Date() }
        }
      }),
      this.prisma.notificationDeliveryJob.count({
        where: {
          workspaceId,
          status: 'skipped'
        }
      }),
      this.prisma.notificationDeliveryJob.count({
        where: {
          workspaceId,
          status: 'failed'
        }
      }),
      this.prisma.notificationDeliveryJob.count({
        where: {
          workspaceId,
          status: 'delivered'
        }
      }),
      this.prisma.auditEvent.findFirst({
        where: {
          workspaceId,
          action: 'notification_delivery.processed'
        },
        orderBy: { createdAt: 'desc' }
      })
    ]);
    const now = Date.now();
    const staleAfterMs = readPositiveIntegerEnv('MAXSOCIAL_NOTIFICATION_SCHEDULER_STALE_AFTER_MS', 2 * 60 * 60 * 1000);
    const lastRunAgeMs = latestRun ? now - latestRun.createdAt.getTime() : null;
    const recent = lastRunAgeMs !== null && lastRunAgeMs <= staleAfterMs;
    const latestMetadata = toRecord(latestRun?.metadata);

    return {
      provider: 'notification_delivery_scheduler_monitor',
      recent,
      status: recent ? 'recent' : latestRun ? 'stale' : 'not_seen',
      staleAfterMs,
      lastRunAt: latestRun?.createdAt.toISOString() ?? null,
      lastRunAgeMs,
      lastRun: latestRun
        ? {
            id: latestRun.id,
            trigger: getMetadataString(latestRun.metadata, 'trigger') ?? 'manual_api',
            worker: getMetadataString(latestRun.metadata, 'worker'),
            tick: getMetadataNumber(latestRun.metadata, 'tick'),
            processedJobs: getMetadataNumber(latestRun.metadata, 'processedJobs') ?? 0,
            enqueuedDigestJobs: getMetadataNumber(latestRun.metadata, 'enqueuedDigestJobs') ?? 0,
            resultSummary: latestMetadata.resultSummary ?? null
          }
        : null,
      queue: {
        duePendingJobs: pendingJobs,
        skippedJobs,
        failedJobs,
        deliveredJobs
      },
      runbook: [
        'Run MAXSOCIAL_WORKER_MODE=notification-digest-scheduler in the hosted worker environment.',
        'Set MAXSOCIAL_WORKSPACE_ID and MAXSOCIAL_AUTH_TOKEN for the monitored workspace worker identity.',
        'Alert when the latest notification_delivery.processed audit event is older than MAXSOCIAL_NOTIFICATION_SCHEDULER_STALE_AFTER_MS.',
        'Review skipped and failed delivery diagnostics before enabling SMTP real-send for production traffic.'
      ]
    };
  }

  private toSmtpProvider(
    setting: NotificationDeliveryProviderSettingRecord | null
  ): NotificationDeliveryProvider {
    const enabled = setting?.enabled ?? false;
    const secretStatus = setting?.secretStatus ?? 'not_configured';
    const fromEmail = setting?.fromEmail ?? null;
    const status: NotificationDeliveryProviderStatus = !enabled
      ? 'disabled'
      : secretStatus === 'configured' && Boolean(fromEmail)
        ? 'ready'
        : 'misconfigured';

    return {
      ...smtpNotificationDeliveryProvider,
      status,
      enabled,
      dryRun: setting?.dryRun ?? true,
      secretStatus,
      secretLabel: setting?.secretLabel ?? null,
      secretLastUpdatedAt: setting?.secretLastUpdatedAt ?? null,
      fromEmail,
      replyToEmail: setting?.replyToEmail ?? null,
      lastTestStatus: setting?.lastTestStatus ?? null,
      lastTestAt: setting?.lastTestAt ?? null,
      lastTestMessage: setting?.lastTestMessage ?? null
    };
  }
}

function getNotificationRouteRule(eventType: string) {
  return (
    notificationRoutingRules.find((rule) => rule.eventType === eventType) ?? {
      eventType,
      category: 'review' as const
    }
  );
}

export const notificationRoutingRules: Array<{
  eventType: string;
  category: NotificationRouteCategory;
}> = [
  { eventType: 'workspace.member_added', category: 'critical' },
  { eventType: 'channel.reconnect_required', category: 'critical' },
  { eventType: 'publish_package.created', category: 'success' },
  { eventType: 'publish_job.published', category: 'success' },
  { eventType: 'publish_job.failed', category: 'failure' },
  { eventType: 'generation.failed', category: 'failure' },
  { eventType: 'agent_task.completed', category: 'success' },
  { eventType: 'asset.imported_from_runtime', category: 'success' },
  { eventType: 'agent_task.failed', category: 'failure' },
  { eventType: 'agent_task.cancelled', category: 'failure' },
  { eventType: 'agent_task.retry_created', category: 'review' },
  { eventType: 'agent_runtime.support_bundle_exported', category: 'review' },
  { eventType: 'review.requested', category: 'review' }
];

const defaultNotificationDeliveryProvider: NotificationDeliveryProvider = {
  id: 'noop',
  name: 'No-op delivery provider',
  status: 'ready',
  channels: ['email', 'weekly_digest'],
  externalDelivery: false,
  digestWorker: true,
  description: 'Persists email and weekly digest jobs, then marks them delivered without sending externally.',
  enabled: true,
  dryRun: true,
  secretStatus: 'configured',
  secretLabel: 'internal no-op provider',
  secretLastUpdatedAt: null,
  fromEmail: null,
  replyToEmail: null,
  lastTestStatus: null,
  lastTestAt: null,
  lastTestMessage: null
};

const smtpNotificationDeliveryProvider: NotificationDeliveryProvider = {
  id: 'smtp',
  name: 'SMTP email provider',
  status: 'disabled',
  channels: ['email', 'weekly_digest'],
  externalDelivery: true,
  digestWorker: true,
  description: 'SMTP provider boundary for external email and digest delivery. Dry-run remains the default.',
  enabled: false,
  dryRun: true,
  secretStatus: 'not_configured',
  secretLabel: null,
  secretLastUpdatedAt: null,
  fromEmail: null,
  replyToEmail: null,
  lastTestStatus: null,
  lastTestAt: null,
  lastTestMessage: null
};

const noopNotificationDeliveryProvider = {
  metadata: defaultNotificationDeliveryProvider,
  async deliver(job: DeliveryJobForProvider): Promise<NotificationDeliveryProviderResult> {
    const digestCount = getMetadataNumber(job.metadata, 'notificationCount');
    const message =
      job.channel === 'weekly_digest'
        ? `No-op digest worker rendered ${digestCount ?? 0} notification(s).`
        : 'No-op email provider accepted the notification job.';

    return {
      status: 'delivered',
      message,
      metadata: {
        noop: true,
        providerMode: 'noop',
        providerResponse: observeNotificationProviderResponse('noop_delivered', false, { message }),
        deliveryMessage: message,
        renderedDigest: job.channel === 'weekly_digest',
        attempt: job.attempts + 1
      }
    };
  }
};

function getNotificationDeliveryProvider(
  providerId: string,
  channel: NotificationDeliveryChannel,
  providers: NotificationDeliveryProvider[]
) {
  const provider = providers.find((item) => item.id === providerId);

  if (!provider || !provider.channels.includes(channel)) {
    return noopNotificationDeliveryProvider;
  }

  if (provider.id === smtpNotificationDeliveryProvider.id) {
    return createSmtpDeliveryProvider(provider);
  }

  return noopNotificationDeliveryProvider;
}

function createSmtpDeliveryProvider(provider: NotificationDeliveryProvider) {
  return {
    metadata: provider,
    async deliver(job: DeliveryJobForProvider): Promise<NotificationDeliveryProviderResult> {
      if (!smtpProviderReady(provider)) {
        return {
          status: 'failed',
          message: 'SMTP provider is enabled but missing configured secret metadata or from email.',
          metadata: {
            providerMode: 'smtp',
            dryRun: provider.dryRun,
            externalDelivery: provider.externalDelivery,
            providerResponse: observeNotificationProviderResponse('misconfigured', false, {
              message: 'SMTP provider is not ready.'
            }),
            deliveryMessage: 'SMTP provider is not ready.',
            attempt: job.attempts + 1
          }
        };
      }

      if (!provider.dryRun) {
        const smtpEnv = readSmtpDeliveryEnv();
        const message = 'SMTP real sending is not enabled for this workspace; delivery was skipped safely.';

        if (!smtpEnv.realSendEnabled) {
          return {
            status: 'skipped',
            message,
            metadata: {
              providerMode: 'smtp',
              adapter: 'smtp_email',
              dryRun: provider.dryRun,
              externalDelivery: provider.externalDelivery,
              externalSendEnabled: false,
              rolloutGateEnv: 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED',
              providerResponse: observeNotificationProviderResponse('rollout_disabled', false, { message }),
              deliveryMessage: message,
              renderedDigest: false,
              requestPreview: createSmtpRequestPreview(job, provider, smtpEnv),
              attempt: job.attempts + 1
            }
          };
        }

        const envBlocker = getSmtpEnvBlocker(smtpEnv);
        if (envBlocker) {
          return {
            status: 'failed',
            message: envBlocker,
            metadata: {
              providerMode: 'smtp',
              adapter: 'smtp_email',
              dryRun: provider.dryRun,
              externalDelivery: provider.externalDelivery,
              externalSendEnabled: true,
              rolloutGateEnv: 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED',
              providerResponse: observeNotificationProviderResponse('misconfigured', false, {
                message: envBlocker
              }),
              deliveryMessage: envBlocker,
              requestPreview: createSmtpRequestPreview(job, provider, smtpEnv),
              attempt: job.attempts + 1
            }
          };
        }

        const recipientEmail = job.user?.email ?? null;
        if (!recipientEmail) {
          return {
            status: 'failed',
            message: 'SMTP delivery requires a notification recipient email.',
            metadata: {
              providerMode: 'smtp',
              adapter: 'smtp_email',
              dryRun: provider.dryRun,
              externalDelivery: provider.externalDelivery,
              externalSendEnabled: true,
              providerResponse: observeNotificationProviderResponse('validation', false, {
                message: 'SMTP delivery requires a recipient email.'
              }),
              deliveryMessage: 'SMTP delivery requires a recipient email.',
              requestPreview: createSmtpRequestPreview(job, provider, smtpEnv),
              attempt: job.attempts + 1
            }
          };
        }

        const messagePayload = createSmtpMessagePayload(job, provider, recipientEmail);

        try {
          const externalId = await sendSmtpEmail(smtpEnv, messagePayload);

          return {
            status: 'delivered',
            message: 'SMTP real-send adapter accepted the email delivery job.',
            metadata: {
              providerMode: 'smtp',
              adapter: 'smtp_email',
              dryRun: provider.dryRun,
              externalDelivery: provider.externalDelivery,
              externalSendEnabled: true,
              externalId,
              providerResponse: observeNotificationProviderResponse('provider_delivered', false, {
                message: 'SMTP real-send adapter accepted the email delivery job.'
              }),
              deliveryMessage: 'SMTP real-send adapter accepted the email delivery job.',
              requestPreview: createSmtpRequestPreview(job, provider, smtpEnv),
              renderedDigest: job.channel === 'weekly_digest',
              attempt: job.attempts + 1
            }
          };
        } catch (caught) {
          const failureMessage =
            caught instanceof Error ? caught.message : 'SMTP real-send adapter failed.';

          return {
            status: 'failed',
            message: failureMessage,
            metadata: {
              providerMode: 'smtp',
              adapter: 'smtp_email',
              dryRun: provider.dryRun,
              externalDelivery: provider.externalDelivery,
              externalSendEnabled: true,
              providerResponse: observeNotificationProviderResponse('provider_error', true, {
                message: failureMessage
              }),
              deliveryMessage: failureMessage,
              requestPreview: createSmtpRequestPreview(job, provider, smtpEnv),
              attempt: job.attempts + 1
            }
          };
        }
      }

      const digestCount = getMetadataNumber(job.metadata, 'notificationCount');
      const message =
        job.channel === 'weekly_digest'
          ? `SMTP dry-run rendered ${digestCount ?? 0} digest notification(s).`
          : 'SMTP dry-run accepted the email delivery job.';

      return {
        status: 'delivered',
        message,
        metadata: {
          providerMode: 'smtp',
          dryRun: provider.dryRun,
          externalDelivery: provider.externalDelivery,
          fromEmail: provider.fromEmail,
          replyToEmail: provider.replyToEmail,
          providerResponse: observeNotificationProviderResponse('dry_run_delivered', false, { message }),
          deliveryMessage: message,
          renderedDigest: job.channel === 'weekly_digest',
          attempt: job.attempts + 1
        }
      };
    }
  };
}

function smtpProviderReady(provider: NotificationDeliveryProvider) {
  return provider.enabled && provider.secretStatus === 'configured' && Boolean(provider.fromEmail);
}

function testSmtpProvider(provider: NotificationDeliveryProvider) {
  if (!smtpProviderReady(provider)) {
    return {
      status: 'failed' as const,
      message: 'SMTP provider requires enabled status, configured secret metadata, and a from email.'
    };
  }

  if (!provider.dryRun) {
    const smtpEnv = readSmtpDeliveryEnv();

    if (!smtpEnv.realSendEnabled) {
      return {
        status: 'skipped' as const,
        message: 'SMTP provider is configured, but real sending is not enabled in this rollout.'
      };
    }

    const envBlocker = getSmtpEnvBlocker(smtpEnv);
    if (envBlocker) {
      return {
        status: 'failed' as const,
        message: envBlocker
      };
    }

    return {
      status: 'skipped' as const,
      message: 'SMTP real-send gate is enabled and env references are present; send a queued delivery job for a controlled live test.'
    };
  }

  return {
    status: 'delivered' as const,
    message: 'SMTP dry-run accepted the test email without external delivery.'
  };
}

function createNotificationDeliveryDiagnosticsChecks(
  delivery: {
    status: 'pending' | 'delivered' | 'skipped' | 'failed';
    provider: string;
    channel: NotificationDeliveryChannel;
    processedAt: Date | null;
    lastError: string | null;
    metadata: Prisma.JsonValue | null;
  },
  provider: NotificationDeliveryProvider
) {
  const providerMode = getMetadataString(delivery.metadata, 'providerMode');
  const externalSendEnabled = getMetadataBoolean(delivery.metadata, 'externalSendEnabled');
  const providerResponse = getNotificationProviderResponse(delivery.metadata);

  return [
    {
      key: 'delivery_processed',
      label: 'Delivery job has been processed by the queue worker.',
      passed: delivery.status !== 'pending' && Boolean(delivery.processedAt)
    },
    {
      key: 'provider_resolved',
      label: 'Delivery provider could be resolved from the workspace provider registry.',
      passed: provider.id === delivery.provider || delivery.provider === defaultNotificationDeliveryProvider.id
    },
    {
      key: 'provider_mode_recorded',
      label: 'Provider mode metadata was recorded on the delivery job.',
      passed: Boolean(providerMode)
    },
    {
      key: 'provider_response_recorded',
      label: 'Processed delivery has structured provider response metadata.',
      passed: delivery.status === 'pending' || Boolean(providerResponse)
    },
    {
      key: 'provider_ready',
      label: 'Provider is ready or intentionally no-op for this delivery path.',
      passed: provider.id === defaultNotificationDeliveryProvider.id || provider.status === 'ready'
    },
    {
      key: 'external_send_gate',
      label: 'External send gate did not block this delivery.',
      passed: externalSendEnabled !== false
    },
    {
      key: 'error_absent',
      label: 'Delivery did not record a provider error.',
      passed: delivery.status !== 'failed' && !delivery.lastError
    }
  ];
}

function createNotificationProviderEvent(
  input: RecordNotificationDeliveryProviderEventInput
): NotificationProviderEventRecord {
  const occurredAt = input.occurredAt ?? new Date().toISOString();

  return Object.fromEntries(
    Object.entries({
      eventType: input.eventType,
      providerEventId: input.providerEventId,
      occurredAt,
      receivedAt: new Date().toISOString(),
      message: input.message,
      statusCode: input.statusCode,
      errorCode: input.errorCode,
      retryAfterSeconds: input.retryAfterSeconds
    }).filter(([, value]) => value !== undefined)
  ) as NotificationProviderEventRecord;
}

function createProviderResponseFromEvent(event: NotificationProviderEventRecord) {
  const eventType = event.eventType;
  const message =
    event.message ?? `SMTP provider event received: ${eventType}.`;
  const statusCode = event.statusCode;
  const errorCode = event.errorCode;
  const retryAfterSeconds = event.retryAfterSeconds;

  if (eventType === 'bounced') {
    return observeNotificationProviderResponse('provider_bounced', false, {
      message,
      statusCode,
      errorCode
    });
  }

  if (eventType === 'complained') {
    return observeNotificationProviderResponse('provider_complained', false, {
      message,
      statusCode,
      errorCode
    });
  }

  if (eventType === 'deferred') {
    return observeNotificationProviderResponse('provider_deferred', true, {
      message,
      statusCode,
      errorCode,
      retryAfterSeconds
    });
  }

  if (eventType === 'delivered') {
    return observeNotificationProviderResponse('provider_delivered', false, {
      message,
      statusCode,
      errorCode
    });
  }

  return observeNotificationProviderResponse('provider_error', true, {
    message,
    statusCode,
    errorCode,
    retryAfterSeconds
  });
}

function shouldSuppressEmailForProviderEvent(event: NotificationProviderEventRecord) {
  return event.eventType === 'bounced' || event.eventType === 'complained';
}

function getDeliveryStatusFromProviderEvent(
  eventType: string,
  currentStatus: 'pending' | 'delivered' | 'skipped' | 'failed'
) {
  if (eventType === 'delivered') {
    return 'delivered' as const;
  }

  if (['bounced', 'complained', 'deferred', 'provider_error'].includes(eventType)) {
    return 'failed' as const;
  }

  return currentStatus;
}

function createNotificationDeliveryRecommendedActions(
  delivery: {
    status: 'pending' | 'delivered' | 'skipped' | 'failed';
    provider: string;
    channel: NotificationDeliveryChannel;
    lastError: string | null;
    metadata: Prisma.JsonValue | null;
  },
  provider: NotificationDeliveryProvider,
  providerResponse: NotificationProviderResponseObservation | null
) {
  const actions: string[] = [];
  const providerMode = getMetadataString(delivery.metadata, 'providerMode');
  const externalSendEnabled = getMetadataBoolean(delivery.metadata, 'externalSendEnabled');
  const dryRun = getMetadataBoolean(delivery.metadata, 'dryRun');

  if (delivery.status === 'pending') {
    actions.push('Run the notification delivery processor or worker scheduler for this workspace.');
  }

  if (provider.id === smtpNotificationDeliveryProvider.id && provider.status !== 'ready') {
    actions.push('Complete SMTP provider setup: enable routing, configure redacted secret posture, and set a from email.');
  }

  if (provider.id === smtpNotificationDeliveryProvider.id && dryRun === false && externalSendEnabled === false) {
    actions.push('Review SMTP rollout readiness before enabling MAXSOCIAL_SMTP_REAL_SEND_ENABLED for a live test.');
  }

  if (providerResponse?.category === 'misconfigured') {
    actions.push('Fix provider configuration, then create a retry delivery instead of editing this delivery record.');
  }

  if (providerResponse?.category === 'validation') {
    actions.push('Correct the delivery payload or recipient data before retrying.');
  }

  if (providerResponse?.category === 'provider_error' || providerResponse?.category === 'provider_unavailable') {
    actions.push(
      providerResponse.retryable
        ? 'Provider response is retryable; retry after checking rollout logs and provider status.'
        : 'Provider response is not retryable without a configuration or payload change.'
    );
  }

  if (providerResponse?.category === 'provider_bounced') {
    actions.push('Suppress or correct the recipient address before retrying SMTP delivery.');
  }

  if (providerResponse?.category === 'provider_complained') {
    actions.push('Stop automatic retries and review consent or notification preference settings.');
  }

  if (providerResponse?.category === 'provider_deferred') {
    actions.push('Provider deferred delivery; retry only after the retry-after window or provider status clears.');
  }

  if (delivery.status === 'failed') {
    actions.push(delivery.lastError ?? 'Inspect provider metadata and rerun after correcting the delivery blocker.');
  }

  if (delivery.status === 'skipped') {
    actions.push('Confirm the skip is expected for this rollout stage before retrying or requeueing delivery.');
  }

  if (delivery.status === 'delivered' && providerMode === 'smtp' && dryRun === true) {
    actions.push('Dry-run delivery succeeded; use SMTP rollout readiness before moving to a controlled live send.');
  }

  if (delivery.channel === 'weekly_digest') {
    actions.push('Verify digest notification summaries before enabling production digest delivery.');
  }

  return actions.length > 0 ? actions : ['No immediate action is required for this delivery job.'];
}

function createNotificationDeliveryTimeline(delivery: {
  createdAt: Date;
  scheduledFor: Date;
  processedAt: Date | null;
  status: string;
}) {
  return [
    {
      label: 'Created',
      at: delivery.createdAt.toISOString()
    },
    {
      label: 'Scheduled',
      at: delivery.scheduledFor.toISOString()
    },
    ...(delivery.processedAt
      ? [
          {
            label: `Processed as ${delivery.status}`,
            at: delivery.processedAt.toISOString()
          }
        ]
      : [])
  ];
}

function observeNotificationProviderResponse(
  category: NotificationProviderResponseCategory,
  retryable: boolean,
  details: Omit<NotificationProviderResponseObservation, 'category' | 'retryable'> = {}
): Prisma.InputJsonObject {
  return Object.fromEntries(
    Object.entries({
      category,
      retryable,
      message: details.message,
      errorCode: details.errorCode,
      statusCode: details.statusCode,
      retryAfterSeconds: details.retryAfterSeconds
    }).filter(([, value]) => value !== undefined)
  ) as Prisma.InputJsonObject;
}

function getNotificationProviderResponse(
  metadata: Prisma.JsonValue | null
): NotificationProviderResponseObservation | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }

  const response = (metadata as Record<string, unknown>).providerResponse;
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    return null;
  }

  const record = response as Record<string, unknown>;
  if (
    typeof record.category !== 'string' ||
    !isNotificationProviderResponseCategory(record.category) ||
    typeof record.retryable !== 'boolean'
  ) {
    return null;
  }

  return {
    category: record.category,
    retryable: record.retryable,
    message: typeof record.message === 'string' ? record.message : undefined,
    errorCode: typeof record.errorCode === 'string' ? record.errorCode : undefined,
    statusCode: typeof record.statusCode === 'number' ? record.statusCode : undefined,
    retryAfterSeconds:
      typeof record.retryAfterSeconds === 'number' ? record.retryAfterSeconds : undefined
  };
}

function getNotificationProviderEvents(metadata: Prisma.JsonValue | null) {
  const record = toRecord(metadata);
  const events = record.providerEvents;

  if (!Array.isArray(events)) {
    return [];
  }

  return events.filter(
    (event): event is Prisma.InputJsonObject =>
      Boolean(event) && typeof event === 'object' && !Array.isArray(event)
  );
}

function isNotificationProviderResponseCategory(value: string): value is NotificationProviderResponseCategory {
  return [
    'not_attempted',
    'noop_delivered',
    'dry_run_delivered',
    'provider_delivered',
    'provider_bounced',
    'provider_complained',
    'provider_deferred',
    'rollout_disabled',
    'misconfigured',
    'validation',
    'provider_error',
    'provider_unavailable'
  ].includes(value);
}

function readSmtpDeliveryEnv(input: NodeJS.ProcessEnv = process.env): SmtpDeliveryEnv {
  const port = Number(input.MAXSOCIAL_SMTP_PORT ?? 587);

  return {
    realSendEnabled: input.MAXSOCIAL_SMTP_REAL_SEND_ENABLED === 'true',
    host: input.MAXSOCIAL_SMTP_HOST?.trim() || null,
    port: Number.isInteger(port) && port > 0 ? port : 587,
    secure: input.MAXSOCIAL_SMTP_SECURE === 'true' || port === 465,
    username: input.MAXSOCIAL_SMTP_USERNAME?.trim() || null,
    password: input.MAXSOCIAL_SMTP_PASSWORD?.trim() || null
  };
}

function readPositiveIntegerEnv(name: string, fallback: number) {
  const value = process.env[name];
  const parsed = value ? Number(value) : Number.NaN;

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function getSmtpEnvBlocker(env: SmtpDeliveryEnv) {
  if (!env.host) {
    return 'SMTP real sending requires MAXSOCIAL_SMTP_HOST.';
  }

  if (!env.username || !env.password) {
    return 'SMTP real sending requires MAXSOCIAL_SMTP_USERNAME and MAXSOCIAL_SMTP_PASSWORD.';
  }

  return null;
}

function createSmtpRequestPreview(
  job: DeliveryJobForProvider,
  provider: NotificationDeliveryProvider,
  env: SmtpDeliveryEnv
): Prisma.InputJsonObject {
  const subject = getSmtpSubject(job);
  const body = getSmtpBody(job);
  const recipientEmail = job.user?.email ?? '';
  const recipientDomain = recipientEmail.includes('@') ? recipientEmail.split('@').at(-1) ?? null : null;

  return {
    channel: job.channel,
    eventType: job.eventType,
    rolloutGateEnv: 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED',
    realSendEnabled: env.realSendEnabled,
    hostConfigured: Boolean(env.host),
    usernameConfigured: Boolean(env.username),
    passwordConfigured: Boolean(env.password),
    port: env.port,
    secure: env.secure,
    fromEmail: provider.fromEmail,
    replyToEmail: provider.replyToEmail,
    recipientConfigured: Boolean(recipientEmail),
    recipientDomain,
    subjectLength: subject.length,
    bodyLength: body.length
  };
}

function createSmtpMessagePayload(
  job: DeliveryJobForProvider,
  provider: NotificationDeliveryProvider,
  recipientEmail: string
) {
  return {
    from: provider.fromEmail ?? 'notifications@localhost',
    replyTo: provider.replyToEmail,
    to: recipientEmail,
    subject: getSmtpSubject(job),
    text: getSmtpBody(job)
  };
}

function getSmtpSubject(job: DeliveryJobForProvider) {
  if (job.channel === 'weekly_digest') {
    return getMetadataString(job.metadata, 'subject') ?? 'MaxSocial weekly digest';
  }

  return getMetadataString(job.metadata, 'title') ?? 'MaxSocial notification';
}

function getSmtpBody(job: DeliveryJobForProvider) {
  if (job.channel === 'weekly_digest') {
    const previewText = getMetadataString(job.metadata, 'previewText');
    const notificationCount = getMetadataNumber(job.metadata, 'notificationCount') ?? 0;
    return previewText
      ? `Your MaxSocial weekly digest includes ${notificationCount} update(s):\n\n${previewText}`
      : `Your MaxSocial weekly digest includes ${notificationCount} update(s).`;
  }

  return getMetadataString(job.metadata, 'body') ?? 'You have a new MaxSocial notification.';
}

async function sendSmtpEmail(
  env: SmtpDeliveryEnv,
  message: {
    from: string;
    replyTo: string | null;
    to: string;
    subject: string;
    text: string;
  }
) {
  if (!env.host || !env.username || !env.password) {
    throw new Error('SMTP real-send env is incomplete.');
  }

  const client = new SmtpClient(env);
  await client.connect();

  try {
    await client.command(`EHLO ${getSmtpHeloName()}`, [250]);
    await client.command(`AUTH PLAIN ${Buffer.from(`\0${env.username}\0${env.password}`).toString('base64')}`, [235]);
    await client.command(`MAIL FROM:<${message.from}>`, [250]);
    await client.command(`RCPT TO:<${message.to}>`, [250, 251]);
    await client.command('DATA', [354]);
    await client.command(formatSmtpMessage(message), [250]);
    await client.command('QUIT', [221]);
    return `smtp:${Date.now()}:${message.to.split('@').at(-1) ?? 'recipient'}`;
  } finally {
    client.close();
  }
}

function getSmtpHeloName() {
  return process.env.MAXSOCIAL_SMTP_HELO_NAME?.trim() || 'maxsocial.local';
}

function formatSmtpMessage(message: {
  from: string;
  replyTo: string | null;
  to: string;
  subject: string;
  text: string;
}) {
  const headers = [
    `From: ${message.from}`,
    `To: ${message.to}`,
    `Subject: ${sanitizeSmtpHeader(message.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8'
  ];

  if (message.replyTo) {
    headers.push(`Reply-To: ${message.replyTo}`);
  }

  return `${headers.join('\r\n')}\r\n\r\n${escapeSmtpData(message.text)}\r\n.`;
}

function sanitizeSmtpHeader(value: string) {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function escapeSmtpData(value: string) {
  return value.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
}

class SmtpClient {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private buffer = '';

  constructor(private readonly env: SmtpDeliveryEnv) {}

  async connect() {
    this.socket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const socket = this.env.secure
        ? tls.connect({ host: this.env.host ?? '', port: this.env.port }, () => resolve(socket))
        : net.connect(this.env.port, this.env.host ?? '', () => resolve(socket));

      socket.setTimeout(10000);
      socket.on('error', reject);
      socket.on('timeout', () => reject(new Error('SMTP connection timed out.')));
      socket.on('data', (chunk) => {
        this.buffer += chunk.toString('utf8');
      });
    });

    await this.expect([220]);
  }

  async command(command: string, expectedCodes: number[]) {
    if (!this.socket) {
      throw new Error('SMTP connection is not open.');
    }

    this.socket.write(`${command}\r\n`);
    return this.expect(expectedCodes);
  }

  close() {
    this.socket?.destroy();
    this.socket = null;
  }

  private async expect(expectedCodes: number[]) {
    const deadline = Date.now() + 10000;

    while (Date.now() < deadline) {
      const response = this.consumeResponse();
      if (response) {
        if (expectedCodes.includes(response.code)) {
          return response;
        }

        throw new Error(`SMTP returned ${response.code}.`);
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    throw new Error('SMTP response timed out.');
  }

  private consumeResponse() {
    const completeResponse = this.buffer.match(/(?:^|\r?\n)(\d{3}) [^\r\n]*(?:\r?\n)/);
    if (!completeResponse || completeResponse.index === undefined || !completeResponse[1]) {
      return null;
    }

    const responseEnd = completeResponse.index + completeResponse[0].length;
    const raw = this.buffer.slice(0, responseEnd).trim();
    this.buffer = this.buffer.slice(responseEnd).trimStart();
    const code = Number(completeResponse[1]);

    if (!Number.isInteger(code)) {
      return null;
    }

    return { code, raw };
  }
}

function createDeliveryMetadata(
  notification: NotificationForDelivery,
  channel: NotificationDeliveryChannel,
  provider: NotificationDeliveryProvider
) {
  return {
    channel,
    title: notification.title,
    body: notification.body,
    entityType: notification.entityType,
    entityId: notification.entityId,
    provider: provider.id,
    providerMode: provider.id,
    externalDelivery: provider.externalDelivery,
    dryRun: provider.dryRun
  };
}

function mergeMetadata(value: Prisma.JsonValue | null, patch: Prisma.InputJsonObject) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return patch;
  }

  return {
    ...value,
    ...patch
  };
}

function toRecord(value: Prisma.JsonValue | null | undefined) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function getMetadataNumber(value: Prisma.JsonValue | null, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  return typeof record[key] === 'number' ? record[key] : null;
}

function getMetadataString(value: Prisma.JsonValue | null, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  return typeof record[key] === 'string' ? record[key] : null;
}

function getMetadataBoolean(value: Prisma.JsonValue | null, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  return typeof record[key] === 'boolean' ? record[key] : null;
}

function oneWeekAgo() {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  return date;
}
