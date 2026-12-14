'use client';

import type { ExternalPublishVideo, ExternalPublishDraft, PreparedProjectReport, SaveExternalPublishDraft, VirtualTeamRoleKind, WorkLifecycle, WorkReleaseSummary } from '@maxsocial/shared';

const tokenStorageKey = 'maxsocial.authToken';
const workspaceStorageKey = 'maxsocial.workspaceId';
const apiRequestTimeoutMs = 20000;
const apiGetRetryDelayMs = 400;

export type AuthResponse = {
  token: string;
  userId: string;
  workspaceId?: string;
};

export type CurrentUserResponse = {
  user: {
    id: string;
    email: string;
    name: string;
    status: string;
    identities: Array<{
      provider: string;
      email: string;
      linkedAt: string;
      lastLoginAt: string | null;
    }>;
  };
  workspaces: WorkspaceRecord[];
};

export type WorkspaceRecord = {
  id: string;
  name: string;
  slug: string;
  role: string;
};

export type WorkspaceMemberRecord = {
  id: string;
  role: 'owner' | 'admin' | 'editor' | 'operator' | 'viewer';
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    email: string;
    name: string;
    status: string;
  };
};

export type SystemSettingsRecord = {
  provider: 'system_settings';
  settings: {
    registrationEnabled: boolean;
    emailRegistrationEnabled: boolean;
    emailAllowlist: string[];
    turnstileEnabled: boolean;
    turnstileSiteKeyConfigured: boolean;
    turnstileSecretEnvConfigured: boolean;
    googleLoginEnabled: boolean;
    googleClientConfigured: boolean;
    googleClientEnvConfigured: boolean;
    smtpAllowlistEnabled: boolean;
  };
  secretPolicy: {
    plaintextSecretsAccepted: false;
    turnstileSecretEnv: string;
    googleClientEnv: string[];
    smtpEnv: string[];
  };
  updatedAt: string | null;
};

export type NotificationRecord = {
  id: string;
  status: string;
  type: string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  createdAt: string;
  readAt: string | null;
};

export type NotificationPreferenceRecord = {
  id: string;
  workspaceId: string;
  userId: string;
  criticalEmails: boolean;
  successEmails: boolean;
  failureEmails: boolean;
  reviewEmails: boolean;
  weeklyDigest: boolean;
  emailSuppressedAt: string | null;
  emailSuppressionReason: string | null;
  emailSuppressionSource: string | null;
  emailSuppressionDeliveryId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NotificationRoutingPreviewRecord = {
  preference: NotificationPreferenceRecord;
  routes: Array<{
    eventType: string;
    category: 'critical' | 'success' | 'failure' | 'review';
    inApp: boolean;
    email: boolean;
    digest: boolean;
  }>;
  digest: {
    enabled: boolean;
    cadence: 'weekly';
    eventTypes: string[];
  };
};

export type NotificationDeliveryJobRecord = {
  id: string;
  workspaceId: string;
  userId: string;
  notificationId: string | null;
  channel: 'email' | 'weekly_digest';
  status: 'pending' | 'delivered' | 'skipped' | 'failed';
  eventType: string;
  category: 'critical' | 'success' | 'failure' | 'review' | string;
  provider: string;
  attempts: number;
  scheduledFor: string;
  processedAt: string | null;
  lastError: string | null;
  metadata?: unknown;
  createdAt: string;
  updatedAt: string;
  notification?: NotificationRecord | null;
  user?: {
    id: string;
    email: string;
    name: string;
  };
};

export type NotificationDeliveryProviderRecord = {
  id: string;
  name: string;
  status: 'ready' | 'disabled' | 'misconfigured';
  channels: Array<'email' | 'weekly_digest'>;
  externalDelivery: boolean;
  digestWorker: boolean;
  description: string;
  enabled: boolean;
  dryRun: boolean;
  secretStatus: 'not_configured' | 'configured' | 'rotation_required';
  secretLabel: string | null;
  secretLastUpdatedAt: string | null;
  fromEmail: string | null;
  replyToEmail: string | null;
  lastTestStatus: 'pending' | 'delivered' | 'skipped' | 'failed' | null;
  lastTestAt: string | null;
  lastTestMessage: string | null;
};

export type NotificationDeliveryProcessRecord = {
  provider: string;
  providers: NotificationDeliveryProviderRecord[];
  enqueuedDigestJobs: number;
  processedJobs: number;
  trigger: 'manual_api' | 'worker_once' | 'worker_scheduler';
  worker: string | null;
  tick: number | null;
  resultSummary: {
    delivered: number;
    skipped: number;
    failed: number;
  };
  digest: {
    candidateUsers: number;
    notificationCount: number;
    windowStart: string;
    windowEnd: string;
  };
  jobs: NotificationDeliveryJobRecord[];
};

export type NotificationDeliveryReadinessRecord = {
  provider: 'notification_smtp_real_delivery_readiness';
  status: 'disabled' | 'dry_run' | 'blocked' | 'ready';
  summary: {
    realSendReady: boolean;
    blockerCount: number;
    rolloutGateEnabled: boolean;
    dryRun: boolean;
    providerReady: boolean;
  };
  scheduler: {
    provider: 'notification_delivery_scheduler_monitor';
    recent: boolean;
    status: 'recent' | 'stale' | 'not_seen';
    staleAfterMs: number;
    lastRunAt: string | null;
    lastRunAgeMs: number | null;
    lastRun: {
      id: string;
      trigger: 'manual_api' | 'worker_once' | 'worker_scheduler';
      worker: string | null;
      tick: number | null;
      processedJobs: number;
      enqueuedDigestJobs: number;
      resultSummary: unknown;
    } | null;
    queue: {
      duePendingJobs: number;
      skippedJobs: number;
      failedJobs: number;
      deliveredJobs: number;
    };
    runbook: string[];
  };
  smtp: {
    providerId: string;
    providerName: string;
    adapter: 'smtp_email';
    enabled: boolean;
    dryRun: boolean;
    status: NotificationDeliveryProviderRecord['status'];
    secretStatus: NotificationDeliveryProviderRecord['secretStatus'];
    secretLabel: string | null;
    fromEmail: string | null;
    replyToEmail: string | null;
    rolloutGateEnv: string;
    rolloutGateEnabled: boolean;
    env: {
      hostEnv: string;
      hostConfigured: boolean;
      portEnv: string;
      port: number;
      secureEnv: string;
      secure: boolean;
      usernameEnv: string;
      usernameConfigured: boolean;
      passwordEnv: string;
      passwordConfigured: boolean;
      heloNameEnv: string;
    };
    checks: Array<{ key: string; label: string; passed: boolean }>;
    blockers: string[];
    runbook: string[];
  };
};

export type NotificationDeliveryDiagnosticsRecord = {
  provider: 'notification_delivery_diagnostics';
  delivery: NotificationDeliveryJobRecord;
  providerState: {
    id: string;
    name: string;
    status: NotificationDeliveryProviderRecord['status'];
    enabled: boolean;
    dryRun: boolean;
    externalDelivery: boolean;
    digestWorker: boolean;
    secretStatus: NotificationDeliveryProviderRecord['secretStatus'];
    fromEmailConfigured: boolean;
  };
  providerResponse: {
    category: string;
    retryable: boolean;
    message?: string;
    errorCode?: string;
    statusCode?: number;
    retryAfterSeconds?: number;
  } | null;
  providerEvents: Array<{
    eventType?: string;
    providerEventId?: string;
    occurredAt?: string;
    receivedAt?: string;
    message?: string;
    statusCode?: number;
    errorCode?: string;
    retryAfterSeconds?: number;
  }>;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  recommendedActions: string[];
  timeline: Array<{ label: string; at: string }>;
};

export type NotificationDeliveryRetryRecord = {
  provider: 'notification_delivery_retry';
  original: NotificationDeliveryJobRecord;
  retry: NotificationDeliveryJobRecord;
};

export type AuditEventRecord = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
};

export type ChannelProviderRecord = {
  id: string;
  name: string;
  publishingOAuthConfigured?: boolean;
  aliases?: string[];
  connectionMode: 'oauth' | 'api_key' | 'manual';
  publishingMode: 'automatic' | 'manual_package';
  adapter: {
    id: string;
    dryRun: boolean;
    externalDelivery: boolean;
    tokenRefresh: boolean;
  };
  capabilities: {
    automaticPublishing: boolean;
    manualPackage: boolean;
    validation: boolean;
    metrics: boolean;
  };
  catalog: {
    rolloutStage: 'dry_run_adapter' | 'manual_package_boundary';
    contentTypes: string[];
    publishingSurfaces: string[];
    assetRequirements: string[];
    limits: string[];
    handoffChecklist: string[];
  };
  implementation: {
    family:
      | 'social_status'
      | 'professional'
      | 'content_article'
      | 'webhook'
      | 'video'
      | 'local_visual'
      | 'community'
      | 'campaign'
      | 'streaming'
      | 'manual_cn';
    phase: 'mvp' | 'post_mvp' | 'commercial_rollout';
    status: 'manual_package' | 'controlled_dry_run' | 'real_rollout_candidate';
    nextAction: string;
    smokeStrategy: 'registry_only' | 'representative_family' | 'provider_specific_rollout';
  };
  setup: {
    credentialFields: Array<{
      key: string;
      label: string;
      required: boolean;
      secret: boolean;
      envReferenceOnly: boolean;
    }>;
    accountFields: string[];
    settingFields: string[];
    publishActions: string[];
    safetyNotes: string[];
  };
};

export type ChannelProviderExecutionQueueRecord = {
  provider: 'channel_provider_execution_queue';
  generatedFrom: 'channel_provider_registry';
  summary: {
    total: number;
    realRolloutCandidates: number;
    controlledDryRunAdapters: number;
    manualPackageBoundaries: number;
    representativeSmokeFamilies: ChannelProviderRecord['implementation']['family'][];
  };
  items: Array<{
    rank: number;
    providerId: string;
    providerName: string;
    family: ChannelProviderRecord['implementation']['family'];
    phase: ChannelProviderRecord['implementation']['phase'];
    status: ChannelProviderRecord['implementation']['status'];
    adapter: string;
    currentBoundary: 'manual_package' | 'controlled_dry_run' | 'real_rollout_candidate';
    nextMilestone: string;
    recommendedAction: string;
    smokeStrategy: ChannelProviderRecord['implementation']['smokeStrategy'];
    blockers: string[];
  }>;
};

export type VirtualTeamRoleRecord = {
  id: string;
  role: VirtualTeamRoleKind;
  name: string;
  instructions: string;
  enabled: boolean;
  skills: SkillRecord[];
  createdAt?: string;
  updatedAt?: string;
};

export type ChannelRecord = {
  id: string;
  workspaceId: string;
  platform: string;
  accountName: string;
  accountHandle: string | null;
  connectionMode: 'oauth' | 'api_key' | 'manual';
  authStatus: 'connected' | 'manual' | 'reconnect_required' | 'disabled';
  publishingMode: 'automatic' | 'manual_package';
  adapter: ChannelProviderRecord['adapter'];
  capabilities: ChannelProviderRecord['capabilities'];
  settings: Record<string, unknown> | null;
  credential: {
    status: string;
    redactedLabel: string | null;
    expiresAt: string | null;
    secretStatus: 'not_configured' | 'configured' | 'rotation_required';
    secretLabel: string | null;
    secretLastUpdatedAt: string | null;
    lastRefreshStatus: 'not_run' | 'skipped' | 'succeeded' | 'failed';
    lastRefreshAttemptAt: string | null;
    lastRefreshMessage: string | null;
  } | null;
  virtualTeam: {
    id: string;
    name: string;
    description: string | null;
    styleGuide: string | null;
    roles: VirtualTeamRoleRecord[];
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type SkillRecord = {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  source: 'workspace' | 'builtin_registry';
  tags: string[];
  roleBindingCount: number;
  content?: string;
  metadata?: unknown;
  createdAt: string;
  updatedAt: string;
};

export type AgentRuntimeRecord = {
  id: string;
  workspaceId: string;
  name: string;
  provider: string;
  status: 'online' | 'offline' | 'disabled';
  capabilities: string[];
  providerManifest?: LocalRuntimeProviderCoverageRecord[];
  diagnosticReport?: LocalRuntimeDiagnosticReport | null;
  lastDiagnosticAt: string | null;
  lastHeartbeatAt: string | null;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentConversationMessageRecord = {
  id: string;
  workspaceId: string;
  conversationId: string;
  taskId: string | null;
  role: 'user' | 'assistant' | 'system' | string;
  content: string;
  metadata: unknown;
  createdAt: string;
};

export type AgentConversationRecord = {
  id: string;
  workspaceId: string;
  agentId: string;
  title: string | null;
  status: string;
  providerThreadId: string | null;
  providerSessionId: string | null;
  workDir: string | null;
  memorySummary: string | null;
  messageCount: number;
  lastMessage: AgentConversationMessageRecord | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentProfileRecord = {
  id: string;
  workspaceId: string | null;
  name: string;
  role: string;
  roleTags: string[];
  description: string;
  skills: string;
  skillTags: string[];
  agentProvider: string;
  providerLabel: string;
  model: string;
  runtimePreference: 'local_cli_agent' | 'media_runtime' | 'server_workflow' | string;
  expectedOutput: string;
  status: string;
  tone: 'success' | 'info' | 'warning' | string;
  metadata: unknown;
  isSystemPreset?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AgentProfileOptionsRecord = {
  systemProfiles: AgentProfileRecord[];
  customProfiles: AgentProfileRecord[];
};

export type AgentProviderOptionsRecord = {
  provider: 'agent_provider_options';
  defaultProviderId: string;
  providers: Array<{
    providerId: string;
    label: string;
    capability: string;
    configured: boolean;
    runtimeIds: string[];
    defaultProfileId: string | null;
    profiles: Array<{
      id: string;
      displayName: string;
      commandName: string;
      enabled: boolean;
      isDefault: boolean;
      runtimeId: string;
      runtimeName: string;
      providerId?: string;
      providerLabel?: string;
    }>;
    models: Array<{
      id: string;
      label: string;
      source: string;
    }>;
  }>;
};

export type AgentTaskRecord = {
  id: string;
  workspaceId: string;
  projectId: string | null;
  conversationId: string | null;
  runtimeId: string | null;
  kind: 'mock_media_render' | 'local_cli_agent' | 'voiceover' | 'render' | 'media_pipeline' | 'prepared_project_check';
  status: 'pending' | 'claimed' | 'running' | 'cancel_requested' | 'interrupted' | 'completed' | 'failed' | 'cancelled';
  leaseExpiresAt?: string | null;
  leaseRenewedAt?: string | null;
  leasePhase?: string | null;
  retryOfTaskId?: string | null;
  rootTaskId?: string | null;
  attempt?: number;
  failureCode?: string | null;
  requestKey?: string | null;
  input: Record<string, unknown>;
  result: Record<string, unknown> | null;
  failureReason: string | null;
  claimedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  runs?: Array<{
    id: string;
    runtimeId: string;
    status: string;
    startedAt: string | null;
    completedAt: string | null;
    failureReason: string | null;
  }>;
  events?: Array<{
    id: string;
    level: 'info' | 'warning' | 'error' | string;
    message: string;
    metadata: unknown;
    createdAt: string;
  }>;
  artifacts?: Array<{
    id: string;
    kind: string;
    filename: string;
    contentType: string;
    byteSize: number;
    storageUrl: string | null;
    access: {
      mode: 'external_url' | 'runtime_local_file' | 'metadata_only';
      url?: string;
      localPath?: string;
    };
    metadata: unknown;
    createdAt: string;
  }>;
};

export type AgentTaskDiagnosticsRecord = {
  provider: 'agent_task_diagnostics';
  workspaceId: string;
  task: {
    id: string;
    kind: AgentTaskRecord['kind'];
    status: AgentTaskRecord['status'];
    projectId: string | null;
    createdAt: string;
    claimedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    failureReason: string | null;
    virtualEmployee: { id: string | null; role: string | null; name: string | null } | null;
    skillCount: number;
  };
  result: AgentTaskRecord['result'];
  runtime: {
    id: string;
    name: string;
    provider: string;
    status: AgentRuntimeRecord['status'];
    capabilities: string[];
    lastHeartbeatAt: string | null;
    disabledAt: string | null;
  } | null;
  readiness: {
    status: LocalRuntimeReadinessRecord['status'];
    blockers: string[];
    pendingKinds: string[];
  };
  providerCoverage: LocalRuntimeProviderCoverageRecord | null;
  runs: Array<{
    id: string;
    status: string;
    startedAt: string;
    completedAt: string | null;
    failureReason: string | null;
  }>;
  timeline: Array<{
    id: string;
    level: 'info' | 'warning' | 'error' | string;
    message: string;
    metadata: {
      progress: true;
      category: 'commentary' | 'plan' | 'tool';
      kind: string;
      status: 'running' | 'completed' | 'failed';
      label: string | null;
      detail: string | null;
      itemId: string | null;
      durationMs: number | null;
    } | null;
    createdAt: string;
  }>;
  artifacts: NonNullable<AgentTaskRecord['artifacts']>;
  checks: Array<{
    id: string;
    status: 'passed' | 'warning' | 'failed' | string;
    message: string;
  }>;
  recommendations: string[];
  checkedAt: string;
};

export type LocalRuntimeReadinessRecord = {
  provider: 'local_runtime_readiness';
  workspaceId: string;
  status: 'ready' | 'blocked';
  defaultCliId: string | null;
  /** Workspace default model per local CLI; a missing entry means the CLI's own default model. */
  cliModels?: Partial<Record<string, string>>;
  summary: {
    runtimeCount: number;
    onlineRuntimeCount: number;
    freshRuntimeCount: number;
    pendingTaskCount: number;
    runnablePendingTaskCount: number;
    lastClaimedTaskId: string | null;
    lastClaimedTaskKind: string | null;
    lastClaimedTaskRuntimeId: string | null;
    lastClaimedTaskStatus: string | null;
    lastClaimedAt: string | null;
    lastTerminalTaskId: string | null;
    lastTerminalTaskKind: string | null;
    lastTerminalTaskRuntimeId: string | null;
    lastTerminalTaskStatus: string | null;
    lastTerminalAt: string | null;
  };
  runtimeHealthEvidence: LocalRuntimeHealthEvidenceRecord;
  recoveryEvidence: LocalRuntimeRecoveryEvidenceRecord;
  capabilityCoverage: Record<string, boolean>;
  providerCoverage: LocalRuntimeProviderCoverageRecord[];
  cliDevices: Array<{
    id: string;
    name: string;
    status: 'online' | 'offline' | 'disabled';
    providers: Array<{ id: string; detected: boolean; ready: boolean; isDefault: boolean }>;
  }>;
  configurationEvidence: LocalRuntimeConfigurationEvidenceRecord;
  pendingKinds: string[];
  blockers: string[];
  nextActions: string[];
  runbook: LocalRuntimeHandoffRunbookRecord;
  supportSummary: LocalRuntimeSupportSummaryRecord;
  supportBundle: LocalRuntimeSupportBundleRecord;
  checkedAt: string;
};

export type LocalRuntimeHealthEvidenceRecord = {
  provider: 'local_runtime_health_evidence';
  safeToShare: boolean;
  status: 'ready' | 'stale' | 'offline' | 'not_registered' | string;
  staleAfterSeconds: number;
  runtimeCount: number;
  onlineRuntimeCount: number;
  freshRuntimeCount: number;
  latestRuntimeId: string | null;
  latestRuntimeStatus: string | null;
  latestHeartbeatAt: string | null;
  latestHeartbeatAgeSeconds: number | null;
  latestHeartbeatFresh: boolean;
};

export type LocalRuntimeRecoveryEvidenceRecord = {
  provider: 'local_runtime_recovery_evidence';
  safeToShare: boolean;
  status: 'action_required' | 'no_action_required' | string;
  primaryBlocker: string | null;
  primaryAction: string;
  actionCount: number;
  actions: string[];
  nextStepId: string | null;
  nextStepDetail: string | null;
  healthStatus: string;
  doctorUploaded: boolean;
  daemonRunning: boolean;
  launchAgentInstalled: boolean;
};

export type LocalRuntimeSupportSummaryRecord = {
  provider: 'local_runtime_support_summary';
  safeToShare: boolean;
  redactionPolicy: string;
  containsSecrets: boolean;
  overallStatus: 'ready' | 'blocked' | string;
  blockerCount: number;
  firstBlocker: string | null;
  runbookProgress: string;
  nextStepId: string | null;
  recentActivity: boolean;
  providerCount: number;
  providerValidationPassedCount: number;
  checkedAtHint: string;
};

export type LocalRuntimeConfigurationEvidenceRecord = {
  provider: 'local_runtime_configuration_evidence';
  safeToShare: boolean;
  containsSkillContent: boolean;
  status: 'configured' | 'incomplete' | string;
  virtualTeamCount: number;
  virtualEmployeeCount: number;
  skillCount: number;
  roleSkillBindingCount: number;
  latestConfiguredAt: string | null;
  missingRequirements: string[];
  recentChanges: Array<{
    auditEventId: string;
    action: string;
    entityType: string;
    entityId: string | null;
    changedAt: string;
    metadataSummary: {
      channelId: string | null;
      virtualTeamId: string | null;
      role: string | null;
      changedFields: string[];
      changedFieldCount: number;
      contentChanged: boolean | null;
      plaintextSecretStored: boolean | null;
      skillCount: number;
    };
  }>;
};

export type LocalRuntimeSupportBundleRecord = {
  provider: 'local_runtime_support_bundle';
  bundleSchemaVersion: number;
  safeToShare: boolean;
  redactionPolicy: string;
  containsSecrets: boolean;
  redactionChecks: Array<{
    id: string;
    status: 'passed' | 'failed' | 'warning' | string;
    detail: string;
  }>;
  supportTicket: {
    status: 'open' | 'closed' | string;
    severity: 'ready' | 'setup_required' | 'operator_attention' | string;
    owner: 'workspace_admin' | 'local_runtime_operator' | string;
    issueCode: string;
    title: string;
    nextStepId: string | null;
    recommendedAction: string;
  };
  handoffChecklist: Array<{
    id: string;
    label: string;
    status: 'passed' | 'failed' | 'warning' | string;
    detail: string;
  }>;
  summary: LocalRuntimeSupportSummaryRecord;
  runbook: {
    version: number;
    progress: string;
    nextStepId: string | null;
    requiredStepCount: number;
    doneRequiredStepCount: number;
    attentionStepCount: number;
    pendingStepCount: number;
  };
  providers: Array<{
    providerId: string;
    label: string;
    capabilities: string[];
    status: 'done' | 'pending' | 'attention' | 'optional' | string;
    detail: string;
    credentialPolicy: string;
    credentialEnv: string | null;
    validationPassed: boolean;
    validationCheckIds: string[];
    storage: {
      localPath: string;
      serverPersistence: 'status_and_env_reference_only' | string;
      secretStorage: 'user_local_environment' | 'no_secret_required' | string;
    };
  }>;
  commands: Array<{
    stepId: string;
    status: 'done' | 'pending' | 'attention' | 'optional' | string;
    detail: string;
    commandTemplate: string;
  }>;
  activity: {
    recentActivity: boolean;
    lastClaimedTaskId: string | null;
    lastClaimedTaskStatus: string | null;
    lastTerminalTaskId: string | null;
    lastTerminalTaskStatus: string | null;
  };
  runtimeHealthEvidence: LocalRuntimeHealthEvidenceRecord;
  recoveryEvidence: LocalRuntimeRecoveryEvidenceRecord;
  configurationEvidence: LocalRuntimeConfigurationEvidenceRecord;
  exportPolicy: {
    allowedRoles: string[];
    currentRole: string | null;
    roleAllowed: boolean;
    canExport: boolean;
    exportSource: 'web_squads' | string;
    cooldownActive: boolean;
    cooldownSeconds: number;
    retryAfterSeconds: number;
    nextAllowedAt: string | null;
    deniedAuditAction: string;
    rateLimitedAuditAction: string;
  };
  exportEvidence?: {
    auditEventId: string;
    action: 'agent_runtime.support_bundle_exported' | string;
    entityType: string;
    entityId: string | null;
    exportSource: 'runtime_cli' | 'web_squads' | string;
    exportedAt: string;
    notificationIds: string[];
    notificationCount: number;
    deliveryJobIds: string[];
    deliveryJobCount: number;
  };
  lastExportEvidence: {
    auditEventId: string;
    action: 'agent_runtime.support_bundle_exported' | string;
    entityType: string;
    entityId: string | null;
    exportSource: 'runtime_cli' | 'web_squads' | string;
    exportedAt: string;
    notificationIds: string[];
    notificationCount: number;
    deliveryJobIds: string[];
    deliveryJobCount: number;
  } | null;
  lastDeniedExportEvidence: {
    auditEventId: string;
    action: 'agent_runtime.support_bundle_export_denied' | string;
    role: string | null;
    reason: string | null;
    requestedAction: string | null;
    deniedAt: string;
  } | null;
  lastRateLimitedExportEvidence: {
    auditEventId: string;
    action: 'agent_runtime.support_bundle_export_rate_limited' | string;
    entityType: string;
    entityId: string | null;
    exportSource: 'runtime_cli' | 'web_squads' | string;
    reason: string | null;
    requestedAction: string | null;
    retryAfterSeconds: number;
    cooldownSeconds: number;
    lastExportAuditEventId: string | null;
    lastExportedAt: string | null;
    rateLimitedAt: string;
  } | null;
};

export type LocalRuntimeHandoffRunbookRecord = {
  provider: 'local_runtime_handoff_runbook';
  version: number;
  secretPolicy: 'placeholder_only';
  summary: {
    stepCount: number;
    requiredStepCount: number;
    doneStepCount: number;
    doneRequiredStepCount: number;
    attentionStepCount: number;
    pendingStepCount: number;
    optionalStepCount: number;
    nextStepId: string | null;
    nextStepDetail: string | null;
  };
  providerConfigDrafts: Array<{
    providerId: string;
    label: string;
    capabilities: string[];
    runbookStepId: string;
    credentialMode: 'none' | 'local_env' | string;
    credentialPolicy: 'local_env_reference_only' | 'no_secret_required' | string;
    credentialEnv: string | null;
    storage: {
      localPath: string;
      serverPersistence: 'status_and_env_reference_only' | string;
      secretStorage: 'user_local_environment' | 'no_secret_required' | string;
    };
    settingDefaults: Record<string, string>;
    configPreview: {
      version: 1;
      providers: Record<
        string,
        {
          providerId: string;
          credentialMode: string;
          credentialEnv?: string;
          settings: Record<string, string>;
          updatedAt: string;
        }
      >;
    };
    validationChecks: Array<{
      id: string;
      status: 'passed' | 'failed' | 'warning' | string;
      detail: string;
    }>;
    status: 'done' | 'pending' | 'attention' | 'optional' | string;
    detail: string;
  }>;
  steps: Array<{
    id: string;
    category: 'runtime' | 'provider' | 'daemon' | 'diagnostics' | string;
    required: boolean;
    commandTemplate: string;
    placeholders: string[];
    status: 'done' | 'pending' | 'attention' | 'optional' | string;
    detail: string;
  }>;
};

export type LocalRuntimeProviderCoverageRecord = {
  providerId: string;
  capabilities: string[];
  runtimeId?: string;
  runtimeName?: string;
  configured: boolean;
  credentialMode?: 'none' | 'local_env';
  credentialEnv?: string;
  credentialAvailable?: boolean;
  settingKeys: string[];
  profiles?: Array<{
    id: string;
    displayName: string;
    commandName: string;
    fixedArgs: string[];
    enabled: boolean;
    isDefault: boolean;
  }>;
  updatedAt?: string;
};

export type LocalRuntimeDiagnosticReport = {
  generatedAt: string;
  daemon?: {
    running?: boolean;
    stale?: boolean;
  };
  launchAgent?: {
    label?: string;
    installed?: boolean;
    plistPath?: string;
  };
  api?: {
    reachable?: boolean;
    status?: number | null;
    message?: string;
  };
  nextActions?: string[];
};

export type TelegramConnectStartRecord = {
  provider: 'telegram_connect';
  status: 'started';
  mode: 'bot_command';
  botUsername: string;
  command: string;
  word: string;
  expiresAt: string;
  credentialReference: string;
  instructions: string[];
  plaintextCredentialIncluded: false;
  ttlMinutes: number;
};

export type TelegramConnectPollRecord = {
  provider: 'telegram_connect';
  status: 'blocked' | 'pending' | 'connected';
  mode: 'bot_command';
  botUsername: string;
  command: string;
  credentialReference: string;
  plaintextCredentialIncluded: false;
  result: string;
  credentialEnvAvailable?: boolean;
  message?: string;
  lastUpdateId?: number | null;
  chat?: {
    id: string;
    title: string;
    type: string | null;
    username: string | null;
  };
  channel: ChannelRecord | null;
};

export type VirtualTeamRecord = NonNullable<ChannelRecord['virtualTeam']> & {
  workspaceId: string;
  channelId: string;
  description: string | null;
  styleGuide: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InspirationItemRecord = {
  archivedAt: string|null;
  id: string;
  workspaceId: string;
  sourceType: 'manual' | 'url' | 'note';
  sourceUrl: string | null;
  platform: string | null;
  authorName: string | null;
  title: string;
  content: string;
  hook: string | null;
  category: string | null;
  topic: string | null;
  tags: string[];
  metricsSnapshot?: Record<string, unknown> | null;
  capturedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type ContentSourceMonitorRecord = {
  id: string;
  workspaceId: string;
  name: string;
  kind: 'url' | 'keyword' | 'rss';
  status: 'enabled' | 'paused';
  sourceUrl: string | null;
  query: string | null;
  platform: string | null;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunMessage: string | null;
  lastInspirationItemId: string | null;
  runCount: number;
  settings: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type ContentSourceMonitorRunRecord = {
  provider: 'content_source_monitor_run';
  mode: 'manual_run_once';
  monitor: ContentSourceMonitorRecord;
  inspirationItem: InspirationItemRecord;
  guardrails: string[];
};

export type GithubTrendingPeriod = 'daily' | 'weekly' | 'monthly';

export type SocialTrendStatus = 'fire' | 'hot' | 'normal' | 'cooling' | 'stopped';

export type SocialTrendingItemRecord = {
  rank: number;
  tweetId: string;
  authorHandle: string;
  displayName: string;
  content: string;
  url: string;
  status: SocialTrendStatus;
  viewsPerMin: number;
  publishTime: string | null;
  followersCount: number;
  currentStats: {
    viewCount: number;
    likeCount: number;
    retweetCount: number;
    replyCount: number;
  };
  snapshotCount: number;
  lastCheckTime: string | null;
  tweetAge: string | null;
  hotCount: number;
  history: number[];
};

export type SocialTrendingRecord = {
  updatedAt: string | null;
  scanCount: number;
  effectiveHours: number;
  items: SocialTrendingItemRecord[];
  total: number;
  page: number;
  pageSize: number;
  stats: {
    burst: number;
    rising: number;
    stable: number;
    cool: number;
    total: number;
    totalAll: number;
  };
  source: {
    id: 'tl1';
    label: string;
    url: string;
    status: 'available';
  };
  query: {
    page: number;
    pageSize: number;
    hours: number;
    maxFollowers: number;
    minHotCount: number;
  };
  fetchedAt: string;
};

export type GithubTrendingItemRecord = {
  rank: number;
  owner: string;
  name: string;
  url: string;
  description: string;
  language: string | null;
  totalStars: number;
  forks: number;
  starsPeriod: number;
  date: string | null;
  mainFunction: string | null;
  techFeatures: string | null;
  useCases: string | null;
  isAi: boolean;
  importedAt: string | null;
  sources: Array<'github' | 'tl1'>;
};

export type GithubTrendingRecord = {
  items: GithubTrendingItemRecord[];
  latestDate: string | null;
  availableDates: Array<{ date: string; count: number; aiCount: number }>;
  languages: string[];
  stats: {
    totalProjects: number;
    collectedDays: number;
    aiProjects: number;
  };
  sources: Array<{
    id: 'github' | 'tl1';
    label: string;
    url: string;
    status: 'available' | 'unavailable';
    itemCount: number;
    message: string | null;
  }>;
  fetchedAt: string;
  query: {
    period: GithubTrendingPeriod;
    date?: string;
    language?: string;
    search?: string;
    aiOnly: boolean;
  };
  periodLabel: 'today' | 'this week' | 'this month';
};

export type TopicCandidateRecord = {
  id: string;
  workspaceId: string;
  recommendationRunId: string;
  title: string;
  angle: string;
  hook: string;
  category: string | null;
  score: number;
  sourceInspirationIds: string[];
  createdTopicId: string | null;
  createdAt: string;
};

export type RecommendationRunRecord = {
  id: string;
  workspaceId: string;
  input: unknown;
  provider: string;
  model: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  failureReason: string | null;
  retrievedInspirationIds: string[];
  cost: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  topicCandidates: TopicCandidateRecord[];
};

export type TopicRecord = {
  id: string;
  workspaceId: string;
  title: string;
  angle: string | null;
  category: string | null;
  sourceType: string;
  sourceUrl: string | null;
  sourceNote: string | null;
  targetPlatforms: string[];
  evaluation: TopicEvaluationRecord | null;
  evaluatedAt: string | null;
  status: 'idea' | 'planning' | 'archived';
  createdAt: string;
  updatedAt: string;
};

export type TopicEvaluationRecord = {
  provider: string;
  model: string;
  value: {
    level: 'high' | 'medium' | 'low';
    score: number;
    reason: string;
  };
  summary: string;
  whyNow: string;
  audience: string[];
  recommendedPlatforms: string[];
  contentFormat: string;
  coreAngle: string;
  hook: string;
  materialNeeds: string[];
  risks: string[];
  nextStep: string;
  evaluatedAt: string;
};

export type TopicDraftRecord = {
  provider: string;
  model: string;
  title: string;
  sourceType: string;
  sourceUrl: string | null;
  angle: string;
  sourceNote: string;
  targetPlatforms: string[];
  categorySuggestion: string;
  confidence: {
    sourceType: 'high' | 'medium' | 'low';
    title: 'high' | 'medium' | 'low';
    platforms: 'high' | 'medium' | 'low';
  };
};

export type TopicPerformanceRecord = {
  provider: 'manual_topic_performance';
  source: 'publish_metric_snapshots';
  topicCount: number;
  trackedPublishJobCount: number;
  topics: Array<{
    topic: Pick<TopicRecord, 'id' | 'title' | 'angle' | 'category'>;
    projects: Array<{
      id: string;
      title: string;
      contentGoal: ContentGoalRecord;
      series: { id: string; name: string } | null;
    }>;
    projectCount: number;
    publishJobCount: number;
    snapshotCount: number;
    totals: {
      impressions: number;
      engagements: number;
      clicks: number;
      shares: number;
      comments: number;
      saves: number;
    };
    engagementRate: number;
    latestSnapshotAt: string;
    recommendationSeed: string;
    topPublishJobs: Array<{
      publishJobId: string;
      publishPackageTitle: string;
      channelPlatform: string | null;
      impressions: number;
      engagements: number;
      engagementRate: number;
      snapshotAt: string;
    }>;
  }>;
};

export type WeeklyReviewRecord = {
  provider: 'manual_weekly_review';
  source: 'publish_metric_snapshots';
  windowStart: string;
  windowEnd: string;
  trackedPublishJobCount: number;
  topicCount: number;
  totals: {
    impressions: number;
    engagements: number;
    clicks: number;
    shares: number;
    comments: number;
    saves: number;
  };
  engagementRate: number;
  summary: string;
  winningTopics: TopicPerformanceRecord['topics'];
  attentionTopics: TopicPerformanceRecord['topics'];
  recommendedActions: string[];
  operatingActions: Record<'test' | 'amplify' | 'stabilize', Array<{
    topicId: string;
    projectId: string | null;
    title: string;
    rationale: string;
  }>>;
};

export type DistributionPerformanceRecord = {
  provider: 'manual_distribution_performance';
  source: 'publish_metric_snapshots';
  trackedPublishJobCount: number;
  platformCount: number;
  channelCount: number;
  platforms: Array<{
    platform: string;
    publishJobCount: number;
    snapshotCount: number;
    totals: WeeklyReviewRecord['totals'];
    engagementRate: number;
    latestSnapshotAt: string;
    recommendationSeed: string;
  }>;
  channels: Array<{
    channel: {
      id: string;
      platform: string;
      accountName: string;
      accountHandle: string | null;
    };
    publishJobCount: number;
    snapshotCount: number;
    totals: WeeklyReviewRecord['totals'];
    engagementRate: number;
    latestSnapshotAt: string;
    recommendationSeed: string;
  }>;
};

export type DistributionExperimentRecord = {
  provider: 'manual_distribution_experiments';
  source: 'distribution_performance';
  trackedPublishJobCount: number;
  experimentCount: number;
  summary: string;
  recommendedActions: string[];
  experiments: Array<{
    id: string;
    scope: 'channel' | 'platform';
    platform: string;
    channel: {
      id: string;
      platform: string;
      accountName: string;
      accountHandle: string | null;
    } | null;
    confidence: 'early_signal' | 'directional';
    engagementRate: number;
    totals: WeeklyReviewRecord['totals'];
    styleExperiment: string;
    postingTimeExperiment: string;
    recommendationSeed: string;
    feedbackAction: string;
  }>;
};

export type ContentGoalRecord = 'reach' | 'trust' | 'identity';

export type ContentMixRecord = {
  reach: number;
  trust: number;
  identity: number;
};

export type ContentStrategyRecord = {
  id: string;
  workspaceId: string;
  channelId: string | null;
  scopeKey: string;
  name: string;
  positioning: string;
  audience: string;
  audiencePromise: string;
  contentPillars: string[];
  corePoints: string[];
  voice: string;
  visualStyle: string | null;
  growthStage: 'exploring' | 'amplifying' | 'systemizing' | 'flywheel';
  targetCadencePerWeek: number;
  inventoryBufferDays: number;
  contentMix: ContentMixRecord;
  channel: {
    id: string;
    platform: string;
    accountName: string;
    accountHandle: string | null;
  } | null;
  _count?: { series: number; plans: number };
  createdAt: string;
  updatedAt: string;
};

export type ContentSeriesRecord = {
  id: string;
  workspaceId: string;
  strategyId: string | null;
  name: string;
  description: string | null;
  defaultGoal: ContentGoalRecord;
  status: 'active' | 'paused' | 'completed' | 'archived';
  cadence: string | null;
  tags: string[];
  strategy: ContentStrategyRecord | null;
  _count?: { projects: number; planItems: number };
  createdAt: string;
  updatedAt: string;
};

export type ContentPlanItemRecord = {
  id: string;
  workspaceId: string;
  planId: string;
  seriesId: string | null;
  projectId: string | null;
  goal: ContentGoalRecord;
  title: string;
  brief: string;
  rationale: string;
  targetPlatforms: string[];
  plannedFor: string;
  status: 'proposed' | 'confirmed' | 'created' | 'skipped';
  metadata: Record<string, unknown> | null;
  series: ContentSeriesRecord | null;
  project: ContentProjectRecord | null;
  createdAt: string;
  updatedAt: string;
};

export type ContentPlanRecord = {
  id: string;
  workspaceId: string;
  strategyId: string;
  agentProfileId: string | null;
  title: string;
  periodStart: string;
  periodEnd: string;
  status: 'draft' | 'confirmed' | 'completed' | 'cancelled';
  summary: string;
  mixSnapshot: ContentMixRecord;
  source: Record<string, unknown> | null;
  strategy: ContentStrategyRecord;
  items: ContentPlanItemRecord[];
  createdAt: string;
  updatedAt: string;
};

export type ContentInventoryRecord = {
  provider: 'content_inventory';
  generatedAt: string;
  strategy: ContentStrategyRecord | null;
  totalWorks: number;
  stageCounts: {
    planning: number;
    producing: number;
    review: number;
    ready: number;
    scheduled: number;
    published: number;
  };
  goalCounts: Record<ContentGoalRecord, number>;
  targetMix: ContentMixRecord;
  actualMix: ContentMixRecord;
  inventory: {
    count: number;
    coverageDays: number;
    targetBufferDays: number;
    isBelowTarget: boolean;
  };
  scheduledNextSevenDays: number;
  series: Array<{ id: string; name: string; count: number }>;
  upcomingPlanItems: ContentPlanItemRecord[];
};

export type ContentProjectRecord = {
  id: string;
  workspaceId: string;
  topicId: string;
  title: string;
  brief: string | null;
  status: 'planning' | 'generating' | 'editing' | 'reviewing' | 'approved' | 'failed' | 'archived';
  agentProfileId: string | null;
  agentMode: string | null;
  currentStage: 'brief' | 'script' | 'assets' | 'preview' | 'final' | 'package' | 'release' | null;
  stageMetadata: Record<string, unknown> | null;
  contentGoal: ContentGoalRecord;
  seriesId: string | null;
  series: ContentSeriesRecord | null;
  plannedFor: string | null;
  contentHypothesis: string | null;
  archivedAt: string | null;
  archiveReason: string | null;
  archivePreviousStatus: string | null;
  planItem: {
    id: string;
    planId: string;
    status: ContentPlanItemRecord['status'];
    plannedFor: string;
  } | null;
  createdAt: string;
  updatedAt: string;
  topic: TopicRecord;
  variants: ContentVariantRecord[];
  aiTaskRuns: Array<{ id: string; status: string; capability: string; createdAt: string }>;
  assets: AssetRecord[];
  /** 定稿 & revision request fields (docs/02-domain/work-release-handoff.md). */
  finalizedAt?: string | null;
  finalizedVersion?: number;
  finalizedVideoVersionId?: string | null;
  finalizedRevisionId?: string | null;
  revisionRequestedAt?: string | null;
  revisionRequestNote?: string | null;
  /** Derived across all publish packages; only present on list responses. */
  release?: WorkReleaseSummary;
  lifecycle?: WorkLifecycle;
};

export type AgentWorkIntakeRecord = {
  provider: 'agent_work_intake';
  stage: 'brief';
  agentId: string;
  conversationId: string | null;
  topic: TopicRecord;
  project: ContentProjectRecord;
  nextActions: string[];
};

export type InspirationWorkIntakeRecord = {
  provider: 'inspiration_work_intake';
  stage: 'brief';
  inspirationItem: InspirationItemRecord;
  topic: TopicRecord;
  project: ContentProjectRecord;
  nextActions: string[];
};

export type ProjectMediaTaskRecord = {
  provider: 'content_project_media_task';
  projectId: string;
  stage: 'voiceover' | 'preview' | 'final_media';
  task: AgentTaskRecord;
  nextActions: string[];
};

export type WorkDetailRecord = {
  provider: 'work_detail';
  work: ContentProjectRecord;
  linkedAgent: {
    agentId: string | null;
    conversationId: string | null;
    source: string;
  };
  currentStage: 'brief' | 'script' | 'assets' | 'preview' | 'final' | 'package' | 'release';
  stageChecklist: Array<{
    key: 'brief' | 'script' | 'assets' | 'preview' | 'final' | 'package' | 'release';
    label: string;
    completed: boolean;
    status: 'done' | 'active' | 'blocked';
    detail: string;
  }>;
  mediaTasks: AgentTaskRecord[];
  assets: AssetRecord[];
  publishPackages: Array<PublishPackageRecord & { jobs: PublishJobRecord[] }>;
  publishJobs: PublishJobRecord[];
  readiness: {
    canReviewAssets?: boolean;
    canGenerateVariants: boolean;
    canCreateMediaTask: boolean;
    canCreatePublishPackage: boolean;
    canRunExternalDelivery: boolean;
    completedMediaTaskCount: number;
    assetCount: number;
    media: {
      total: number;
      video: number;
      image: number;
      audio: number;
      externalUrl: number;
      localFile: number;
    };
  };
  nextActions: string[];
};

export type AssetRecord = {
  id: string;
  workspaceId: string;
  projectId: string | null;
  agentTaskId: string | null;
  agentArtifactId: string | null;
  source: string;
  kind: string;
  filename: string;
  contentType: string;
  byteSize: number;
  storageMode: string;
  storageUrl: string | null;
  metadata: Record<string, unknown> | null;
  role: string;
  reviewStatus: 'pending' | 'approved' | 'rejected';
  recipeId: string | null;
  recipeVersion: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentInputAttachmentRecord = {
  id: string;
  filename: string;
  contentType: string;
  byteSize: number;
  source: 'agent_input';
  kind: string;
  createdAt: string;
};

export type AiTaskRunRecord = {
  id: string;
  workspaceId: string;
  projectId: string | null;
  providerId: string | null;
  promptTemplateId: string | null;
  capability: string;
  model: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  input: unknown;
  output: unknown;
  cost: string | null;
  failureReason: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  project: {
    id: string;
    title: string;
    status: string;
  } | null;
  provider: {
    id: string;
    name: string;
    type: string;
    enabled: boolean;
    healthStatus?: 'healthy' | 'disabled' | 'misconfigured';
    secretStatus?: 'not_configured' | 'configured' | 'rotation_required';
  } | null;
  promptTemplate: {
    id: string;
    key: string;
    version: number;
  } | null;
};

export type AiTaskRunDiagnosticsRecord = {
  provider: 'ai_task_run_diagnostics';
  run: AiTaskRunRecord;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  recommendedActions: string[];
  timeline: {
    auditEvents: AuditEventRecord[];
  };
};

export type AiTaskRunRetryRecord = {
  provider: 'ai_task_run_retry';
  originalRun: AiTaskRunRecord;
  retryRun: AiTaskRunRecord;
  project: ContentProjectRecord;
};

export type AiProviderRecord = {
  id: string;
  workspaceId: string;
  name: string;
  type: string;
  enabled: boolean;
  defaultModel: string | null;
  healthStatus: 'healthy' | 'disabled' | 'misconfigured';
  healthMessage: string | null;
  lastHealthCheckAt: string | null;
  secretStatus: 'not_configured' | 'configured' | 'rotation_required';
  secretLabel: string | null;
  secretLastUpdatedAt: string | null;
  dailyRunLimit: number | null;
  monthlyCostLimit: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AiProviderRouteRecord = {
  id: string;
  workspaceId: string;
  capability: string;
  providerId: string;
  model: string;
  enabled: boolean;
  priority: number;
  createdAt: string;
  updatedAt: string;
  provider: AiProviderRecord;
};

export type AiProviderReadinessRecord = {
  provider: 'ai_provider_readiness';
  summary: {
    providerCount: number;
    readyCount: number;
    stagedCount: number;
    blockedCount: number;
    liveInvocationReady: boolean;
  };
  providers: Array<{
    providerId: string;
    providerName: string;
    providerType: string;
    status: 'ready' | 'staged' | 'blocked';
    enabled: boolean;
    healthStatus: AiProviderRecord['healthStatus'];
    secretStatus: AiProviderRecord['secretStatus'];
    credentialEnvName: string | null;
    credentialEnvAvailable: boolean;
    rolloutGateEnv: string | null;
    rolloutGateEnabled: boolean;
    liveInvocationReady: boolean;
    route: null | {
      id: string;
      capability: string;
      model: string;
      enabled: boolean;
      priority: number;
    };
    blockers: string[];
    checks: Array<{ key: string; label: string; passed: boolean }>;
  }>;
  runbook: string[];
};

export type PromptTemplateRecord = {
  id: string;
  workspaceId: string;
  key: string;
  version: number;
  content: string;
  createdAt: string;
};

export type AiModelCatalogRecord = {
  id: string;
  providerType: string;
  capability: string;
  label: string;
  status: string;
  costUnit: string;
};

export type AiConsoleSummaryRecord = {
  totals: {
    providers: number;
    enabledProviders: number;
    promptTemplates: number;
    taskRuns: number;
    failedRuns: number;
    runningRuns: number;
    totalCost: string;
  };
  modelCatalog: AiModelCatalogRecord[];
  recentRuns: AiTaskRunRecord[];
};

export type AiCostLedgerEntryRecord = {
  id: string;
  workspaceId: string;
  taskRunId: string;
  providerId: string | null;
  capability: string;
  model: string;
  amount: string;
  currency: string;
  unit: string;
  quantity: number;
  source: string;
  createdAt: string;
  provider: AiProviderRecord | null;
  taskRun: AiTaskRunRecord;
};

export type ContentVariantRecord = {
  id: string;
  workspaceId: string;
  projectId: string;
  platform: string;
  title: string;
  body: string;
  status: 'draft' | 'editing' | 'ready_for_review' | 'approved';
  currentVersionId: string | null;
  createdAt: string;
  updatedAt: string;
  versions: Array<{
    id: string;
    variantId: string;
    title: string;
    body: string;
    editorNote: string | null;
    createdAt: string;
  }>;
};

export type ContentValidationRecord = {
  id: string;
  workspaceId: string;
  variantId: string;
  platform: string;
  status: 'passed' | 'warning' | 'blocked';
  checklist: Array<{ key: string; label: string; passed: boolean }>;
  issues: Array<{ severity: 'warning' | 'blocked'; message: string }> | null;
  validatedAt: string;
};

export type PublishPackageRecord = {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  status: 'draft' | 'ready' | 'archived';
  summary: string | null;
  archivedAt: string | null;
  archiveReason: string | null;
  archivePreviousStatus: string | null;
  packageItems: Array<{
    variantId: string;
    variantVersionId?: string | null;
    productionTaskId?: string | null;
    platform: string;
    title: string;
    body: string;
    reviewStatus: string;
    validationStatus: string;
    manualChecklist: string[];
    media: Array<{
      assetId: string;
      kind: string;
      filename: string;
      contentType: string;
      byteSize: number;
      storageMode: string;
      storageUrl: string | null;
      deliveryMode: 'external_url' | 'manual_upload' | 'unavailable';
      metadata: Record<string, unknown> | null;
    }>;
    mediaStatus: 'ready' | 'manual_upload' | 'missing';
  }>;
  checklist: Array<{ key: string; label: string; passed: boolean }>;
  createdAt: string;
  updatedAt: string;
  project: {
    id: string;
    title: string;
    status: string;
  };
  jobs: Array<{
    id: string;
    status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
    provider: string;
    scheduledFor: string;
    failureReason: string | null;
    releaseUrl: string | null;
    externalId: string | null;
    manualChecklist: string[] | null;
    manualNote: string | null;
    publishedAt: string | null;
  }>;
};

export type PublishJobRecord = {
  id: string;
  workspaceId: string;
  publishPackageId: string;
  channelId: string | null;
  retryOfJobId?: string | null;
  rootJobId?: string | null;
  platform?: string | null;
  targetAccount?: string | null;
  nativeUrl?: string | null;
  status: 'scheduled' | 'publishing' | 'published' | 'failed' | 'cancelled';
  provider: string;
  scheduledFor: string;
  failureReason: string | null;
  releaseUrl: string | null;
  externalId: string | null;
  manualChecklist: string[] | null;
  manualNote: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  publishPackage: {
    id: string;
    projectId: string | null;
    title: string;
    status: string;
  };
  channel: ChannelRecord | null;
};

export type PublishMetricSnapshotRecord = {
  id: string;
  workspaceId: string;
  publishJobId: string;
  impressions: number;
  engagements: number;
  clicks: number;
  shares: number;
  comments: number;
  saves: number;
  source: string;
  note: string | null;
  snapshotAt: string;
  createdAt: string;
  updatedAt: string;
  publishJob: PublishJobRecord;
};

export type PublishMetricsSummaryRecord = {
  provider: 'manual_publish_metrics';
  source: 'latest_snapshot_per_publish_job';
  snapshotCount: number;
  trackedJobCount: number;
  totals: {
    impressions: number;
    engagements: number;
    clicks: number;
    shares: number;
    comments: number;
    saves: number;
  };
  engagementRate: number;
  variantComparisons: Array<{
    variantId: string | null;
    platform: string;
    platformName: string;
    title: string;
    publishJobId: string;
    publishPackageId: string;
    publishPackageTitle: string;
    channel: {
      id: string;
      accountName: string;
      accountHandle: string | null;
    } | null;
    impressions: number;
    engagements: number;
    clicks: number;
    shares: number;
    comments: number;
    saves: number;
    engagementRate: number;
    snapshotAt: string;
  }>;
  topJobs: PublishMetricSnapshotRecord[];
};

export type PublishingCalendarRecord = {
  windowStart: string;
  windowEnd: string;
  days: Array<{
    date: string;
    scheduled: number;
    published: number;
    failed: number;
    cancelled: number;
    jobs: PublishJobRecord[];
  }>;
};

export type PublishingChannelHealthRecord = {
  totals: {
    ready: number;
    manual_ready: number;
    needs_reconnect: number;
    disabled: number;
    attention: number;
    blocking: number;
  };
  channels: Array<{
    channel: {
      id: string;
      platform: string;
      accountName: string;
      accountHandle: string | null;
      connectionMode: ChannelRecord['connectionMode'];
      publishingMode: ChannelRecord['publishingMode'];
      authStatus: ChannelRecord['authStatus'];
      credential: ChannelRecord['credential'];
      virtualTeamName: string | null;
    };
    status: 'ready' | 'manual_ready' | 'needs_reconnect' | 'disabled' | 'attention';
    blocking: boolean;
    checks: Array<{ key: string; label: string; passed: boolean }>;
    recommendedActions: string[];
    recentJobs: {
      total: number;
      failed: number;
      lastStatus: PublishJobRecord['status'] | null;
    };
  }>;
};

export type PublishingAdapterCheckRecord = {
  id: string;
  workspaceId: string;
  channelId: string | null;
  platform: string;
  adapter: string;
  status: 'ready' | 'manual_only' | 'reconnect_required' | 'disabled' | 'unsupported';
  tokenRefreshReady: boolean;
  externalDeliveryReady: boolean;
  dryRun: boolean;
  message: string;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  createdAt: string;
  channel?: ChannelRecord | null;
};

export type PublishingAdapterCheckRunRecord = {
  provider: 'publishing_adapter_dry_run';
  checked: number;
  checks: PublishingAdapterCheckRecord[];
};

export type PublishingProviderPreflightRecord = {
  id: string;
  workspaceId: string;
  publishJobId: string;
  channelId: string | null;
  platform: string | null;
  adapter: string;
  status: 'ready' | 'manual_only' | 'reconnect_required' | 'disabled' | 'package_not_ready' | 'unsupported';
  tokenRefreshReady: boolean;
  externalDeliveryReady: boolean;
  payloadReady: boolean;
  dryRun: boolean;
  message: string;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  runbook: {
    mode?: string;
    provider?: string;
    adapter?: string;
    platform?: string | null;
    externalDeliveryReady?: boolean;
    tokenRefreshRequired?: boolean;
    tokenRefreshReady?: boolean;
    packageStatus?: string;
    payload?: {
      itemCount?: number;
      titles?: string[];
      bodyBytes?: number;
    };
    payloadPlan?: {
      kind: string;
      endpointHint: string;
      requiredFields: string[];
      optionalFields: string[];
      mediaPolicy: string;
      preview: {
        itemCount: number;
        titleBytes: number;
        bodyBytes: number;
        textBytes: number;
        hasMedia: boolean;
      };
      notes: string[];
    };
    providerCatalog?: {
      rolloutStage: string;
      contentTypes: string[];
      publishingSurfaces: string[];
      assetRequirements: string[];
      limits: string[];
    } | null;
    providerImplementation?: {
      family: ChannelProviderRecord['implementation']['family'];
      phase: ChannelProviderRecord['implementation']['phase'];
      status: ChannelProviderRecord['implementation']['status'];
      nextAction: string;
      smokeStrategy: ChannelProviderRecord['implementation']['smokeStrategy'];
    } | null;
    providerExecutionPlan?: {
      rank: number;
      currentBoundary: 'manual_package' | 'controlled_dry_run' | 'real_rollout_candidate';
      nextMilestone: string;
      recommendedAction: string;
      smokeStrategy: ChannelProviderRecord['implementation']['smokeStrategy'];
      blockers: string[];
    } | null;
    steps?: string[];
  };
  createdAt: string;
  publishJob?: PublishJobRecord;
  channel?: ChannelRecord | null;
};

export type PublishingProviderPreflightRunRecord = {
  provider: 'publishing_provider_preflight';
  preflight: PublishingProviderPreflightRecord;
};

export type PublishingRealDeliveryReadinessRecord = {
  provider: 'publishing_real_delivery_readiness';
  summary: {
    providerCount: number;
    configuredChannelCount: number;
    readyChannelCount: number;
    blockerCount: number;
    realNetworkDeliveryEnabled: boolean;
  };
  providers: Array<{
    platform: string;
    providerName: string;
    adapter: string;
    rolloutGateEnv: string;
    rolloutGateEnabled: boolean;
    credentialSettingKey: string;
    status: 'not_configured' | 'ready' | 'blocked';
    channelCount: number;
    readyChannelCount: number;
    blockerCount: number;
    oauthApp: null | {
      status: 'not_configured' | 'partial' | 'configured';
      env: Array<{
        key: string;
        label: string;
        configured: boolean;
        secret: boolean;
      }>;
      blockers: string[];
      plaintextIncluded: false;
      note: string;
    };
    channels: Array<{
      channelId: string;
      accountName: string;
      accountHandle: string | null;
      authStatus: string;
      publishingMode: string;
      credentialStatus: string;
      credentialReference: string | null;
      credentialReferenceConfigured: boolean;
      credentialEnvAvailable: boolean;
      rolloutGateEnabled: boolean;
      ready: boolean;
      blockers: string[];
      checks: Array<{ key: string; label: string; passed: boolean }>;
    }>;
    runbook: string[];
  }>;
};

export type PublishingExternalDeliveryRunRecord = {
  provider: 'publishing_external_delivery_dry_run' | 'publishing_external_delivery_safe_skip';
  delivery: {
    adapter: string;
    platform: string;
    dryRun: boolean;
    mode: string;
    realDeliveryReady: boolean;
    status: 'published' | 'failed';
    message: string;
    providerRequest?: {
      adapter?: string;
      platform?: string | null;
      channelId?: string | null;
      accountHandle?: string | null;
      plaintextCredentialIncluded?: boolean;
      payloadPlan?: {
        kind: string;
        endpointHint: string;
        requiredFields: string[];
        optionalFields: string[];
        mediaPolicy: string;
        preview: {
          itemCount: number;
          titleBytes: number;
          bodyBytes: number;
          textBytes: number;
          hasMedia: boolean;
        };
        notes: string[];
      };
      providerImplementation?: PublishingProviderPreflightRecord['runbook']['providerImplementation'];
      providerExecutionPlan?: PublishingProviderPreflightRecord['runbook']['providerExecutionPlan'];
      credentialReference?: string | null;
      chatId?: string | null;
      missing?: string[];
      mock?: boolean;
      telegramMessageId?: number;
      textBytes?: number;
    };
    providerResponse?: {
      category: string;
      retryable: boolean;
      statusCode?: number;
      errorCode?: string;
      retryAfterSeconds?: number;
      message?: string;
    };
    tokenRefresh: {
      status: 'succeeded' | 'skipped';
      attemptedAt: string | null;
      message: string;
    };
    externalId: string;
    releaseUrl: string | null;
    preflight: PublishingProviderPreflightRecord;
  };
  job: PublishJobRecord;
};

export type PublishJobDiagnosticsRecord = {
  job: PublishJobRecord;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  providerContext: {
    adapter: string | null;
    platform: string | null;
    dryRun: boolean | null;
    mode: string | null;
    realDeliveryReady: boolean | null;
    deliveryStatus: string | null;
    plaintextCredentialIncluded: boolean | null;
    providerResponse: {
      category: string | null;
      retryable: boolean | null;
      statusCode: number | null;
      errorCode: string | null;
      retryAfterSeconds: number | null;
      message: string | null;
    } | null;
    providerImplementation: {
      family: ChannelProviderRecord['implementation']['family'] | string | null;
      phase: ChannelProviderRecord['implementation']['phase'] | string | null;
      status: ChannelProviderRecord['implementation']['status'] | string | null;
      nextAction: string | null;
      smokeStrategy: ChannelProviderRecord['implementation']['smokeStrategy'] | string | null;
    } | null;
    providerExecutionPlan: {
      rank: number | null;
      currentBoundary:
        | 'manual_package'
        | 'controlled_dry_run'
        | 'real_rollout_candidate'
        | string
        | null;
      nextMilestone: string | null;
      recommendedAction: string | null;
      smokeStrategy: ChannelProviderRecord['implementation']['smokeStrategy'] | string | null;
      blockers: string[];
    } | null;
  } | null;
  recommendedActions: string[];
  timeline: {
    auditEvents: AuditEventRecord[];
    notifications: NotificationRecord[];
  };
};

type ApiOptions = {
  headers?: Record<string, string>;
  rawBody?: Blob;
  body?: unknown;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  token?: string | null;
  timeoutMs?: number;
  retries?: number;
};

export class ApiError extends Error {
  status: number;
  issues?: Array<{ path: string; message: string }>;

  constructor(message: string, status: number, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.issues = issues;
  }
}

export function getApiBaseUrl() {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (typeof window !== 'undefined') {
    const { hostname, origin, protocol } = window.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    if (!isLocalHost) {
      // On any HTTPS self-hosted or cloud domain, never downgrade to an http:// NEXT_PUBLIC_API_URL (avoids Mixed Content).
      if (protocol === 'https:' && (!configured || configured.startsWith('http://'))) {
        return `${origin}/api`;
      }
      if (!configured) {
        return `${origin}/api`;
      }
    }
  }
  return configured || 'http://localhost:4000';
}

export function getStoredAuthToken() {
  if (typeof window === 'undefined') {
    return null;
  }

  return window.localStorage.getItem(tokenStorageKey);
}

export function getStoredWorkspaceId() {
  if (typeof window === 'undefined') {
    return null;
  }

  return window.localStorage.getItem(workspaceStorageKey);
}

const getResponseCache = new Map<string, { expiresAt: number; value: unknown }>();
const inFlightGets = new Map<string, Promise<unknown>>();

function resolveGetCacheTtlMs(path: string): number {
  const cleanPath = path.split('?')[0] ?? path;
  if (cleanPath === '/auth/me') {
    return 60_000;
  }
  if (/\/(messages|workspace-assistant|diagnostics|preview|status|health|stream|job)/i.test(cleanPath)) {
    return 0;
  }
  if (
    /\/(content-projects|inspiration-items|agent-tasks|trend-digest|content-source-monitors|recommendation-runs|channels|skills|builtin-skills|assets|creation-templates|system-settings|publish-packages|publish-jobs|external-publish-draft|social-trending|platform-trending|github-trending|analytics|runtimes|readiness|notifications|audit-events|virtual-team-roles|topics|jobs|characters)$/.test(cleanPath)
    || /\/character-swap\/(jobs|assets|characters)$/.test(cleanPath)
    || /\/analytics\//.test(cleanPath)
  ) {
    return 12_000;
  }
  return 0;
}

export function clearApiCache(includeAuth = true) {
  if (includeAuth) {
    getResponseCache.clear();
    inFlightGets.clear();
    return;
  }
  for (const key of getResponseCache.keys()) {
    if (!key.endsWith('/auth/me')) {
      getResponseCache.delete(key);
    }
  }
}

export function storeAuthSession(auth: AuthResponse) {
  clearApiCache(true);
  window.localStorage.setItem(tokenStorageKey, auth.token);

  if (auth.workspaceId) {
    window.localStorage.setItem(workspaceStorageKey, auth.workspaceId);
  }
}

export function clearAuthSession() {
  clearApiCache(true);
  window.localStorage.removeItem(tokenStorageKey);
  window.localStorage.removeItem(workspaceStorageKey);
}

export function isLocalApiBaseUrl(baseUrl: string): boolean {
  try {
    const fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const { hostname } = new URL(baseUrl, fallbackOrigin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
  } catch {
    return false;
  }
}

export function getApiTimeoutMessage(baseUrl: string): string {
  return isLocalApiBaseUrl(baseUrl)
    ? '请求超时，请检查本地服务后重试。'
    : '云端服务响应超时，请检查网络连接或代理设置后重试。';
}

function isRetryableNetworkError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return false;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error) {
    return error.name === 'AbortError' || error.message.includes('超时');
  }
  return false;
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const token = options.token === undefined ? getStoredAuthToken() : options.token;
  const method = options.method ?? 'GET';
  const baseUrl = getApiBaseUrl();
  const timeoutMessage = getApiTimeoutMessage(baseUrl);
  const maxAttempts = method === 'GET' ? Math.max(0, options.retries ?? 1) + 1 : 1;
  const cacheTtlMs = method === 'GET' && !options.headers ? resolveGetCacheTtlMs(path) : 0;
  const cacheKey = `${token ?? 'anon'}::${baseUrl}${path}`;

  if (method === 'GET' && !options.headers) {
    if (cacheTtlMs > 0) {
      const cached = getResponseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value as T;
      }
      if (cached) getResponseCache.delete(cacheKey);
    }
    const existing = inFlightGets.get(cacheKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execute = async (): Promise<T> => {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = globalThis.setTimeout(
        () => controller.abort(new Error(timeoutMessage)),
        options.timeoutMs ?? apiRequestTimeoutMs
      );

      try {
        const response = await fetch(`${baseUrl}${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            ...options.headers,
            ...(token ? { authorization: `Bearer ${token}` } : {})
          },
          body: options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
          signal: controller.signal
        });

        const text = await response.text();
        const payload = text ? parsePayload(text) : null;

        if (!response.ok) {
          throw new ApiError(getErrorMessage(payload, response.status), response.status, getIssues(payload));
        }

        if (method === 'GET' && cacheTtlMs > 0) {
          getResponseCache.set(cacheKey, { expiresAt: Date.now() + cacheTtlMs, value: payload });
        } else if (method !== 'GET') {
          clearApiCache(path.startsWith('/auth/'));
        }

        return payload as T;
      } catch (error) {
        const normalizedError = controller.signal.aborted
          ? (controller.signal.reason instanceof Error ? controller.signal.reason : new Error(timeoutMessage))
          : error;

        if (attempt < maxAttempts && isRetryableNetworkError(normalizedError)) {
          await new Promise((resolve) => globalThis.setTimeout(resolve, apiGetRetryDelayMs));
          continue;
        }

        throw normalizedError;
      } finally {
        globalThis.clearTimeout(timeout);
      }
    }

    throw new Error(timeoutMessage);
  };

  if (method === 'GET' && !options.headers) {
    const promise = execute().finally(() => {
      inFlightGets.delete(cacheKey);
    });
    inFlightGets.set(cacheKey, promise);
    return promise;
  }

  return execute();
}

export function getCurrentUser(options?: Pick<ApiOptions, 'timeoutMs'>) {
  return apiRequest<CurrentUserResponse>('/auth/me', options);
}

export type ExternalPublishAssetRecord = {
  id: string;
  filename: string;
  contentType: string;
  byteSize: number;
  sha256: string;
  videoMetadata?: ExternalPublishVideo | null;
};

export type ExternalPublishPackageRecord = {
  id: string;
  title: string;
  createdAt: string;
  packageItems: Array<{
    platform: string;
    title: string;
    body: string;
    account: string;
    channelId: string;
    media: ExternalPublishAssetRecord[];
    cover?: ExternalPublishAssetRecord;
    delivery: 'api' | 'browser';
    options?: { visibility?: 'private' | 'unlisted' | 'public' };
  }>;
  jobs: Array<{
    id: string; platform: string; provider: string; status: PublishJobRecord['status']; nativeUrl: string | null;
    releaseUrl: string | null; externalId: string | null; youtubeUpload?: { phase: string; visibility: string | null } | null;
    facebookReel?: { phase: string } | null;
  }>;
};

export function getExternalPublishDraft(workspaceId: string) {
  return apiRequest<{ record: {
    draft: ExternalPublishDraft; revision: number; media: ExternalPublishAssetRecord[]; cover?: ExternalPublishAssetRecord;
  } | null }>(`/workspaces/${workspaceId}/external-publish-draft`);
}

export function saveExternalPublishDraft(workspaceId: string, input: SaveExternalPublishDraft) {
  return apiRequest<{ revision: number }>(`/workspaces/${workspaceId}/external-publish-draft`, { method: 'PUT', body: input });
}

export function confirmExternalPublishDraft(workspaceId: string, revision: number) {
  return apiRequest<ExternalPublishPackageRecord>(`/workspaces/${workspaceId}/external-publish-draft/confirm`, {
    method: 'POST', body: { revision, confirmation: 'CONFIRM_EXTERNAL_PUBLISH' }
  });
}

export type YouTubeOAuthSettings = {
  configured: boolean;
  source: 'workspace' | 'server' | null;
  clientId: string | null;
  redirectUri: string;
};

export function getYouTubeOAuthSettings(workspaceId: string) {
  return apiRequest<YouTubeOAuthSettings>(`/workspaces/${workspaceId}/youtube/oauth-settings`);
}

export function saveYouTubeOAuthSettings(workspaceId: string, input: { clientId: string; clientSecret: string }) {
  return apiRequest<YouTubeOAuthSettings>(`/workspaces/${workspaceId}/youtube/oauth-settings`, { method: 'PUT', body: input });
}

export function beginYouTubeAuthorization(workspaceId: string, channelId: string) {
  return apiRequest<{ url: string }>(`/workspaces/${workspaceId}/channels/${channelId}/youtube/authorize`, { method: 'POST' });
}

export function beginFacebookPageAuthorization(workspaceId: string, channelId: string) {
  return apiRequest<{ url: string; attemptId: string }>(`/workspaces/${workspaceId}/channels/${channelId}/facebook/authorize`, { method: 'POST' });
}

export function loadAuthorizedFacebookPages(workspaceId: string, channelId: string, attemptId: string) {
  return apiRequest<{ ready: boolean; pages: Array<{ id: string; name: string }> }>(
    `/workspaces/${workspaceId}/channels/${channelId}/facebook/pages/${attemptId}`
  );
}

export function connectAuthorizedFacebookPage(workspaceId: string, channelId: string, attemptId: string, pageId: string) {
  return apiRequest<{ id: string; name: string }>(`/workspaces/${workspaceId}/channels/${channelId}/facebook/connect`, {
    method: 'POST', timeoutMs: 25_000, body: { attemptId, pageId }
  });
}

export function runFacebookReelTask(workspaceId: string, jobId: string, action: 'publish' | 'check') {
  return apiRequest<{ id: string; status: PublishJobRecord['status']; phase: string; externalId: string | null; releaseUrl: string | null }>(
    `/workspaces/${workspaceId}/publish-jobs/${jobId}/facebook/${action}`,
    { method: 'POST', timeoutMs: action === 'publish' ? 210_000 : 45_000,
      ...(action === 'publish' ? { body: { confirmation: 'CONFIRM_FACEBOOK_REEL' } } : {}) }
  );
}

export type YouTubeTaskResult = {
  id: string;
  status: PublishJobRecord['status'];
  phase: string;
  visibility: string | null;
  externalId: string | null;
  releaseUrl: string | null;
};

export function runYouTubeTask(workspaceId: string, jobId: string, action: 'upload' | 'check') {
  return apiRequest<YouTubeTaskResult>(`/workspaces/${workspaceId}/publish-jobs/${jobId}/youtube/${action}`, {
    method: 'POST', timeoutMs: action === 'upload' ? 210_000 : 80_000,
    ...(action === 'upload' ? { body: { confirmation: 'CONFIRM_YOUTUBE_UPLOAD' } } : {})
  });
}

export function listExternalPublishPackages(workspaceId: string) {
  return apiRequest<ExternalPublishPackageRecord[]>(`/workspaces/${workspaceId}/external-publish-packages`);
}

export async function uploadCharacterSwapAsset(workspaceId: string, file: File): Promise<{ workerFile: string; filename: string }> {
  const token = getStoredAuthToken();
  // Plan A: try browser direct-to-S3/RainS3 PUT via short-lived presigned URL first
  // so large videos & sheets bypass Cloudflare's 100s / 100MB proxy limit.
  try {
    const presign = await apiRequest<
      | { enabled: false }
      | { enabled: true; uploadUrl: string; workerFile: string; filename: string; contentType: string }
    >(`/workspaces/${encodeURIComponent(workspaceId)}/character-swap/upload/presign`, {
      method: 'POST',
      token,
      body: {
        filename: file.name || 'upload.bin',
        contentType: file.type || 'application/octet-stream',
        sizeBytes: file.size || 1
      },
      timeoutMs: 15_000
    });
    if (presign.enabled && presign.uploadUrl) {
      const putRes = await fetch(presign.uploadUrl, {
        method: 'PUT',
        body: file,
        signal: AbortSignal.timeout(300_000)
      });
      if (putRes.ok) {
        return { workerFile: presign.workerFile, filename: presign.filename };
      }
    }
  } catch {
    // Gracefully fall back to API-mediated upload when S3 is unconfigured or CORS blocks direct PUT.
  }

  const body = new FormData();
  body.append('file', file);
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/character-swap/upload`, {
    method: 'POST',
    body,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(180_000)
  });
  const text = await response.text();
  const payload = text ? parsePayload(text) : null;
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'message' in payload && typeof (payload as { message?: unknown }).message === 'string'
      ? (payload as { message: string }).message
      : `上传失败 (HTTP ${response.status})`;
    throw new Error(message);
  }
  return payload as { workerFile: string; filename: string };
}

export async function fetchCharacterSwapOutputUrl(workspaceId: string, jobId: string, refresh = false): Promise<string> {
  const token = getStoredAuthToken();
  const suffix = refresh ? '?refresh=1' : '';
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/character-swap/jobs/${encodeURIComponent(jobId)}/output${suffix}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(180_000)
  });
  if (!response.ok) {
    throw new Error(`加载成片失败 (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function fetchCharacterSwapSourceUrl(workspaceId: string, jobId: string, refresh = false): Promise<string | null> {
  const token = getStoredAuthToken();
  const suffix = refresh ? '?refresh=1' : '';
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/character-swap/jobs/${encodeURIComponent(jobId)}/source${suffix}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(60_000)
  }).catch(() => null);
  if (!response?.ok) return null;
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function downloadCharacterSwapOutput(workspaceId: string, jobId: string, filename: string, refresh = false): Promise<string> {
  const url = await fetchCharacterSwapOutputUrl(workspaceId, jobId, refresh);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return url;
}

export async function uploadExternalPublishAsset(workspaceId: string, file: File) {
  const body = new FormData();
  body.append('filename', file.name);
  body.append('file', file);
  const token = getStoredAuthToken();
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/external-publish-draft/assets`, {
    method: 'POST', body, headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(180_000)
  });
  const payload = await response.json();
  if (!response.ok) throw new ApiError(getErrorMessage(payload, response.status), response.status, getIssues(payload));
  return payload as ExternalPublishAssetRecord;
}

export async function fetchExternalPublishAsset(workspaceId: string, assetId: string, signal?: AbortSignal) {
  const token = getStoredAuthToken();
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/external-publish-assets/${assetId}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}, signal
  });
  if (!response.ok) throw new ApiError('Publishing asset unavailable.', response.status);
  return response.blob();
}

export function getSystemSettings(workspaceId: string) {
  return apiRequest<SystemSettingsRecord>(`/workspaces/${workspaceId}/system-settings`);
}

export function updateSystemSettings(
  workspaceId: string,
  input: Partial<SystemSettingsRecord['settings']>
) {
  return apiRequest<SystemSettingsRecord>(`/workspaces/${workspaceId}/system-settings`, {
    method: 'PATCH',
    body: input
  });
}

export function listNotifications(workspaceId: string) {
  return apiRequest<NotificationRecord[]>(`/workspaces/${workspaceId}/notifications`);
}

export function markNotificationsRead(workspaceId: string, notificationIds?: string[]) {
  return apiRequest<{ readCount: number }>(`/workspaces/${workspaceId}/notifications/read`, {
    method: 'POST',
    body: notificationIds ? { notificationIds } : {}
  });
}

export function getNotificationPreferences(workspaceId: string) {
  return apiRequest<NotificationPreferenceRecord>(`/workspaces/${workspaceId}/notification-preferences`);
}

export function updateNotificationPreferences(
  workspaceId: string,
  input: Partial<
    Pick<
      NotificationPreferenceRecord,
      'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
    >
  >
) {
  return apiRequest<NotificationPreferenceRecord>(`/workspaces/${workspaceId}/notification-preferences`, {
    method: 'PATCH',
    body: input
  });
}

export function clearNotificationEmailSuppression(workspaceId: string, input: { userId: string; reason?: string }) {
  return apiRequest<{ provider: 'notification_email_suppression_clear'; preference: NotificationPreferenceRecord }>(
    `/workspaces/${workspaceId}/notification-preferences/email-suppression/clear`,
    {
      method: 'POST',
      body: input
    }
  );
}

export function getNotificationRoutingPreview(workspaceId: string) {
  return apiRequest<NotificationRoutingPreviewRecord>(
    `/workspaces/${workspaceId}/notification-preferences/routing-preview`
  );
}

export function listNotificationDeliveries(workspaceId: string) {
  return apiRequest<NotificationDeliveryJobRecord[]>(`/workspaces/${workspaceId}/notification-deliveries`);
}

export function getNotificationDeliveryDiagnostics(workspaceId: string, deliveryId: string) {
  return apiRequest<NotificationDeliveryDiagnosticsRecord>(
    `/workspaces/${workspaceId}/notification-deliveries/${deliveryId}/diagnostics`
  );
}

export function retryNotificationDelivery(workspaceId: string, deliveryId: string) {
  return apiRequest<NotificationDeliveryRetryRecord>(
    `/workspaces/${workspaceId}/notification-deliveries/${deliveryId}/retry`,
    {
      method: 'POST'
    }
  );
}

export function listNotificationDeliveryProviders(workspaceId: string) {
  return apiRequest<NotificationDeliveryProviderRecord[]>(
    `/workspaces/${workspaceId}/notification-delivery-providers`
  );
}

export function getNotificationDeliveryReadiness(workspaceId: string) {
  return apiRequest<NotificationDeliveryReadinessRecord>(
    `/workspaces/${workspaceId}/notification-delivery-readiness`
  );
}

export function updateNotificationDeliveryProvider(
  workspaceId: string,
  providerId: string,
  input: {
    enabled?: boolean;
    dryRun?: boolean;
    secretStatus?: NotificationDeliveryProviderRecord['secretStatus'];
    secretLabel?: string | null;
    fromEmail?: string | null;
    replyToEmail?: string | null;
  }
) {
  return apiRequest<NotificationDeliveryProviderRecord>(
    `/workspaces/${workspaceId}/notification-delivery-providers/${providerId}`,
    {
      method: 'PATCH',
      body: input
    }
  );
}

export function testNotificationDeliveryProvider(workspaceId: string, providerId: string) {
  return apiRequest<{
    provider: string;
    status: 'delivered' | 'skipped' | 'failed';
    message: string;
    deliveryProvider: NotificationDeliveryProviderRecord;
  }>(`/workspaces/${workspaceId}/notification-delivery-providers/${providerId}/test`, {
    method: 'POST'
  });
}

export function processNotificationDeliveries(
  workspaceId: string,
  input: {
    trigger?: 'manual_api' | 'worker_once' | 'worker_scheduler';
    worker?: string;
    tick?: number;
    startedAt?: string;
  } = {}
) {
  return apiRequest<NotificationDeliveryProcessRecord>(
    `/workspaces/${workspaceId}/notification-deliveries/process`,
    {
      method: 'POST',
      body: input
    }
  );
}

export function getAuditHistoryOptions(workspaceId: string) {
  return apiRequest<import('@maxsocial/shared').AuditHistoryOptions>(`/workspaces/${workspaceId}/audit-history/options`);
}

export function listAuditHistory(workspaceId: string, filters: import('@maxsocial/shared').AuditHistoryFilters) {
  const params = new URLSearchParams({ page: String(filters.page) });
  for (const key of ['search', 'action', 'actorId', 'entityType', 'from', 'to', 'fromAt', 'beforeAt'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  for (const action of filters.searchActions ?? []) params.append('searchActions', action);
  return apiRequest<{ events: Array<AuditEventRecord & { actor: { name: string } | null }>; total: number; pageSize: number }>(
    `/workspaces/${workspaceId}/audit-history?${params}`
  );
}

export function listProductFeedback(workspaceId: string) {
  return apiRequest<import('@maxsocial/shared').ProductFeedbackRecord[]>(`/workspaces/${workspaceId}/product-feedback`);
}

export function createProductFeedback(workspaceId: string, input: import('@maxsocial/shared').ProductFeedbackInput) {
  return apiRequest<import('@maxsocial/shared').ProductFeedbackRecord>(`/workspaces/${workspaceId}/product-feedback`, { method: 'POST', body: input });
}

export function listChannelProviders() {
  return apiRequest<ChannelProviderRecord[]>('/channel-providers', { token: null });
}

export function listChannels(workspaceId: string) {
  return apiRequest<ChannelRecord[]>(`/workspaces/${workspaceId}/channels`);
}

export function createChannel(input: {
  workspaceId: string;
  platform: string;
  accountName: string;
  accountHandle?: string;
  connectionMode: 'oauth' | 'api_key' | 'manual';
  publishingMode: 'automatic' | 'manual_package';
  settings?: Record<string, unknown>;
}) {
  return apiRequest<ChannelRecord>('/channels', {
    method: 'POST',
    body: input
  });
}

export function updateChannel(
  workspaceId: string,
  channelId: string,
  input: {
    accountName?: string;
    accountHandle?: string | null;
    authStatus?: ChannelRecord['authStatus'];
    credentialSecretStatus?: NonNullable<ChannelRecord['credential']>['secretStatus'];
    credentialSecretLabel?: string | null;
    settings?: Record<string, unknown> | null;
  }
) {
  return apiRequest<ChannelRecord>(`/workspaces/${workspaceId}/channels/${channelId}`, {
    method: 'PATCH',
    body: input
  });
}

export function testChannelApi(workspaceId: string, channelId: string) {
  return apiRequest<{
    provider: 'channel_api_test';
    status: 'succeeded' | 'failed';
    mode: string;
    message: string;
    checks: Array<{ key: string; label: string; passed: boolean }>;
    channel: ChannelRecord;
  }>(`/workspaces/${workspaceId}/channels/${channelId}/test`, {
    method: 'POST'
  });
}

export function startTelegramConnect(workspaceId: string) {
  return apiRequest<TelegramConnectStartRecord>(`/workspaces/${workspaceId}/telegram-connect/start`, {
    method: 'POST'
  });
}

export function pollTelegramConnect(
  workspaceId: string,
  input: {
    word: string;
    lastUpdateId?: number;
  }
) {
  return apiRequest<TelegramConnectPollRecord>(`/workspaces/${workspaceId}/telegram-connect/poll`, {
    method: 'POST',
    body: input
  });
}

export function listAgentRuntimes(workspaceId: string) {
  return apiRequest<AgentRuntimeRecord[]>(`/workspaces/${workspaceId}/agent-runtimes`);
}

export function listAgentProfiles(workspaceId: string) {
  return apiRequest<AgentProfileRecord[]>(`/workspaces/${workspaceId}/agent-profiles`);
}

export function listAgentProfileOptions(workspaceId: string) {
  return apiRequest<AgentProfileOptionsRecord>(`/workspaces/${workspaceId}/agent-profile-options`);
}

export function listAgentProviderOptions(workspaceId: string) {
  return apiRequest<AgentProviderOptionsRecord>(`/workspaces/${workspaceId}/agent-provider-options`);
}

export function createAgentProfile(input: {
  workspaceId: string;
  name: string;
  role: string;
  roleTags: string[];
  description: string;
  skills: string;
  skillTags: string[];
  agentProvider: string;
  providerLabel: string;
  model: string;
  runtimePreference: 'local_cli_agent' | 'media_runtime' | 'server_workflow';
  expectedOutput: string;
  metadata?: Record<string, unknown>;
}) {
  return apiRequest<AgentProfileRecord>('/agent-profiles', {
    method: 'POST',
    body: input
  });
}

export function updateAgentProfile(input: {
  workspaceId: string;
  agentProfileId: string;
  name?: string;
  role?: string;
  roleTags?: string[];
  description?: string;
  skills?: string;
  skillTags?: string[];
  agentProvider?: string;
  providerLabel?: string;
  model?: string;
  runtimePreference?: 'local_cli_agent' | 'media_runtime' | 'server_workflow';
  expectedOutput?: string;
  status?: 'ready' | 'archived';
  metadata?: Record<string, unknown>;
}) {
  const { workspaceId, agentProfileId, ...body } = input;
  return apiRequest<AgentProfileRecord>(`/workspaces/${workspaceId}/agent-profiles/${agentProfileId}`, {
    method: 'PATCH',
    body
  });
}

export function archiveAgentProfile(input: {
  workspaceId: string;
  agentProfileId: string;
  reason: string;
}) {
  return apiRequest<AgentProfileRecord>(
    `/workspaces/${input.workspaceId}/agent-profiles/${input.agentProfileId}/archive`,
    {
      method: 'POST',
      body: { reason: input.reason }
    }
  );
}

export function listAgentTasks(workspaceId: string) {
  return apiRequest<AgentTaskRecord[]>(`/workspaces/${workspaceId}/agent-tasks`);
}

export function listAgentConversations(workspaceId: string) {
  return apiRequest<AgentConversationRecord[]>(`/workspaces/${workspaceId}/agent-conversations`);
}

export function createAgentConversation(input: {
  workspaceId: string;
  agentId: string;
  title?: string;
}) {
  return apiRequest<AgentConversationRecord>(`/workspaces/${input.workspaceId}/agent-conversations`, {
    method: 'POST',
    body: {
      agentId: input.agentId,
      ...(input.title ? { title: input.title } : {})
    }
  });
}

export function listAgentConversationMessages(workspaceId: string, conversationId: string) {
  return apiRequest<AgentConversationMessageRecord[]>(
    `/workspaces/${workspaceId}/agent-conversations/${conversationId}/messages`
  );
}

export function getAgentTaskDiagnostics(workspaceId: string, taskId: string) {
  return apiRequest<AgentTaskDiagnosticsRecord>(`/workspaces/${workspaceId}/agent-tasks/${taskId}/diagnostics`);
}

export function createRuntimePairingCode(workspaceId: string) {
  return apiRequest<{ code: string; expiresAt: string }>(`/workspaces/${workspaceId}/runtime-pairing`, { method: 'POST' });
}

export function getLocalRuntimeReadiness(workspaceId: string) {
  return apiRequest<LocalRuntimeReadinessRecord>(`/workspaces/${workspaceId}/local-runtime-readiness`);
}

export type ProductionSkillState = {
  enabled: boolean;
  runtimeReady: boolean;
  canManage: boolean;
  skill: { id: string; name: string; version: string };
  themes: Array<{ id: string; name: string; description: string }>;
};

export function getProductionSkill(workspaceId: string) {
  return apiRequest<ProductionSkillState>(`/workspaces/${workspaceId}/production-skill`);
}

export function setProductionSkill(workspaceId: string, enabled: boolean) {
  return apiRequest<ProductionSkillState>(`/workspaces/${workspaceId}/production-skill`, { method: 'PATCH', body: { enabled } });
}

export function setWorkspaceDefaultCli(workspaceId: string, providerId: string) {
  return apiRequest<{ defaultCliId: string }>(`/workspaces/${workspaceId}/default-cli`, {
    method: 'PATCH',
    body: { providerId }
  });
}

export function setWorkspaceCliModel(workspaceId: string, providerId: string, model: string | null) {
  return apiRequest<{ cliModels: Partial<Record<string, string>> }>(`/workspaces/${workspaceId}/cli-models`, {
    method: 'PATCH',
    body: { providerId, model }
  });
}

export type RenderPerformanceMode = 'fast' | 'balanced' | 'safe';
export type RenderPerformanceConfig = {
  mode: RenderPerformanceMode;
  concurrency: number | null;
};

export function getRenderPerformance(workspaceId: string) {
  return apiRequest<RenderPerformanceConfig>(`/workspaces/${workspaceId}/render-performance`);
}

export function setRenderPerformance(workspaceId: string, input: RenderPerformanceConfig) {
  return apiRequest<RenderPerformanceConfig>(`/workspaces/${workspaceId}/render-performance`, {
    method: 'PATCH',
    body: input
  });
}

export function createAgentTask(input: {
  workspaceId: string;
  projectId?: string;
  conversationId?: string;
  virtualTeamRoleId?: string;
  skillIds?: string[];
  attachmentIds?: string[];
  kind: AgentTaskRecord['kind'];
  input: Record<string, unknown>;
}) {
  return apiRequest<AgentTaskRecord>('/agent-tasks', {
    method: 'POST',
    body: input
  });
}

export function createAgentTextAttachment(input: {
  workspaceId: string;
  filename: string;
  contentType: 'text/plain';
  content: string;
}) {
  return apiRequest<AgentInputAttachmentRecord>(
    `/workspaces/${input.workspaceId}/agent-input-attachments`,
    {
      method: 'POST',
      body: {
        filename: input.filename,
        contentType: input.contentType,
        content: input.content
      },
      timeoutMs: 15_000
    }
  );
}

export function createAgentFileAttachment(input: {
  workspaceId: string;
  filename: string;
  contentType: string;
  contentBase64: string;
}) {
  return apiRequest<AgentInputAttachmentRecord>(
    `/workspaces/${input.workspaceId}/agent-input-attachments`,
    {
      method: 'POST',
      body: {
        filename: input.filename,
        contentType: input.contentType || 'application/octet-stream',
        contentBase64: input.contentBase64
      },
      timeoutMs: 15_000
    }
  );
}

export function createAgentVideoAttachment(input: { workspaceId: string; filename: string; contentType: string; file: File }) {
  return apiRequest<AgentInputAttachmentRecord>(`/workspaces/${input.workspaceId}/agent-input-video`, {
    method: 'POST',
    headers: { 'content-type': input.contentType, 'x-attachment-filename': encodeURIComponent(input.filename) },
    rawBody: input.file,
    timeoutMs: 120_000,
  });
}

export function cancelAgentTask(input: {
  workspaceId: string;
  taskId: string;
  reason: string;
}) {
  return apiRequest<AgentTaskRecord>(`/workspaces/${input.workspaceId}/agent-tasks/${input.taskId}/cancel`, {
    method: 'POST',
    body: {
      confirmation: 'CANCEL_AGENT_TASK',
      reason: input.reason
    }
  });
}

export function listInspirationItems(workspaceId: string) {
  return apiRequest<InspirationItemRecord[]>(`/workspaces/${workspaceId}/inspiration-items`);
}

export function getSocialTrending(
  workspaceId: string,
  query: { page?: number; pageSize?: number; hours?: number; maxFollowers?: number; minHotCount?: number } = {}
) {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));
  if (query.hours) params.set('hours', String(query.hours));
  if (query.maxFollowers) params.set('maxFollowers', String(query.maxFollowers));
  if (query.minHotCount) params.set('minHotCount', String(query.minHotCount));
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  return apiRequest<SocialTrendingRecord>(`/workspaces/${workspaceId}/social-trending${suffix}`, {
    timeoutMs: 15_000
  });
}

export function importSocialTrendingItem(workspaceId: string, item: SocialTrendingItemRecord, inspirationTitle?: string) {
  return apiRequest<{ provider: 'social_trending_import'; created: boolean; inspirationItem: InspirationItemRecord }>(
    '/social-trending/import',
    {
      method: 'POST',
      body: {
        workspaceId,
        inspirationTitle,
        tweetId: item.tweetId,
        authorHandle: item.authorHandle,
        displayName: item.displayName,
        sourceUrl: item.url,
        content: item.content,
        status: item.status,
        viewsPerMin: item.viewsPerMin,
        publishTime: item.publishTime,
        followersCount: item.followersCount,
        viewCount: item.currentStats.viewCount,
        likeCount: item.currentStats.likeCount,
        retweetCount: item.currentStats.retweetCount,
        replyCount: item.currentStats.replyCount,
        snapshotCount: item.snapshotCount,
        hotCount: item.hotCount,
        lastCheckTime: item.lastCheckTime
      }
    }
  );
}

export type PlatformTrendingPlatformKey = 'douyin' | 'youtube' | 'tiktok' | 'xiaohongshu';

export type PlatformTrendingItemRecord = {
  rank: number;
  externalId: string;
  platform: PlatformTrendingPlatformKey;
  kind: 'topic' | 'video' | 'post';
  title: string;
  summary: string;
  url: string;
  authorName: string | null;
  coverUrl: string | null;
  heatValue: number | null;
  heatLabel: string | null;
  badge: { label: string; tone: 'danger' | 'warning' | 'info' | 'neutral' } | null;
  hashtags: string[];
  publishTime: string | null;
  metrics: {
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
  };
};

export type PlatformTrendingRecord = {
  platform: PlatformTrendingPlatformKey;
  status: 'available' | 'unconfigured' | 'unavailable';
  message: string | null;
  source: {
    id: string;
    label: string;
    url: string | null;
    retrievalMethod: 'official_api' | 'public_chart' | 'third_party_api' | 'none';
  };
  updatedAt: string | null;
  fetchedAt: string;
  total: number;
  items: PlatformTrendingItemRecord[];
};

export function getPlatformTrending(
  workspaceId: string,
  query: { platform: PlatformTrendingPlatformKey; region?: string; search?: string; limit?: number }
) {
  const params = new URLSearchParams();
  params.set('platform', query.platform);
  if (query.region) params.set('region', query.region);
  if (query.search?.trim()) params.set('search', query.search.trim());
  if (query.limit) params.set('limit', String(query.limit));
  return apiRequest<PlatformTrendingRecord>(`/workspaces/${workspaceId}/platform-trending?${params.toString()}`, {
    timeoutMs: 15_000
  });
}

export function importPlatformTrendingItem(
  workspaceId: string,
  item: PlatformTrendingItemRecord,
  inspirationTitle?: string
) {
  return apiRequest<{ provider: 'platform_trending_import'; created: boolean; inspirationItem: InspirationItemRecord }>(
    '/platform-trending/import',
    {
      method: 'POST',
      body: {
        workspaceId,
        platform: item.platform,
        externalId: item.externalId,
        title: item.title,
        summary: item.summary,
        sourceUrl: item.url,
        authorName: item.authorName,
        heatValue: item.heatValue,
        heatLabel: item.heatLabel,
        hashtags: item.hashtags,
        coverUrl: item.coverUrl,
        metrics: item.metrics,
        inspirationTitle
      }
    }
  );
}

export type ExternalMediaPlatformKey = PlatformTrendingPlatformKey | 'wechat_channels' | 'kuaishou';

export type ExternalMediaCaptureRecord = {
  platform: ExternalMediaPlatformKey;
  externalId: string | null;
  sourceUrl: string;
  title: string;
  description: string;
  hashtags: string[];
  authorName: string | null;
  coverUrl: string | null;
  videoUrl: string | null;
  durationSeconds: number | null;
  metrics: {
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
    collectCount?: number;
  };
  limitations: string[];
  coverDownloadToken: string | null;
  videoDownloadToken: string | null;
  capturedAt: string;
};

export function parseExternalMedia(workspaceId: string, rawInput: string) {
  return apiRequest<ExternalMediaCaptureRecord>(`/workspaces/${workspaceId}/media-capture/parse`, {
    method: 'POST',
    body: { rawInput },
    timeoutMs: 20_000
  });
}

export async function fetchCapturedMediaBlob(workspaceId: string, token: string, inline = false) {
  const authToken = getStoredAuthToken();
  const params = new URLSearchParams({ token });
  if (inline) params.set('inline', '1');
  const response = await fetch(
    `${getApiBaseUrl()}/workspaces/${workspaceId}/media-capture/download?${params.toString()}`,
    {
      headers: authToken ? { authorization: `Bearer ${authToken}` } : {},
      signal: AbortSignal.timeout(60_000)
    }
  );
  if (!response.ok) {
    throw new Error(`媒体获取失败（HTTP ${response.status}）。`);
  }
  return response.blob();
}

export function saveExternalMediaAsInspiration(
  workspaceId: string,
  item: ExternalMediaCaptureRecord,
  inspirationTitle?: string,
  intent?: 'replicate_subject' | 'deconstruct_style' | 'topic_source' | 'raw_broll'
) {
  return apiRequest<{ provider: 'media_capture_import'; created: boolean; inspirationItem: InspirationItemRecord }>(
    '/media-capture/save',
    {
      method: 'POST',
      body: {
        workspaceId,
        platform: item.platform,
        externalId: item.externalId,
        sourceUrl: item.sourceUrl,
        title: item.title,
        description: item.description,
        hashtags: item.hashtags,
        authorName: item.authorName,
        coverUrl: item.coverUrl,
        videoUrl: item.videoUrl,
        durationSeconds: item.durationSeconds,
        metrics: item.metrics,
        inspirationTitle,
        ...(intent ? { intent } : {})
      }
    }
  );
}

export function getGithubTrending(
  workspaceId: string,
  query: {
    period?: GithubTrendingPeriod;
    date?: string;
    language?: string;
    search?: string;
    aiOnly?: boolean;
  } = {}
) {
  const params = new URLSearchParams();
  if (query.period) params.set('period', query.period);
  if (query.date) params.set('date', query.date);
  if (query.language) params.set('language', query.language);
  if (query.search) params.set('search', query.search);
  if (query.aiOnly) params.set('aiOnly', 'true');
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  return apiRequest<GithubTrendingRecord>(`/workspaces/${workspaceId}/github-trending${suffix}`, {
    timeoutMs: 15_000
  });
}

export function importGithubTrendingItem(
  workspaceId: string,
  item: GithubTrendingItemRecord,
  period: GithubTrendingPeriod,
  inspirationTitle?: string
) {
  return apiRequest<{ provider: 'github_trending_import'; created: boolean; inspirationItem: InspirationItemRecord }>(
    '/github-trending/import',
    {
      method: 'POST',
      body: {
        workspaceId,
        inspirationTitle,
        owner: item.owner,
        name: item.name,
        url: item.url,
        description: item.description,
        language: item.language,
        starsPeriod: item.starsPeriod,
        totalStars: item.totalStars,
        period,
        date: item.date,
        mainFunction: item.mainFunction,
        techFeatures: item.techFeatures,
        useCases: item.useCases,
        isAi: item.isAi,
        sources: item.sources
      }
    }
  );
}

export function listContentSourceMonitors(workspaceId: string) {
  return apiRequest<ContentSourceMonitorRecord[]>(`/workspaces/${workspaceId}/content-source-monitors`);
}

export function createContentSourceMonitor(input: {
  workspaceId: string;
  name: string;
  kind: ContentSourceMonitorRecord['kind'];
  sourceUrl?: string;
  query?: string;
  platform?: string;
  status?: ContentSourceMonitorRecord['status'];
}) {
  return apiRequest<ContentSourceMonitorRecord>('/content-source-monitors', {
    method: 'POST',
    body: input
  });
}

export function updateContentSourceMonitor(
  workspaceId: string,
  monitorId: string,
  input: {
    name?: string;
    status?: ContentSourceMonitorRecord['status'];
    sourceUrl?: string | null;
    query?: string | null;
    platform?: string | null;
  }
) {
  return apiRequest<ContentSourceMonitorRecord>(
    `/workspaces/${workspaceId}/content-source-monitors/${monitorId}`,
    {
      method: 'PATCH',
      body: input
    }
  );
}

export function runContentSourceMonitor(workspaceId: string, monitorId: string) {
  return apiRequest<ContentSourceMonitorRunRecord>(
    `/workspaces/${workspaceId}/content-source-monitors/${monitorId}/run`,
    {
      method: 'POST'
    }
  );
}

export function createInspirationItem(input: {
  workspaceId: string;
  sourceType: 'manual' | 'url' | 'note';
  platform?: string;
  title: string;
  content: string;
  hook?: string;
  category?: string;
  topic?: string;
  tags?: string[];
  intent?: 'replicate_subject' | 'deconstruct_style' | 'topic_source' | 'raw_broll';
}) {
  return apiRequest<InspirationItemRecord>('/inspiration-items', {
    method: 'POST',
    body: input
  });
}

export function listRecommendationRuns(workspaceId: string) {
  return apiRequest<RecommendationRunRecord[]>(`/workspaces/${workspaceId}/recommendation-runs`);
}

export function archiveRecommendationRun(run: RecommendationRunRecord, archived: boolean) {
  return apiRequest<RecommendationRunRecord>(`/workspaces/${run.workspaceId}/recommendation-runs/${run.id}/archive`, {
    method: 'PATCH', body: { archived }
  });
}

export function saveCandidateInspiration(workspaceId: string, candidateId: string) {
  return apiRequest<InspirationItemRecord>(`/workspaces/${workspaceId}/topic-candidates/${candidateId}/inspiration`, {
    method: 'POST'
  });
}

export function runRecommendation(input: {
  workspaceId: string;
  query: string;
  selectedChannelIds: string[];
  inspirationItemIds: string[];
  feedbackSeed?: {
    source: 'weekly_review' | 'topic_performance' | 'distribution_performance';
    summary: string;
    actions: string[];
    topicIds: string[];
  };
}) {
  return apiRequest<RecommendationRunRecord>('/recommendation-runs', {
    method: 'POST',
    body: input
  });
}

export function listContentProjects(workspaceId: string, options?: { includeArchived?: boolean }) {
  const query = options?.includeArchived ? '?includeArchived=true' : '';
  return apiRequest<ContentProjectRecord[]>(`/workspaces/${workspaceId}/content-projects${query}`);
}

export function getWorkDetail(workspaceId: string, projectId: string) {
  return apiRequest<WorkDetailRecord>(`/workspaces/${workspaceId}/content-projects/${projectId}/work-detail`);
}

export function listPromptTemplates(workspaceId: string) {
  return apiRequest<PromptTemplateRecord[]>(`/workspaces/${workspaceId}/ai-console/prompt-templates`);
}

export function createWorkFromAgent(input: {
  workspaceId: string;
  agentId: string;
  conversationId?: string;
  title: string;
  brief: string;
  category?: string;
  targetPlatforms?: string[];
  contentGoal?: ContentGoalRecord;
  seriesId?: string;
  plannedFor?: string;
  contentHypothesis?: string;
}) {
  return apiRequest<AgentWorkIntakeRecord>('/content-projects/from-agent', {
    method: 'POST',
    body: input
  });
}

export function createWorkFromInspiration(input: {
  workspaceId: string;
  inspirationItemId: string;
  title?: string;
  brief?: string;
  agentId?: string;
  targetPlatforms?: string[];
  contentGoal?: ContentGoalRecord;
  seriesId?: string;
  plannedFor?: string;
  contentHypothesis?: string;
}) {
  return apiRequest<InspirationWorkIntakeRecord>('/content-projects/from-inspiration', {
    method: 'POST',
    body: input
  });
}

export function generateContentVariants(input: {
  workspaceId: string;
  projectId: string;
  platforms: string[];
}) {
  return apiRequest<ContentProjectRecord>('/content-projects/generate-variants', {
    method: 'POST',
    body: input
  });
}

export function saveContentVersion(input: {
  expectedVersionId?: string | null;
  workspaceId: string;
  variantId: string;
  title: string;
  body: string;
  editorNote?: string;
}) {
  return apiRequest<ContentVariantRecord>('/content-versions', {
    method: 'POST',
    body: input
  });
}

export function validateContentVariants(input: { workspaceId: string; variantIds: string[] }) {
  return apiRequest<ContentValidationRecord[]>('/content-validations', {
    method: 'POST',
    body: input
  });
}

export function createPublishPackage(input: {
  reviewDigest?: string;
  requestKey?: string;
  workspaceId: string;
  projectId: string;
  variantIds: string[];
}) {
  return apiRequest<PublishPackageRecord>('/publish-packages', {
    method: 'POST',
    body: input
  });
}

export function listPublishPackages(workspaceId: string, options?: { includeArchived?: boolean }) {
  const query = options?.includeArchived ? '?includeArchived=true' : '';
  return apiRequest<PublishPackageRecord[]>(`/workspaces/${workspaceId}/publish-packages${query}`);
}

export function getPublishPackage(workspaceId: string, packageId: string) {
  return apiRequest<PublishPackageRecord>(`/workspaces/${workspaceId}/publish-packages/${packageId}`);
}

export function archiveContentProject(workspaceId: string, projectId: string, reason?: string) {
  return apiRequest<ContentProjectRecord>(`/workspaces/${workspaceId}/content-projects/${projectId}/archive`, {
    method: 'POST',
    body: { workspaceId, reason }
  });
}

export function restoreContentProject(workspaceId: string, projectId: string) {
  return apiRequest<ContentProjectRecord>(`/workspaces/${workspaceId}/content-projects/${projectId}/restore`, {
    method: 'POST'
  });
}

export function renameContentProject(workspaceId: string, projectId: string, title: string) {
  return apiRequest<ContentProjectRecord>(`/workspaces/${workspaceId}/content-projects/${projectId}/rename`, {
    method: 'POST',
    body: { workspaceId, title }
  });
}

export function createPublishJob(input: {
  workspaceId: string;
  publishPackageId: string;
  channelId?: string;
  scheduledFor?: string;
  runImmediately?: boolean;
}) {
  return apiRequest<PublishJobRecord>('/publish-jobs', {
    method: 'POST',
    body: input
  });
}

export function updatePublishJob(
  workspaceId: string,
  jobId: string,
  input: {
    scheduledFor?: string;
    cancel?: boolean;
    releaseUrl?: string | null;
    externalId?: string | null;
    manualChecklist?: string[] | null;
    manualNote?: string | null;
  }
) {
  return apiRequest<PublishJobRecord>(`/workspaces/${workspaceId}/publish-jobs/${jobId}`, {
    method: 'PATCH',
    body: input
  });
}

export function listPublishJobs(workspaceId: string) {
  return apiRequest<PublishJobRecord[]>(`/workspaces/${workspaceId}/publish-jobs`);
}

export function listPublishMetricSnapshots(workspaceId: string) {
  return apiRequest<PublishMetricSnapshotRecord[]>(`/workspaces/${workspaceId}/publish-metrics`);
}

export function getPublishingCalendar(workspaceId: string) {
  return apiRequest<PublishingCalendarRecord>(`/workspaces/${workspaceId}/publishing-calendar`);
}

export function runPublishJobProviderPreflight(workspaceId: string, jobId: string) {
  return apiRequest<PublishingProviderPreflightRunRecord>(
    `/workspaces/${workspaceId}/publish-jobs/${jobId}/provider-preflight/run`,
    {
      method: 'POST'
    }
  );
}

export function runPublishJobExternalDelivery(
  workspaceId: string,
  jobId: string,
  input: { note?: string } = {}
) {
  return apiRequest<PublishingExternalDeliveryRunRecord>(
    `/workspaces/${workspaceId}/publish-jobs/${jobId}/external-delivery/run`,
    {
      method: 'POST',
      body: {
        confirmation: 'RUN_EXTERNAL_DELIVERY',
        ...(input.note ? { note: input.note } : {})
      }
    }
  );
}

export async function logout() {
  const token = getStoredAuthToken();

  try {
    if (token) {
      await apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST', token });
    }
  } finally {
    clearAuthSession();
  }
}

function parsePayload(text: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text };
  }
}

function getErrorMessage(payload: unknown, status: number) {
  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const message = (payload as { message: unknown }).message;

    if (typeof message === 'string') {
      const trimmed = message.trim();
      if (/<(?:!doctype|html|head|body)\b/i.test(trimmed)) {
        if (status === 502 || status === 503 || status === 504) {
          return `服务正在重启或暂时不可用（HTTP ${status}），请稍候片刻后刷新重试。`;
        }
        return `服务返回了异常响应（HTTP ${status}），请稍后重试。`;
      }
      return trimmed.length > 400 ? `${trimmed.slice(0, 400)}…` : trimmed;
    }

    if (Array.isArray(message)) {
      return message.join(', ');
    }
  }

  return `Request failed with status ${status}.`;
}

function getIssues(payload: unknown) {
  if (typeof payload === 'object' && payload !== null && 'issues' in payload) {
    const issues = (payload as { issues: unknown }).issues;

    if (Array.isArray(issues)) {
      return issues.filter(isIssue);
    }
  }

  return undefined;
}

function isIssue(input: unknown): input is { path: string; message: string } {
  return (
    typeof input === 'object' &&
    input !== null &&
    'path' in input &&
    'message' in input &&
    typeof (input as { path: unknown }).path === 'string' &&
    typeof (input as { message: unknown }).message === 'string'
  );
}

export type WorkReviewRecord = {
  projectId: string; digest: string; ready: boolean; canReview: boolean; preparedPackageId: string | null; requiredPlatforms: string[];
  task: { id: string; kind: string; status: string; rootTaskId: string | null; retryOfTaskId: string | null } | null;
  final: { id: string; agentTaskId: string | null; reviewStatus: string } | null;
  variants: Array<{ id: string; platform: string; title: string; body: string; status: string; currentVersionId: string | null }>;
  blockers: Array<{ code: string; platform?: string; id?: string }>;
};
export function reviewCopyVersion(workspaceId: string, variantId: string, status: 'ready_for_review' | 'approved', expectedVersionId: string | null, reviewNote: string) { return apiRequest('/content-variant-review', { method: 'POST', body: { workspaceId, variantId, status, expectedVersionId, reviewNote } }); }

export type ProductionPreflightRecord = {
  preparationChecks: Array<{ id: string; status: string; input: { preparedProjectDirectory: string }; result: { preparation?: PreparedProjectReport } | null; runtimeId: string | null; completedAt: string | null; failureReason: string | null }>;
  recipes: Array<{ id: string; version: string; ready: boolean }>;
  projectId: string;
  checkedAt: string;
  canStart: boolean;
  archived: boolean;
  activeTaskId: string | null;
  actions: Array<{
    kind: 'voiceover' | 'render' | 'media_pipeline';
    providerId: string;
    ready: boolean;
    runtimes: Array<{ id: string; name: string; ready: boolean; reason: string }>;
  }>;
};

export async function fetchProductionAsset(workspaceId: string, projectId: string, assetId: string) {
  const token = getStoredAuthToken();
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${projectId}/assets/${assetId}/content`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(180000)
  });
  if (!response.ok) throw new Error(`Asset download failed (${response.status}).`);
  return response.blob();
}

export type OfflineHandoffExport = { exportId: string; filename: string; sha256: string; manifestSha256: string; byteSize: number; packageId: string; projectId: string; createdAt?: string };
export function exportOfflineHandoff(workspaceId: string, packageId: string, requestKey: string) {
  return apiRequest<OfflineHandoffExport>(`/workspaces/${workspaceId}/publish-packages/${packageId}/offline-exports`, { method: 'POST', body: { requestKey } });
}
export async function fetchOfflineHandoff(workspaceId: string, exportId: string) {
  const token = getStoredAuthToken();
  const response = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/offline-exports/${exportId}/content`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`Offline handoff download failed (${response.status}).`);
  return response.blob();
}
export type ManualHandoffRecord = {
  offlineExports: OfflineHandoffExport[];
  snapshotCurrent: boolean;
  packageId: string; projectId: string; packageStatus: string; canManage: boolean; complete: boolean;
  targets: Array<{
    platform: string;
    item: { title: string; body: string; manualChecklist: string[]; media: Array<{ assetId: string; filename: string; contentType: string; byteSize: number }> } | null;
    job: { id: string; channelId: string | null; status: PublishJobRecord['status']; nativeUrl: string | null; targetAccount: string | null;
      releaseUrl: string | null; externalId: string | null; manualNote: string | null; failureReason: string | null } | null;
    channels: Array<{ id: string; accountName: string; accountHandle: string | null; nativeUrl: string | null }>;
  }>;
};
export function getManualHandoff(workspaceId: string, packageId: string) {
  return apiRequest<ManualHandoffRecord>(`/workspaces/${workspaceId}/publish-packages/${packageId}/manual-handoff`);
}
export function prepareManualHandoff(workspaceId: string, packageId: string, targets: Array<{ platform: string; channelId: string }>) {
  return apiRequest<ManualHandoffRecord>(`/workspaces/${workspaceId}/publish-packages/${packageId}/manual-handoff`, {
    method: 'POST', body: { confirmation: 'PREPARE_MANUAL_HANDOFF', targets }
  });
}
export function recordManualHandoff(workspaceId: string, jobId: string, input: { action: 'start' | 'failed' | 'published' | 'cancel'; note: string; releaseUrl?: string; externalId?: string; failureReason?: string }) {
  return apiRequest<PublishJobRecord>(`/workspaces/${workspaceId}/publish-jobs/${jobId}/manual-handoff`, {
    method: 'POST', body: { ...input, confirmation: 'RECORD_MANUAL_HANDOFF' }
  });
}

export type ProductionDefaultRecord = { id: string; workspaceId: string; seriesId: string | null; scopeKey: string; revision: number; recipeId: string; recipeVersion: string; targetPlatforms: string[] };
export type QueuePreparationRecord = { state: 'unchecked' | 'checking' | 'blocked' | 'ready' | 'stale' | 'failed'; directory: string; checkTaskId: string | null; runtimeId: string | null; completedAt: string | null; issueCount: number; issues: PreparedProjectReport['issues']; failureReason: string | null };
export type QueueOperationResult = { results: Array<{ projectId?: string; sourceTaskId?: string; taskId: string | null; status?: string | null; outcome: string; message: string | null }> };
export type BatchSelectionInput = { seriesId?: string; defaultId: string; defaultRevision: number; items: Array<{ projectId: string; preparedProjectDirectory: string; preflightTaskId?: string }> };
export type BatchSelectionPlan = { digest: string; included: Array<{ projectId: string; title: string; preparedProjectDirectory: string; preflightTaskId: string | null; reason: string | null }>; excluded: Array<{ projectId: string; title: string; reason: string }> };
export type ProductionQueueRow = { preparation: QueuePreparationRecord; nextAction: 'check' | 'enqueue' | 'recover' | 'review' | 'publish' | 'monitor'; feedback?: Record<string, unknown> | null; projectId: string; title: string; brief: string | null; seriesId: string | null; seriesName?: string; topicConfirmed: boolean; targetPlatforms: string[]; state: 'waiting' | 'running' | 'blocked' | 'review_ready' | 'publish_ready' | 'completed'; blockers: string[]; batchId: string | null; batchPosition: number | null; defaultId: string | null; packageId: string | null;
  task: { id: string; status: string; rootTaskId: string; retryOfTaskId: string | null; attempt: number; leaseExpiresAt: string | null; preparedProjectDirectory?: string; failureReason: string | null; lineage: Array<{ id: string; status: string; retryOfTaskId: string | null; attempt: number }>; recipe?: { id: string; version: string } } | null };
export type ProductionQueueRecord = { canManage: boolean; rows: ProductionQueueRow[]; defaults: ProductionDefaultRecord[]; counts: Record<ProductionQueueRow['state'], number>; batches: Array<{ id: string; seriesId: string | null; itemCount: number; completed: boolean; counts: Record<ProductionQueueRow['state'], number> }>; limit: number };

export type FeedbackAction = 'test' | 'amplify' | 'stabilize' | 'hold';
export type FeedbackEvidence = { title: string; sourceProjectId: string; sourceTopicId: string; sourceSeriesId: string | null; sourceSeriesName: string | null; publishPackageId: string; metricSnapshotIds: string[]; policyVersion: string; action: FeedbackAction; reason: string; engagementRate: number; measuredJobs: number; requiredJobs: number; targetPlatforms: string[]; totals: { impressions: number; engagements: number; clicks: number; shares: number; comments: number; saves: number }; jobs: Array<{ id: string; platform: string | null; releaseUrl: string | null; evidenceSource: string; metric: { id: string; snapshotAt: string; source: string; note: string | null; impressions: number; engagements: number } | null }> };
export type FeedbackCandidateRecord = { projectId: string; evidenceDigest: string; evidence: FeedbackEvidence };
export type FeedbackCandidatesRecord = { windowStart: string; windowEnd: string; capturedAt: string; policyVersion: string; candidates: FeedbackCandidateRecord[]; excludedWorkCount: number; canManage: boolean; canRecordMetrics: boolean; metricJobs: Array<{ id: string; projectId: string; title: string; platform: string | null }> };
export type FeedbackReviewRecord = { id: string; note: string; policyVersion: string; parentReviewId: string | null; capturedAt: string; windowStart: string; windowEnd: string; createdById: string; createdAt?: string; decisions: Array<{ id: string; projectId: string; recommendedAction: FeedbackAction; action: FeedbackAction; rationale: string; evidenceDigest: string; evidence: FeedbackEvidence }>; plans: ContentPlanRecord[] };

export function getFeedbackCandidates(workspaceId: string, windowStart: string, windowEnd: string) {
  return apiRequest<FeedbackCandidatesRecord>(`/workspaces/${workspaceId}/feedback-candidates?${new URLSearchParams({ windowStart, windowEnd })}`);
}
export function listFeedbackReviews(workspaceId: string) {
  return apiRequest<FeedbackReviewRecord[]>(`/workspaces/${workspaceId}/feedback-reviews`);
}
export function saveFeedbackReview(workspaceId: string, input: { requestKey: string; windowStart: string; windowEnd: string; parentReviewId?: string; note: string; decisions: Array<{ projectId: string; evidenceDigest: string; action: FeedbackAction; rationale: string }> }) {
  return apiRequest<FeedbackReviewRecord>(`/workspaces/${workspaceId}/feedback-reviews`, { method: 'POST', body: { ...input, confirmation: 'SAVE_FEEDBACK_REVIEW' } });
}
export function createFeedbackProposal(workspaceId: string, reviewId: string, input: { requestKey: string; strategyId?: string; items: Array<{ decisionId: string; kind: 'topic' | 'series'; title?: string; seriesName?: string }> }) {
  return apiRequest<ContentPlanRecord>(`/workspaces/${workspaceId}/feedback-reviews/${reviewId}/proposals`, { method: 'POST', body: input });
}
export function confirmContentPlan(planId: string, input: { workspaceId: string; itemIds?: string[] }) {
  return apiRequest<{ provider: 'content_plan_confirmation'; plan: ContentPlanRecord; createdProjects: ContentProjectRecord[] }>(`/content-plans/${planId}/confirm`, { method: 'POST', body: input });
}
export function createPublishMetricSnapshot(workspaceId: string, jobId: string, input: { impressions?: number; engagements?: number; clicks?: number; shares?: number; comments?: number; saves?: number; snapshotAt?: string; source?: string; note?: string }) {
  return apiRequest<PublishMetricSnapshotRecord>(`/workspaces/${workspaceId}/publish-jobs/${jobId}/metrics`, { method: 'POST', body: { ...input, workspaceId, publishJobId: jobId } });
}

export function archiveInspirationItem(workspaceId:string,item:InspirationItemRecord,archived:boolean){
 return apiRequest<InspirationItemRecord>(`/workspaces/${workspaceId}/inspiration-items/${item.id}/archive`,{method:'PATCH',body:{archived,expectedUpdatedAt:item.updatedAt}});
}

export function deleteInspirationItem(workspaceId: string, itemId: string) {
  return apiRequest<{ ok: true; deletedId: string }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' }
  );
}

export function prepareInspirationMedia(workspaceId: string, itemId: string, refresh = false) {
  return apiRequest<ExternalMediaCaptureRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/media-prepare`,
    { method: 'POST', body: { refresh } }
  );
}

export function updateInspirationIntent(
  workspaceId: string,
  itemId: string,
  intent: 'replicate_subject' | 'deconstruct_style' | 'topic_source' | 'raw_broll'
) {
  return apiRequest<InspirationItemRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/intent`,
    { method: 'PATCH', body: { intent } }
  );
}

export function extractInspirationThumbnail(workspaceId: string, itemId: string, force = false) {
  return apiRequest<InspirationItemRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/thumbnail/extract`,
    { method: 'POST', body: { force } }
  );
}

export async function uploadInspirationVideoCache(
  workspaceId: string,
  itemId: string,
  videoBlob: Blob
): Promise<InspirationItemRecord> {
  const authToken = getStoredAuthToken();
  const response = await fetch(
    `${getApiBaseUrl()}/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/video-cache`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        ...(authToken ? { authorization: `Bearer ${authToken}` } : {})
      },
      body: videoBlob,
      signal: AbortSignal.timeout(90_000)
    }
  );
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(errText || `视频云端缓存失败（HTTP ${response.status}）。`);
  }
  return response.json() as Promise<InspirationItemRecord>;
}

export function uploadInspirationThumbnails(
  workspaceId: string,
  itemId: string,
  payload: {
    selectedIndex: number;
    candidates: Array<{
      index: number;
      timestampMs: number;
      score: number;
      width?: number;
      height?: number;
      dataBase64: string;
    }>;
  }
) {
  return apiRequest<InspirationItemRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/thumbnail/upload`,
    { method: 'POST', body: payload }
  );
}

export function selectInspirationThumbnail(workspaceId: string, itemId: string, candidateIndex: number) {
  return apiRequest<InspirationItemRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/thumbnail/select`,
    { method: 'PATCH', body: { candidateIndex } }
  );
}

export async function fetchInspirationThumbnailBlob(
  workspaceId: string,
  itemId: string,
  candidateIndex?: number
): Promise<Blob | null> {
  const authToken = getStoredAuthToken();
  const qs = typeof candidateIndex === 'number' ? `?candidate=${candidateIndex}` : '';
  const response = await fetch(
    `${getApiBaseUrl()}/workspaces/${encodeURIComponent(workspaceId)}/inspiration-items/${encodeURIComponent(itemId)}/thumbnail${qs}`,
    {
      headers: authToken ? { authorization: `Bearer ${authToken}` } : undefined,
      signal: AbortSignal.timeout(15_000)
    }
  );
  if (!response.ok) return null;
  return response.blob();
}

export async function uploadBlobToCharacterSwapLibrary(
  workspaceId: string,
  blob: Blob,
  filename: string,
  category: 'character' | 'footage' | 'brand_media' | 'audio'
) {
  const form = new FormData();
  form.append('file', blob, filename);
  form.append('category', category);
  const authToken = getStoredAuthToken();
  const response = await fetch(
    `${getApiBaseUrl()}/workspaces/${encodeURIComponent(workspaceId)}/character-swap/library/upload`,
    {
      method: 'POST',
      headers: authToken ? { authorization: `Bearer ${authToken}` } : undefined,
      body: form,
      signal: AbortSignal.timeout(90_000)
    }
  );
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(errText.slice(0, 180) || `上传素材库失败（HTTP ${response.status}）`);
  }
  return (await response.json()) as {
    referenceId: string;
    fileId: string;
    versionId: string;
    filename: string;
    contentType: string;
    category: string;
  };
}


export function addInspirationSource(item: InspirationItemRecord, source: { url: string; title: string }) {
  return apiRequest<InspirationItemRecord>(`/workspaces/${item.workspaceId}/inspiration-items/${item.id}/sources`, {
    method: 'POST',
    body: { ...source, expectedUpdatedAt: item.updatedAt }
  });
}

export type AdminUserListItem = {
  id: string;
  email: string;
  name: string;
  status: 'active' | 'disabled';
  createdAt: string;
  updatedAt: string;
  providers: string[];
  lastLoginAt: string | null;
  workspaces: Array<{ id: string; name: string; role: string }>;
  projectCount: number;
  taskCount: number;
  failedTaskCount: number;
  runtimeCount: number;
  onlineRuntimeCount: number;
  lastHeartbeatAt: string | null;
};

export type AdminUserListResponse = {
  summary: {
    total: number;
    active: number;
    disabled: number;
    onlineRuntimes: number;
  };
  items: AdminUserListItem[];
};

export type AdminUserDetailResponse = {
  user: {
    id: string;
    email: string;
    name: string;
    status: 'active' | 'disabled';
    createdAt: string;
    updatedAt: string;
    providers: string[];
    lastLoginAt: string | null;
  };
  workspaces: Array<{ id: string; name: string; role: string; createdAt: string }>;
  runtimes: Array<{
    id: string;
    workspaceId: string;
    name: string;
    status: string;
    online: boolean;
    disabledAt: string | null;
    lastHeartbeatAt: string | null;
    createdAt: string;
    capabilityCount: number;
  }>;
  projects: Array<{
    id: string;
    workspaceId: string;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
  tasks: Array<{
    id: string;
    workspaceId: string;
    projectId: string | null;
    projectTitle: string | null;
    kind: string;
    status: string;
    failureReason: string | null;
    model: string | null;
    resultSummary: string | null;
    createdAt: string;
    completedAt: string | null;
  }>;
};

export function getAdminUsersAccess() {
  return apiRequest<{ allowed: boolean }>('/admin/users/access');
}

export function listAdminUsers(query: { q?: string; status?: 'all' | 'active' | 'disabled' } = {}) {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set('q', query.q.trim());
  if (query.status && query.status !== 'all') params.set('status', query.status);
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  return apiRequest<AdminUserListResponse>(`/admin/users${suffix}`);
}

export function getAdminUserDetail(userId: string) {
  return apiRequest<AdminUserDetailResponse>(`/admin/users/${encodeURIComponent(userId)}`);
}

export function updateAdminUserStatus(userId: string, input: { status: 'active' | 'disabled'; reason?: string }) {
  return apiRequest<{ id: string; email: string; name: string; status: 'active' | 'disabled'; updatedAt: string }>(
    `/admin/users/${encodeURIComponent(userId)}/status`,
    { method: 'PATCH', body: input }
  );
}

export function listProjectRetrospectives(workspaceId: string, projectId: string) {
  return apiRequest<import('@maxsocial/shared').ProjectRetrospectiveRecord[]>(
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/retrospectives`
  );
}

export function runProjectRetrospective(workspaceId: string, projectId: string) {
  return apiRequest<import('@maxsocial/shared').ProjectRetrospectiveRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/retrospectives/run`,
    { method: 'POST', body: {} }
  );
}

export function adoptRetrospectiveProposal(workspaceId: string, retrospectiveId: string, proposalId: string) {
  return apiRequest<{
    retrospective: import('@maxsocial/shared').ProjectRetrospectiveRecord;
    rule: import('@maxsocial/shared').WorkspaceEvolutionRuleRecord;
  }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/retrospectives/${encodeURIComponent(retrospectiveId)}/proposals/${encodeURIComponent(proposalId)}/adopt`,
    { method: 'POST', body: {} }
  );
}

export function dismissRetrospectiveProposal(workspaceId: string, retrospectiveId: string, proposalId: string) {
  return apiRequest<import('@maxsocial/shared').ProjectRetrospectiveRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/retrospectives/${encodeURIComponent(retrospectiveId)}/proposals/${encodeURIComponent(proposalId)}/dismiss`,
    { method: 'POST', body: {} }
  );
}

export function listWorkspaceEvolutionRules(workspaceId: string) {
  return apiRequest<import('@maxsocial/shared').WorkspaceEvolutionRuleRecord[]>(
    `/workspaces/${encodeURIComponent(workspaceId)}/evolution-rules`
  );
}

export function updateWorkspaceEvolutionRule(
  workspaceId: string,
  ruleId: string,
  input: import('@maxsocial/shared').UpdateEvolutionRuleInput
) {
  return apiRequest<import('@maxsocial/shared').WorkspaceEvolutionRuleRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/evolution-rules/${encodeURIComponent(ruleId)}`,
    { method: 'PATCH', body: input }
  );
}

export type PersonalMobileCaptureTokenRecord = {
  workspaceId: string;
  token: string;
  maskedToken: string;
  createdAt: string;
  rotatedAt: string;
  lastUsedAt: string | null;
};

export function getPersonalCaptureToken(workspaceId: string) {
  return apiRequest<PersonalMobileCaptureTokenRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/mobile-capture/token`
  );
}

export function rotatePersonalCaptureToken(workspaceId: string) {
  return apiRequest<PersonalMobileCaptureTokenRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/mobile-capture/token/rotate`,
    { method: 'POST', body: {} }
  );
}

export function addReleaseTargets(workspaceId: string, projectId: string, platforms: string[]) {
  return apiRequest<ContentProjectRecord>(
    `/workspaces/${encodeURIComponent(workspaceId)}/content-projects/${encodeURIComponent(projectId)}/release-targets`,
    { method: 'POST', body: { platforms } }
  );
}

export function requestWorkRevision(workspaceId: string, projectId: string, input: { note: string; platform?: string }) {
  return apiRequest<{ revisionRequestedAt: string; fromVersion: number }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/content-projects/${encodeURIComponent(projectId)}/revision-requests`,
    { method: 'POST', body: input }
  );
}

export function withdrawWorkRevision(workspaceId: string, projectId: string) {
  return apiRequest<{ withdrawn: boolean }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/content-projects/${encodeURIComponent(projectId)}/revision-requests/withdraw`,
    { method: 'POST', body: {} }
  );
}
