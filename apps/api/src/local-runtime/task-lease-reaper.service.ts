import { Inject, Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { pruneStaleArtifactParts } from '../projects/managed-artifacts.js';
import { expireTaskLeases } from './task-leases.js';

const PART_GC_INTERVAL_MS = 60 * 60 * 1000;

@Injectable()
export class TaskLeaseReaper implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private lastPartGcAt = 0;
  private readonly logger = new Logger(TaskLeaseReaper.name);
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  onModuleInit() {
    this.timer = setInterval(() => { void this.sweep(); }, 15000);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }
  private async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const workspaces = await this.prisma.agentTask.findMany({ where: { status: { in: ['running', 'claimed', 'cancel_requested'] }, OR: [{ leaseExpiresAt: { lt: new Date() } }, { leaseExpiresAt: null }] }, distinct: ['workspaceId'], select: { workspaceId: true }, take: 100 });
      for (const workspace of workspaces) await expireTaskLeases(this.prisma, workspace.workspaceId);
      if (Date.now() - this.lastPartGcAt >= PART_GC_INTERVAL_MS) {
        this.lastPartGcAt = Date.now();
        const removed = await pruneStaleArtifactParts().catch(() => 0);
        if (removed > 0) this.logger.log(`Pruned ${removed} stale artifact chunk/temp files.`);
      }
    } catch { this.logger.warn('Lease expiry sweep failed; it will retry on the next interval.'); }
    finally { this.sweeping = false; }
  }
}
