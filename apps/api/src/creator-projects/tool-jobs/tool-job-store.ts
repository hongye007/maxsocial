import type { PrismaService } from '../../prisma.service.js';

/**
 * Toolbox job persistence (人物复刻 / 三视图 / 超分 / 服装提取).
 *
 * Jobs used to live in a single SystemSetting JSON array (`character_swap.jobs`, capped at 50,
 * read-modify-write). They now live one-per-row in the `ToolJob` table. The full job record is kept
 * in `payload` so the public API response shape is unchanged; the indexed columns mirror the fields
 * needed for listing, scheduling and lineage (`parentJobId`).
 */

export const LEGACY_JOBS_SETTING_KEY = 'character_swap.jobs';
export const TOOL_JOB_LIST_LIMIT = 100;

export interface ToolJobRecordShape {
  id: string;
  workspaceId: string;
  kind?: string;
  status: string;
  stage: string;
  projectId?: string;
  promotedProjectId?: string;
  parentJobId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ToolJobRow {
  id: string;
  workspaceId: string;
  kind: string;
  status: string;
  stage: string | null;
  parentJobId: string | null;
  projectId: string | null;
  promotedProjectId: string | null;
  payload: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface ToolJobRowData {
  id: string;
  workspaceId: string;
  kind: string;
  status: string;
  stage: string | null;
  parentJobId: string | null;
  projectId: string | null;
  promotedProjectId: string | null;
  payload: Record<string, unknown>;
  createdAt: Date;
}

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value === 'string' || value instanceof Date) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback;
}

/** Pure: job record -> ToolJob row data. Columns mirror payload; payload keeps the full record. */
export function toolJobRecordToRow<T extends ToolJobRecordShape>(record: T, now = new Date()): ToolJobRowData {
  const payload = JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    kind: record.kind ?? 'character_swap',
    status: record.status,
    stage: record.stage ?? null,
    parentJobId: record.parentJobId ?? null,
    projectId: record.projectId ?? null,
    promotedProjectId: record.promotedProjectId ?? null,
    payload,
    createdAt: parseDate(record.createdAt, now)
  };
}

/** Pure: ToolJob row -> job record. Columns win over payload so indexed state is authoritative. */
export function toolJobRowToRecord<T extends ToolJobRecordShape>(row: ToolJobRow): T {
  const payload = (row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload
    : {}) as Record<string, unknown>;
  const record: Record<string, unknown> = {
    ...payload,
    id: row.id,
    workspaceId: row.workspaceId,
    kind: row.kind,
    status: row.status,
    stage: row.stage ?? (typeof payload.stage === 'string' ? payload.stage : row.status),
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : row.createdAt.toISOString(),
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : row.updatedAt.toISOString()
  };
  if (row.parentJobId) record.parentJobId = row.parentJobId;
  else delete record.parentJobId;
  if (row.projectId) record.projectId = row.projectId;
  else delete record.projectId;
  if (row.promotedProjectId) record.promotedProjectId = row.promotedProjectId;
  else delete record.promotedProjectId;
  return record as T;
}

/** Pure: pick legacy records that are valid and belong to the workspace (dedup by id, first wins). */
export function selectLegacyJobsForImport<T extends ToolJobRecordShape>(value: unknown, workspaceId: string): T[] {
  const list = (value as { jobs?: unknown } | null)?.jobs;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<ToolJobRecordShape>;
    if (typeof rec.id !== 'string' || !rec.id || seen.has(rec.id)) continue;
    if (typeof rec.status !== 'string') continue;
    if (rec.workspaceId && rec.workspaceId !== workspaceId) continue;
    seen.add(rec.id);
    const now = new Date().toISOString();
    out.push({
      ...(item as T),
      workspaceId,
      stage: typeof rec.stage === 'string' ? rec.stage : rec.status,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now
    });
  }
  return out;
}

type ToolJobDelegate = {
  findMany(args: unknown): Promise<ToolJobRow[]>;
  findFirst(args: unknown): Promise<ToolJobRow | null>;
  count(args: unknown): Promise<number>;
  create(args: unknown): Promise<ToolJobRow>;
  update(args: unknown): Promise<ToolJobRow>;
  upsert(args: unknown): Promise<ToolJobRow>;
  deleteMany(args: unknown): Promise<{ count: number }>;
};

export class ToolJobStore<T extends ToolJobRecordShape> {
  private readonly importedWorkspaces = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  private get table(): ToolJobDelegate {
    return (this.prisma as unknown as { toolJob: ToolJobDelegate }).toolJob;
  }

  /**
   * One-time lazy import of the legacy SystemSetting array. Idempotent: upsert by id with an empty
   * update, so re-running never overwrites newer rows. The legacy setting is left untouched.
   */
  async ensureImported(workspaceId: string): Promise<void> {
    if (this.importedWorkspaces.has(workspaceId)) return;
    const existing = await this.table.count({ where: { workspaceId } });
    if (existing === 0) {
      const row = await this.prisma.systemSetting.findUnique({
        where: { scope_key: { scope: `workspace:${workspaceId}`, key: LEGACY_JOBS_SETTING_KEY } }
      });
      const legacy = selectLegacyJobsForImport<T>(row?.value ?? null, workspaceId);
      for (const record of legacy) {
        const data = toolJobRecordToRow(record);
        await this.table.upsert({ where: { id: data.id }, create: data, update: {} });
      }
    }
    this.importedWorkspaces.add(workspaceId);
  }

  async list(workspaceId: string, limit = TOOL_JOB_LIST_LIMIT): Promise<T[]> {
    await this.ensureImported(workspaceId);
    const rows = await this.table.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: limit
    });
    return rows.map((row) => toolJobRowToRecord<T>(row));
  }

  async listByStatus(workspaceId: string, statuses: string[], order: 'asc' | 'desc' = 'asc'): Promise<T[]> {
    await this.ensureImported(workspaceId);
    const rows = await this.table.findMany({
      where: { workspaceId, status: { in: statuses } },
      orderBy: { createdAt: order },
      take: TOOL_JOB_LIST_LIMIT
    });
    return rows.map((row) => toolJobRowToRecord<T>(row));
  }

  async get(workspaceId: string, id: string): Promise<T | null> {
    await this.ensureImported(workspaceId);
    const row = await this.table.findFirst({ where: { id, workspaceId } });
    return row ? toolJobRowToRecord<T>(row) : null;
  }

  /** Find the job whose output became a given library/project file version (lineage inference). */
  async findByOutputVersion(workspaceId: string, versionId: string): Promise<T | null> {
    await this.ensureImported(workspaceId);
    const row = await this.table.findFirst({
      where: {
        workspaceId,
        OR: [
          { payload: { path: ['libraryVersionId'], equals: versionId } },
          { payload: { path: ['outputVersionId'], equals: versionId } }
        ]
      },
      orderBy: { createdAt: 'desc' }
    });
    return row ? toolJobRowToRecord<T>(row) : null;
  }

  async create(record: T): Promise<T> {
    await this.ensureImported(record.workspaceId);
    const data = toolJobRecordToRow(record);
    const row = await this.table.create({ data });
    return toolJobRowToRecord<T>(row);
  }

  /** Persist a full record (by id, scoped to its workspace). */
  async save(record: T): Promise<T> {
    const data = toolJobRecordToRow(record);
    const { id, workspaceId: _ws, createdAt: _created, ...rest } = data;
    const row = await this.table.update({ where: { id }, data: rest });
    if (row.workspaceId !== record.workspaceId) {
      throw new Error('Tool job workspace mismatch.');
    }
    return toolJobRowToRecord<T>(row);
  }

  /** Read-merge-write a single row. Much narrower race window than the old whole-array write. */
  async patch(workspaceId: string, id: string, patch: Partial<T>): Promise<T | null> {
    const current = await this.get(workspaceId, id);
    if (!current) return null;
    return this.save({ ...current, ...patch, id, workspaceId } as T);
  }

  async delete(workspaceId: string, id: string): Promise<void> {
    await this.table.deleteMany({ where: { id, workspaceId } });
  }

  /** Workspaces that currently have scheduled jobs (also triggers legacy import for legacy-only ones). */
  async workspacesWithScheduledJobs(): Promise<string[]> {
    const legacyRows = await this.prisma.systemSetting.findMany({
      where: { key: LEGACY_JOBS_SETTING_KEY },
      select: { workspaceId: true }
    });
    for (const row of legacyRows) {
      if (row.workspaceId) await this.ensureImported(row.workspaceId).catch(() => undefined);
    }
    const rows = await this.table.findMany({
      where: { status: 'scheduled' },
      distinct: ['workspaceId'],
      select: { workspaceId: true }
    });
    return rows.map((r) => r.workspaceId);
  }
}
