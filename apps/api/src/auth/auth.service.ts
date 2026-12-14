import { randomBytes, createHash } from 'node:crypto';

import { ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { compare, hash } from 'bcryptjs';
import type { Request, Response } from 'express';
import {
  type LoginInput,
  type MockGoogleCallbackInput,
  type RegisterInput
} from '@maxsocial/shared';

import { PrismaService } from '../prisma.service.js';
import { SystemSettingsService } from '../system-settings/system-settings.service.js';

const sessionCookieName = 'maxsocial_session';
const rememberedSessionTtlDays = 30;
const sessionTtlDays = 1;

interface AuthenticatedSession {
  sessionId: string;
  userId: string;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SystemSettingsService) private readonly systemSettings: SystemSettingsService
  ) {}

  async register(input: RegisterInput, response: Response, remoteIp?: string | null) {
    const email = normalizeEmail(input.email);
    await this.systemSettings.requireRegistrationAllowed(email);
    await this.systemSettings.verifyTurnstileForRegistration(input.turnstileToken, remoteIp);
    const existing = await this.prisma.user.findUnique({ where: { email } });

    if (existing) {
      throw new ConflictException('Email is already registered.');
    }

    const passwordHash = await hash(input.password, 12);
    const workspaceName = input.workspaceName ?? input.name;
    const workspaceSlug = await this.createUniqueWorkspaceSlug(workspaceName);

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name: input.name.trim(),
          passwordHash,
          identities: {
            create: {
              provider: 'local',
              providerUserId: email,
              email,
              lastLoginAt: new Date()
            }
          }
        }
      });

      const workspace = await tx.workspace.create({
        data: {
          name: workspaceName.trim(),
          slug: workspaceSlug,
          members: {
            create: {
              userId: user.id,
              role: 'owner'
            }
          }
        }
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: 'auth.registered',
          entityType: 'User',
          entityId: user.id,
          metadata: { workspaceId: workspace.id }
        }
      });

      return { user, workspace };
    });

    const token = await this.createSession(result.user.id);
    this.setSessionCookie(response, token);

    return this.toAuthResponse(token, result.user.id, result.workspace.id);
  }

  async login(input: LoginInput, response: Response) {
    const email = normalizeEmail(input.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { disabledAt: null }, take: 1 } }
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    if (user.status !== 'active') {
      throw new UnauthorizedException('Account is disabled.');
    }

    const validPassword = await compare(input.password, user.passwordHash);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid credentials.');
    }

    await this.prisma.userIdentity.updateMany({
      where: { userId: user.id, provider: 'local' },
      data: { lastLoginAt: new Date() }
    });

    await this.prisma.auditEvent.create({
      data: {
        workspaceId: user.memberships[0]?.workspaceId,
        actorUserId: user.id,
        action: 'auth.logged_in',
        entityType: 'User',
        entityId: user.id
      }
    });

    const ttlDays = input.rememberMe ? rememberedSessionTtlDays : sessionTtlDays;
    const token = await this.createSession(user.id, ttlDays);
    this.setSessionCookie(response, token, ttlDays);

    return this.toAuthResponse(token, user.id, user.memberships[0]?.workspaceId);
  }

  async mockGoogleCallback(input: MockGoogleCallbackInput, response: Response) {
    await this.systemSettings.requireGoogleLoginAllowed();
    const email = normalizeEmail(input.email);
    const providerUserId = input.providerUserId.trim();

    const result = await this.prisma.$transaction(async (tx) => {
      const identity = await tx.userIdentity.findUnique({
        where: {
          provider_providerUserId: {
            provider: 'google',
            providerUserId
          }
        },
        include: { user: { include: { memberships: { where: { disabledAt: null }, take: 1 } } } }
      });

      if (identity) {
        await tx.userIdentity.update({
          where: { id: identity.id },
          data: { lastLoginAt: new Date(), email }
        });

        return {
          userId: identity.userId,
          workspaceId: identity.user.memberships[0]?.workspaceId
        };
      }

      const existingUser = await tx.user.findUnique({
        where: { email },
        include: { memberships: { where: { disabledAt: null }, take: 1 } }
      });

      if (existingUser) {
        await tx.userIdentity.create({
          data: {
            userId: existingUser.id,
            provider: 'google',
            providerUserId,
            email,
            lastLoginAt: new Date()
          }
        });

        return {
          userId: existingUser.id,
          workspaceId: existingUser.memberships[0]?.workspaceId
        };
      }

      const workspaceSlug = await this.createUniqueWorkspaceSlug(`${input.name}'s Workspace`);
      const user = await tx.user.create({
        data: {
          email,
          name: input.name.trim(),
          identities: {
            create: {
              provider: 'google',
              providerUserId,
              email,
              lastLoginAt: new Date()
            }
          }
        }
      });

      const workspace = await tx.workspace.create({
        data: {
          name: `${input.name.trim()}'s Workspace`,
          slug: workspaceSlug,
          members: {
            create: {
              userId: user.id,
              role: 'owner'
            }
          }
        }
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: workspace.id,
          actorUserId: user.id,
          action: 'auth.google_registered',
          entityType: 'User',
          entityId: user.id,
          metadata: { mockProvider: true }
        }
      });

      return { userId: user.id, workspaceId: workspace.id };
    });

    const token = await this.createSession(result.userId);
    this.setSessionCookie(response, token);

    return this.toAuthResponse(token, result.userId, result.workspaceId);
  }

  async logout(request: Request, response: Response) {
    const token = this.readSessionToken(request);
    if (token) {
      await this.prisma.session.updateMany({
        where: { tokenHash: hashToken(token), revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }

    response.clearCookie(sessionCookieName);
    return { ok: true };
  }

  async requireSession(request: Request): Promise<AuthenticatedSession> {
    const token = this.readSessionToken(request);
    if (!token) {
      throw new UnauthorizedException('Authentication required.');
    }

    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true }
    });

    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Session expired.');
    }

    if (session.user.status !== 'active') {
      throw new UnauthorizedException('Account is disabled.');
    }

    return {
      sessionId: session.id,
      userId: session.userId
    };
  }

  async getMe(request: Request) {
    const session = await this.requireSession(request);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      include: {
        memberships: {
          where: { disabledAt: null },
          include: { workspace: true },
          orderBy: { createdAt: 'asc' }
        },
        identities: {
          select: {
            provider: true,
            email: true,
            linkedAt: true,
            lastLoginAt: true
          }
        }
      }
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        status: user.status,
        identities: user.identities
      },
      workspaces: user.memberships.map((membership) => ({
        id: membership.workspace.id,
        name: membership.workspace.name,
        slug: membership.workspace.slug,
        role: membership.role
      }))
    };
  }

  async listWorkspaces(request: Request) {
    const session = await this.requireSession(request);
    const memberships = await this.prisma.workspaceMember.findMany({
      where: {
        userId: session.userId,
        disabledAt: null
      },
      include: { workspace: true },
      orderBy: { createdAt: 'asc' }
    });

    return memberships.map((membership) => ({
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      role: membership.role
    }));
  }

  private async createSession(userId: string, ttlDays = rememberedSessionTtlDays): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt
      }
    });

    return token;
  }

  private async createUniqueWorkspaceSlug(name: string): Promise<string> {
    const base = slugify(name) || 'workspace';
    let candidate = base;
    let suffix = 1;

    while (await this.prisma.workspace.findUnique({ where: { slug: candidate } })) {
      suffix += 1;
      candidate = `${base}-${suffix}`;
    }

    return candidate;
  }

  private setSessionCookie(response: Response, token: string, ttlDays = rememberedSessionTtlDays) {
    response.cookie(sessionCookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: ttlDays * 24 * 60 * 60 * 1000,
      path: '/'
    });
  }

  private readSessionToken(request: Request): string | undefined {
    const authorization = request.headers.authorization;
    if (authorization?.startsWith('Bearer ')) {
      return authorization.slice('Bearer '.length).trim();
    }

    return parseCookieHeader(request.headers.cookie)[sessionCookieName];
  }

  private toAuthResponse(token: string, userId: string, workspaceId?: string) {
    return {
      token,
      userId,
      workspaceId
    };
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  return Object.fromEntries(
    cookieHeader.split(';').map((cookie) => {
      const [name, ...valueParts] = cookie.trim().split('=');
      return [name, decodeURIComponent(valueParts.join('='))];
    })
  );
}
