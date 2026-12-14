import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';

type UserStatus = 'active' | 'disabled';

const DEFAULT_PROD_ADMIN_EMAILS = ['hongye1main@gmail.com', 'infranic.co@gmail.com'];
const RUNTIME_ONLINE_WINDOW_MS = 120_000;

export interface AdminUserListItem {
  id: string;
  email: string;
  name: string;
  status: UserStatus;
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
}

export interface AdminUserListResponse {
  summary: {
    total: number;
    active: number;
    disabled: number;
    onlineRuntimes: number;
  };
  items: AdminUserListItem[];
}

export interface AdminUserDetailResponse {
  user: {
    id: string;
    email: string;
    name: string;
    status: UserStatus;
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
}

function parseConfiguredAdminEmails(): string[] {
  const raw = process.env.MAXSOCIAL_ADMIN_EMAILS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function extractTaskModelAndSummary(result: unknown): { model: string | null; resultSummary: string | null } {
  if (!result || typeof result !== 'object') return { model: null, resultSummary: null };
  const record = result as Record<string, unknown>;
  const model = typeof record.model === 'string' && record.model.trim() ? record.model.trim() : null;
  const videoDraft = record.videoDraft && typeof record.videoDraft === 'object'
    ? (record.videoDraft as Record<string, unknown>)
    : null;
  if (videoDraft) {
    const title = typeof videoDraft.title === 'string' ? videoDraft.title.trim() : '';
    const narration = Array.isArray(videoDraft.narration)
      ? videoDraft.narration.filter((line): line is string => typeof line === 'string' && line.trim().length > 0)
      : [];
    const chars = narration.join('').length;
    if (title || narration.length) {
      return {
        model,
        resultSummary: [title ? `《${title}》` : '', narration.length ? `${narration.length} 段口播 · 约 ${chars} 字` : '']
          .filter(Boolean)
          .join(' — ')
      };
    }
  }
  if (typeof record.displayText === 'string' && record.displayText.trim()) {
    const compact = record.displayText.replace(/\s+/g, ' ').trim();
    return { model, resultSummary: compact.length > 140 ? `${compact.slice(0, 140)}…` : compact };
  }
  if (typeof record.summary === 'string' && record.summary.trim()) {
    const compact = record.summary.replace(/\s+/g, ' ').trim();
    return { model, resultSummary: compact.length > 140 ? `${compact.slice(0, 140)}…` : compact };
  }
  return { model, resultSummary: null };
}

@Injectable()
export class AdminUsersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async isPlatformAdmin(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        status: true,
        memberships: {
          where: { disabledAt: null, role: { in: ['owner', 'admin'] } },
          select: { id: true },
          take: 1
        }
      }
    });
    if (!user || user.status !== 'active') return false;

    const configured = parseConfiguredAdminEmails();
    const email = user.email.toLowerCase();
    if (configured.length > 0) {
      return configured.includes(email);
    }
    if (process.env.NODE_ENV === 'production') {
      return DEFAULT_PROD_ADMIN_EMAILS.includes(email);
    }
    return user.memberships.length > 0 || DEFAULT_PROD_ADMIN_EMAILS.includes(email);
  }

  async requirePlatformAdmin(userId: string | null, isService = false): Promise<void> {
    if (isService) return;
    const allowed = userId ? await this.isPlatformAdmin(userId) : false;
    if (!allowed) {
      throw new ForbiddenException('仅平台管理员可访问用户管理后台。');
    }
  }

  async getOverview(actorUserId: string | null, isService = false) {
    await this.requirePlatformAdmin(actorUserId, isService);
    const now = new Date();
    const onlineThreshold = new Date(now.getTime() - RUNTIME_ONLINE_WINDOW_MS);
    const shanghaiOffsetMs = 8 * 60 * 60 * 1000;
    const shanghaiNow = new Date(now.getTime() + shanghaiOffsetMs);
    const todayStartUtc = new Date(
      Date.UTC(shanghaiNow.getUTCFullYear(), shanghaiNow.getUTCMonth(), shanghaiNow.getUTCDate()) - shanghaiOffsetMs
    );
    const sevenDaysStartUtc = new Date(todayStartUtc.getTime() - 6 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      todayNewUsers,
      totalProjects,
      activeProjects,
      totalTasks,
      pendingOrRunningTasks,
      failedTasks,
      onlineRuntimes,
      recentUsers,
      recentProjects
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: todayStartUtc } } }),
      this.prisma.contentProject.count({ where: { status: { not: 'archived' } } }),
      this.prisma.contentProject.count({ where: { status: { in: ['planning', 'generating', 'editing', 'reviewing'] } } }),
      this.prisma.agentTask.count(),
      this.prisma.agentTask.count({ where: { status: { in: ['pending', 'running'] } } }),
      this.prisma.agentTask.count({ where: { status: { in: ['failed', 'interrupted'] } } }),
      this.prisma.agentRuntime.count({ where: { status: 'online', disabledAt: null, lastHeartbeatAt: { gt: onlineThreshold } } }),
      this.prisma.user.findMany({ where: { createdAt: { gte: sevenDaysStartUtc } }, select: { createdAt: true } }),
      this.prisma.contentProject.findMany({ where: { createdAt: { gte: sevenDaysStartUtc } }, select: { createdAt: true } })
    ]);

    const buckets: Array<{ key: string; label: string; users: number; projects: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(todayStartUtc.getTime() - i * 24 * 60 * 60 * 1000 + shanghaiOffsetMs);
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const key = `${d.getUTCFullYear()}-${mm}-${dd}`;
      buckets.push({ key, label: `${mm}-${dd}`, users: 0, projects: 0 });
    }
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));
    const toShanghaiKey = (dt: Date) => {
      const s = new Date(dt.getTime() + shanghaiOffsetMs);
      return `${s.getUTCFullYear()}-${String(s.getUTCMonth() + 1).padStart(2, '0')}-${String(s.getUTCDate()).padStart(2, '0')}`;
    };
    for (const u of recentUsers) {
      const b = bucketMap.get(toShanghaiKey(u.createdAt));
      if (b) b.users += 1;
    }
    for (const p of recentProjects) {
      const b = bucketMap.get(toShanghaiKey(p.createdAt));
      if (b) b.projects += 1;
    }

    return {
      summary: {
        totalUsers,
        todayNewUsers,
        totalProjects,
        activeProjects,
        totalTasks,
        pendingOrRunningTasks,
        failedTasks,
        onlineRuntimes
      },
      dailyTrend: buckets.map(({ label, users, projects }) => ({ label, users, projects }))
    };
  }

  async listRecentTasks(
    actorUserId: string | null,
    query: { status?: string; kind?: string },
    isService = false
  ) {
    await this.requirePlatformAdmin(actorUserId, isService);
    const status = query.status?.trim();
    const kind = query.kind?.trim();
    const tasks = await this.prisma.agentTask.findMany({
      where: {
        ...(status && status !== 'all' ? { status: status as never } : {}),
        ...(kind && kind !== 'all' ? { kind: kind as never } : {})
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 60,
      select: {
        id: true,
        workspaceId: true,
        projectId: true,
        project: { select: { title: true } },
        kind: true,
        status: true,
        failureReason: true,
        result: true,
        createdAt: true,
        completedAt: true
      }
    });
    const wsIds = [...new Set(tasks.map((t) => t.workspaceId))];
    const owners = wsIds.length
      ? await this.prisma.workspaceMember.findMany({
          where: { workspaceId: { in: wsIds }, disabledAt: null },
          orderBy: { createdAt: 'asc' },
          select: { workspaceId: true, user: { select: { email: true, name: true } } }
        })
      : [];
    const ownerByWs = new Map<string, { email: string; name: string }>();
    for (const m of owners) {
      if (!ownerByWs.has(m.workspaceId)) ownerByWs.set(m.workspaceId, m.user);
    }
    return {
      items: tasks.map((t) => {
        const { model, resultSummary } = extractTaskModelAndSummary(t.result);
        const owner = ownerByWs.get(t.workspaceId);
        return {
          id: t.id,
          projectId: t.projectId,
          projectTitle: t.project?.title ?? null,
          userEmail: owner?.email ?? null,
          userName: owner?.name ?? null,
          kind: t.kind,
          status: t.status,
          model,
          resultSummary,
          failureReason: t.failureReason,
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null
        };
      })
    };
  }

  async listUsers(
    actorUserId: string | null,
    query: { q?: string; status?: 'all' | 'active' | 'disabled' },
    isService = false
  ): Promise<AdminUserListResponse> {
    await this.requirePlatformAdmin(actorUserId, isService);

    const search = query.q?.trim();
    const statusFilter = query.status === 'active' || query.status === 'disabled' ? query.status : undefined;

    const [total, activeCount, disabledCount, onlineThreshold] = [
      await this.prisma.user.count(),
      await this.prisma.user.count({ where: { status: 'active' } }),
      await this.prisma.user.count({ where: { status: 'disabled' } }),
      new Date(Date.now() - RUNTIME_ONLINE_WINDOW_MS)
    ];

    const onlineRuntimes = await this.prisma.agentRuntime.count({
      where: { status: 'online', disabledAt: null, lastHeartbeatAt: { gt: onlineThreshold } }
    });

    const users = await this.prisma.user.findMany({
      where: {
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search
          ? {
              OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } }
              ]
            }
          : {})
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        identities: { select: { provider: true, lastLoginAt: true } },
        memberships: {
          where: { disabledAt: null },
          select: {
            workspaceId: true,
            role: true,
            workspace: { select: { id: true, name: true } }
          }
        }
      }
    });

    const workspaceIds = [...new Set(users.flatMap((u) => u.memberships.map((m) => m.workspaceId)))];

    const [projectGroups, taskGroups, failedTaskGroups, runtimes] = workspaceIds.length
      ? await Promise.all([
          this.prisma.contentProject.groupBy({
            by: ['workspaceId'],
            where: { workspaceId: { in: workspaceIds }, status: { not: 'archived' } },
            _count: { _all: true }
          }),
          this.prisma.agentTask.groupBy({
            by: ['workspaceId'],
            where: { workspaceId: { in: workspaceIds } },
            _count: { _all: true }
          }),
          this.prisma.agentTask.groupBy({
            by: ['workspaceId'],
            where: { workspaceId: { in: workspaceIds }, status: { in: ['failed', 'interrupted'] } },
            _count: { _all: true }
          }),
          this.prisma.agentRuntime.findMany({
            where: { workspaceId: { in: workspaceIds } },
            select: { workspaceId: true, status: true, disabledAt: true, lastHeartbeatAt: true }
          })
        ])
      : [[], [], [], []];

    const projectByWs = new Map(projectGroups.map((g) => [g.workspaceId, g._count._all]));
    const taskByWs = new Map(taskGroups.map((g) => [g.workspaceId, g._count._all]));
    const failedByWs = new Map(failedTaskGroups.map((g) => [g.workspaceId, g._count._all]));
    const runtimesByWs = new Map<string, typeof runtimes>();
    for (const rt of runtimes) {
      const list = runtimesByWs.get(rt.workspaceId) ?? [];
      list.push(rt);
      runtimesByWs.set(rt.workspaceId, list);
    }

    const items: AdminUserListItem[] = users.map((u) => {
      const wsIds = u.memberships.map((m) => m.workspaceId);
      const userRuntimes = wsIds.flatMap((wsId) => runtimesByWs.get(wsId) ?? []);
      const onlineRuntimeCount = userRuntimes.filter(
        (rt) => rt.status === 'online' && !rt.disabledAt && rt.lastHeartbeatAt && rt.lastHeartbeatAt > onlineThreshold
      ).length;
      const latestHeartbeatMs = userRuntimes.reduce((max, rt) => {
        const ms = rt.lastHeartbeatAt?.getTime() ?? 0;
        return ms > max ? ms : max;
      }, 0);
      const latestLoginMs = u.identities.reduce((max, id) => {
        const ms = id.lastLoginAt?.getTime() ?? 0;
        return ms > max ? ms : max;
      }, 0);

      return {
        id: u.id,
        email: u.email,
        name: u.name,
        status: u.status,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
        providers: [...new Set(u.identities.map((id) => id.provider))],
        lastLoginAt: latestLoginMs > 0 ? new Date(latestLoginMs).toISOString() : null,
        workspaces: u.memberships.map((m) => ({
          id: m.workspace.id,
          name: m.workspace.name,
          role: m.role
        })),
        projectCount: wsIds.reduce((sum, wsId) => sum + (projectByWs.get(wsId) ?? 0), 0),
        taskCount: wsIds.reduce((sum, wsId) => sum + (taskByWs.get(wsId) ?? 0), 0),
        failedTaskCount: wsIds.reduce((sum, wsId) => sum + (failedByWs.get(wsId) ?? 0), 0),
        runtimeCount: userRuntimes.length,
        onlineRuntimeCount,
        lastHeartbeatAt: latestHeartbeatMs > 0 ? new Date(latestHeartbeatMs).toISOString() : null
      };
    });

    return {
      summary: {
        total,
        active: activeCount,
        disabled: disabledCount,
        onlineRuntimes
      },
      items
    };
  }

  async getUserDetail(actorUserId: string | null, targetUserId: string, isService = false): Promise<AdminUserDetailResponse> {
    await this.requirePlatformAdmin(actorUserId, isService);

    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        identities: { select: { provider: true, lastLoginAt: true } },
        memberships: {
          where: { disabledAt: null },
          select: {
            workspaceId: true,
            role: true,
            createdAt: true,
            workspace: { select: { id: true, name: true } }
          }
        }
      }
    });
    if (!user) throw new NotFoundException('用户不存在。');

    const workspaceIds = user.memberships.map((m) => m.workspaceId);
    const onlineThreshold = new Date(Date.now() - RUNTIME_ONLINE_WINDOW_MS);

    const [runtimes, projects, tasks] = workspaceIds.length
      ? await Promise.all([
          this.prisma.agentRuntime.findMany({
            where: { workspaceId: { in: workspaceIds } },
            orderBy: [{ lastHeartbeatAt: 'desc' }, { createdAt: 'desc' }],
            take: 10,
            select: {
              id: true,
              workspaceId: true,
              name: true,
              status: true,
              disabledAt: true,
              lastHeartbeatAt: true,
              createdAt: true,
              capabilities: true
            }
          }),
          this.prisma.contentProject.findMany({
            where: { workspaceId: { in: workspaceIds } },
            orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
            take: 15,
            select: {
              id: true,
              workspaceId: true,
              title: true,
              status: true,
              createdAt: true,
              updatedAt: true
            }
          }),
          this.prisma.agentTask.findMany({
            where: { workspaceId: { in: workspaceIds } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 20,
            select: {
              id: true,
              workspaceId: true,
              projectId: true,
              project: { select: { title: true } },
              kind: true,
              status: true,
              failureReason: true,
              result: true,
              createdAt: true,
              completedAt: true
            }
          })
        ])
      : [[], [], []];

    const latestLoginMs = user.identities.reduce((max, id) => {
      const ms = id.lastLoginAt?.getTime() ?? 0;
      return ms > max ? ms : max;
    }, 0);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        status: user.status,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        providers: [...new Set(user.identities.map((id) => id.provider))],
        lastLoginAt: latestLoginMs > 0 ? new Date(latestLoginMs).toISOString() : null
      },
      workspaces: user.memberships.map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        role: m.role,
        createdAt: m.createdAt.toISOString()
      })),
      runtimes: runtimes.map((rt) => ({
        id: rt.id,
        workspaceId: rt.workspaceId,
        name: rt.name,
        status: rt.status,
        online: rt.status === 'online' && !rt.disabledAt && Boolean(rt.lastHeartbeatAt && rt.lastHeartbeatAt > onlineThreshold),
        disabledAt: rt.disabledAt?.toISOString() ?? null,
        lastHeartbeatAt: rt.lastHeartbeatAt?.toISOString() ?? null,
        createdAt: rt.createdAt.toISOString(),
        capabilityCount: Array.isArray(rt.capabilities) ? rt.capabilities.length : 0
      })),
      projects: projects.map((p) => ({
        id: p.id,
        workspaceId: p.workspaceId,
        title: p.title,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString()
      })),
      tasks: tasks.map((t) => {
        const { model, resultSummary } = extractTaskModelAndSummary(t.result);
        return {
          id: t.id,
          workspaceId: t.workspaceId,
          projectId: t.projectId,
          projectTitle: t.project?.title ?? null,
          kind: t.kind,
          status: t.status,
          failureReason: t.failureReason,
          model,
          resultSummary,
          createdAt: t.createdAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null
        };
      })
    };
  }

  async updateUserStatus(
    actorUserId: string | null,
    targetUserId: string,
    input: { status: UserStatus; reason?: string },
    isService = false
  ) {
    await this.requirePlatformAdmin(actorUserId, isService);
    if (actorUserId && actorUserId === targetUserId) {
      throw new BadRequestException('不能停用当前登录的管理员账号。');
    }
    if (input.status !== 'active' && input.status !== 'disabled') {
      throw new BadRequestException('无效的用户状态。');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, email: true, name: true, status: true }
    });
    if (!target) throw new NotFoundException('用户不存在。');

    const actorMembership = actorUserId
      ? await this.prisma.workspaceMember.findFirst({
          where: { userId: actorUserId, disabledAt: null },
          orderBy: { createdAt: 'asc' },
          select: { workspaceId: true }
        })
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.user.update({
        where: { id: targetUserId },
        data: { status: input.status },
        select: { id: true, email: true, name: true, status: true, updatedAt: true }
      });
      if (input.status === 'disabled') {
        await tx.session.deleteMany({ where: { userId: targetUserId } });
      }
      if (actorMembership?.workspaceId && actorUserId) {
        await tx.auditEvent.create({
          data: {
            workspaceId: actorMembership.workspaceId,
            actorUserId,
            action: 'admin.user_status_updated',
            entityType: 'User',
            entityId: targetUserId,
            metadata: {
              targetEmail: target.email,
              previousStatus: target.status,
              nextStatus: input.status,
              reason: input.reason?.trim() || null
            }
          }
        });
      }
      return next;
    });

    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      status: updated.status,
      updatedAt: updated.updatedAt.toISOString()
    };
  }
}
