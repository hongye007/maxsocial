import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type { UpdateSystemSettingsInput } from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';

const systemSettingsKey = 'system_management';
const globalSystemSettingsScope = 'global';

export type EffectiveSystemSettings = {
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

const defaultSystemSettings: EffectiveSystemSettings = {
  registrationEnabled: true,
  emailRegistrationEnabled: true,
  emailAllowlist: [],
  turnstileEnabled: false,
  turnstileSiteKeyConfigured: false,
  turnstileSecretEnvConfigured: Boolean(process.env.TURNSTILE_SECRET_KEY),
  googleLoginEnabled: false,
  googleClientConfigured: false,
  googleClientEnvConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  smtpAllowlistEnabled: false
};

@Injectable()
export class SystemSettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WorkspaceAccessService) private readonly workspaceAccess: WorkspaceAccessService
  ) {}

  async getWorkspaceSettings(userId: string, workspaceId: string) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    const setting = await this.prisma.systemSetting.findUnique({
      where: {
        scope_key: {
          scope: workspaceSettingsScope(workspaceId),
          key: systemSettingsKey
        }
      }
    });
    const settings = await this.getEffectiveSettings(workspaceId);
    return this.toSettingsResponse(settings, setting?.updatedAt);
  }

  async updateWorkspaceSettings(userId: string, workspaceId: string, input: UpdateSystemSettingsInput) {
    await this.workspaceAccess.requireRole(userId, workspaceId, ['owner', 'admin']);
    if (Object.keys(input).some((key) => key !== 'emailAllowlist' && key !== 'smtpAllowlistEnabled')) {
      throw new BadRequestException('Public authentication settings are managed at deployment.');
    }

    const current = await this.getEffectiveSettings(workspaceId);
    const next = normalizeSystemSettings({ ...current, ...input });
    if (next.smtpAllowlistEnabled && next.emailAllowlist.length === 0) {
      throw new BadRequestException('Add at least one permitted recipient before enabling the allowlist.');
    }

    const setting = await this.prisma.systemSetting.upsert({
      where: {
        scope_key: {
          scope: workspaceSettingsScope(workspaceId),
          key: systemSettingsKey
        }
      },
      create: {
        workspaceId,
        scope: workspaceSettingsScope(workspaceId),
        key: systemSettingsKey,
        value: next as unknown as Prisma.InputJsonObject
      },
      update: {
        value: next as unknown as Prisma.InputJsonObject
      }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId,
        actorUserId: userId,
        action: 'system_settings.updated',
        entityType: 'SystemSetting',
        entityId: setting.id,
        metadata: {
          changedFields: Object.keys(input),
          registrationEnabled: next.registrationEnabled,
          emailRegistrationEnabled: next.emailRegistrationEnabled,
          turnstileEnabled: next.turnstileEnabled,
          googleLoginEnabled: next.googleLoginEnabled,
          smtpAllowlistEnabled: next.smtpAllowlistEnabled,
          emailAllowlistCount: next.emailAllowlist.length
        }
      }
    });

    return this.toSettingsResponse(next, setting.updatedAt);
  }

  async getEffectiveSettings(workspaceId?: string | null): Promise<EffectiveSystemSettings> {
    const setting = await this.prisma.systemSetting.findUnique({
      where: {
        scope_key: {
          scope: workspaceId ? workspaceSettingsScope(workspaceId) : globalSystemSettingsScope,
          key: systemSettingsKey
        }
      }
    });

    const settings = normalizeSystemSettings({
      ...defaultSystemSettings,
      ...(isRecord(setting?.value) ? setting.value : {})
    });
    if (workspaceId) return settings;

    return {
      ...settings,
      registrationEnabled: deploymentFlag('MAXSOCIAL_REGISTRATION_ENABLED', settings.registrationEnabled),
      emailRegistrationEnabled: deploymentFlag('MAXSOCIAL_EMAIL_REGISTRATION_ENABLED', settings.emailRegistrationEnabled),
      turnstileEnabled: deploymentFlag('MAXSOCIAL_TURNSTILE_ENABLED', settings.turnstileEnabled),
      turnstileSiteKeyConfigured: Boolean(process.env.TURNSTILE_SITE_KEY || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) || settings.turnstileSiteKeyConfigured,
      googleLoginEnabled: deploymentFlag('MAXSOCIAL_GOOGLE_LOGIN_ENABLED', settings.googleLoginEnabled),
      googleClientConfigured: settings.googleClientEnvConfigured || settings.googleClientConfigured
    };
  }

  async requireRegistrationAllowed(email: string, workspaceId?: string | null) {
    const settings = await this.getPublicAuthSettings(workspaceId);

    if (!settings.registrationEnabled) {
      throw new BadRequestException('User registration is disabled.');
    }

    if (!settings.emailRegistrationEnabled) {
      throw new BadRequestException('Email registration is disabled.');
    }

    if (!isEmailAllowed(email, settings.emailAllowlist)) {
      throw new BadRequestException('Email is not allowed to register.');
    }
  }

  async verifyTurnstileForRegistration(token: string | undefined, remoteIp?: string | null, workspaceId?: string | null) {
    const settings = await this.getPublicAuthSettings(workspaceId);

    if (!settings.turnstileEnabled) {
      return;
    }

    if (!token?.trim()) {
      throw new BadRequestException('Turnstile token is required.');
    }

    const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
    if (!secret) {
      throw new BadRequestException('Turnstile secret environment is not configured.');
    }

    const testToken = process.env.MAXSOCIAL_TURNSTILE_TEST_TOKEN?.trim();
    if (testToken && token.trim() === testToken) {
      return;
    }

    const verification = await verifyTurnstileToken({
      secret,
      token: token.trim(),
      remoteIp: remoteIp?.trim() || undefined
    });

    if (!verification.success) {
      throw new BadRequestException('Turnstile verification failed.');
    }
  }

  async requireGoogleLoginAllowed(workspaceId?: string | null) {
    const settings = await this.getPublicAuthSettings(workspaceId);

    if (!settings.googleLoginEnabled) {
      throw new BadRequestException('Google login is disabled.');
    }

    if (!settings.googleClientConfigured) {
      throw new BadRequestException('Google OAuth client posture is not configured.');
    }

    if (!settings.googleClientEnvConfigured) {
      throw new BadRequestException('Google OAuth client environment is not configured.');
    }
  }

  async isSmtpRecipientAllowed(workspaceId: string, email: string | null | undefined) {
    const settings = await this.getEffectiveSettings(workspaceId);

    if (!settings.smtpAllowlistEnabled) {
      return true;
    }

    if (!email) {
      return false;
    }

    return isEmailAllowed(email, settings.emailAllowlist);
  }

  private async getPublicAuthSettings(workspaceId?: string | null) {
    if (workspaceId) {
      return this.getEffectiveSettings(workspaceId);
    }

    return this.getEffectiveSettings(null);
  }

  private toSettingsResponse(settings: EffectiveSystemSettings, updatedAt?: Date) {
    return {
      provider: 'system_settings',
      settings,
      secretPolicy: {
        plaintextSecretsAccepted: false,
        turnstileSecretEnv: 'TURNSTILE_SECRET_KEY',
        googleClientEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
        smtpEnv: ['MAXSOCIAL_SMTP_HOST', 'MAXSOCIAL_SMTP_USERNAME', 'MAXSOCIAL_SMTP_PASSWORD']
      },
      updatedAt: updatedAt?.toISOString() ?? null
    };
  }
}

function deploymentFlag(name: string, fallback: boolean) {
  const value = process.env[name];
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function normalizeSystemSettings(input: Partial<EffectiveSystemSettings>): EffectiveSystemSettings {
  return {
    registrationEnabled: input.registrationEnabled ?? true,
    emailRegistrationEnabled: input.emailRegistrationEnabled ?? true,
    emailAllowlist: normalizeEmailAllowlist(input.emailAllowlist ?? []),
    turnstileEnabled: input.turnstileEnabled ?? false,
    turnstileSiteKeyConfigured: input.turnstileSiteKeyConfigured ?? false,
    turnstileSecretEnvConfigured: Boolean(process.env.TURNSTILE_SECRET_KEY),
    googleLoginEnabled: input.googleLoginEnabled ?? false,
    googleClientConfigured: input.googleClientConfigured ?? false,
    googleClientEnvConfigured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    smtpAllowlistEnabled: input.smtpAllowlistEnabled ?? false
  };
}

function normalizeEmailAllowlist(values: string[]) {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))].sort();
}

function workspaceSettingsScope(workspaceId: string) {
  return `workspace:${workspaceId}`;
}

function isEmailAllowed(email: string, allowlist: string[]) {
  if (allowlist.length === 0) {
    return true;
  }

  const normalized = email.trim().toLowerCase();
  const domain = normalized.split('@')[1] ?? '';

  return allowlist.some((entry) => {
    if (entry.startsWith('@')) {
      return domain === entry.slice(1);
    }
    return normalized === entry || domain === entry;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function verifyTurnstileToken(input: {
  secret: string;
  token: string;
  remoteIp?: string;
}) {
  const form = new FormData();
  form.set('secret', input.secret);
  form.set('response', input.token);
  if (input.remoteIp) {
    form.set('remoteip', input.remoteIp);
  }

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form
  });

  if (!response.ok) {
    throw new BadRequestException('Turnstile verification service is unavailable.');
  }

  const body: unknown = await response.json();
  return {
    success: isRecord(body) && body.success === true
  };
}
