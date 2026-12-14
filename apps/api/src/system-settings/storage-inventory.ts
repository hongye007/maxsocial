import { lstat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import type { PrismaService } from '../prisma.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';

const pageSize = 50;
const diskBackends = ['managed_artifact', 'creator_upload'];

export async function storageInventory(db: PrismaService, workspaceId: string, page: number, projectId?: string, filePage = 1) {
  const scope = { workspaceId };
  const [total, archived, objects, projects] = await db.$transaction([
    db.contentProject.count({ where: scope }),
    db.contentProject.count({ where: { ...scope, status: 'archived' } }),
    db.storageObject.aggregate({ where: { ...scope, state: 'committed', backend: { in: diskBackends } }, _sum: { byteSize: true }, _count: true }),
    db.contentProject.findMany({
      where: scope,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, title: true, status: true }
    })
  ], { isolationLevel: 'RepeatableRead' });
  return {
    counts: { total, active: total - archived, archived },
    registered: { objects: objects._count, bytes: objects._sum.byteSize ?? 0 },
    projects, page, pageSize,
    project: projectId ? await inventoryProject(db, workspaceId, projectId, filePage) : null
  };
}

async function inventoryProject(db: PrismaService, workspaceId: string, id: string, page: number) {
  const project = await db.contentProject.findFirst({
    where: { workspaceId, id },
    select: { id: true, title: true, status: true }
  });
  if (!project) throw new NotFoundException('Content project not found.');
  const refs: Prisma.FileReferenceWhereInput = {
    workspaceId,
    projectId: id,
    file: { workspaceId, state: { not: 'deleted' } },
    version: { workspaceId, storageObject: { workspaceId } },
    NOT: { role: { startsWith: 'library_detached:' } }
  };
  const [files, versions, count, legacyAssetRecords, rows] = await db.$transaction([
    db.fileReference.groupBy({ by: ['fileId'], where: refs, orderBy: { fileId: 'asc' } }),
    db.fileReference.groupBy({ by: ['versionId'], where: refs, orderBy: { versionId: 'asc' } }),
    db.fileReference.count({ where: refs }),
    db.asset.count({ where: { workspaceId, projectId: id } }),
    db.fileReference.findMany({
      where: refs,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, role: true, fileId: true, versionId: true,
        file: { select: { headVersionId: true, state: true } },
        version: {
          select: {
            ordinal: true, filename: true, byteSize: true,
            storageObject: { select: { id: true, key: true, backend: true, state: true, byteSize: true } }
          }
        }
      }
    })
  ], { isolationLevel: 'RepeatableRead' });

  const availability = new Map<string, Promise<Awaited<ReturnType<typeof checkManagedFile>>>>();
  let workspaceDirectory: Promise<boolean> | undefined;
  return {
    ...project, files: files.length, versions: versions.length, references: count, legacyAssetRecords, page,
    rows: await Promise.all(rows.map(async ({ id, role, fileId, versionId, file, version }) => {
      const object = version.storageObject;
      if (!availability.has(object.id)) {
        workspaceDirectory ??= lstat(dirname(managedArtifactPath(workspaceId, 'inventory')))
          .then(entry => entry.isDirectory()).catch(() => false);
        availability.set(object.id, checkManagedFile(workspaceId, object, workspaceDirectory));
      }
      return {
        id, role, fileId, versionId, ordinal: version.ordinal, filename: version.filename, byteSize: version.byteSize,
        isHead: file.headVersionId === versionId, fileState: file.state, availability: await availability.get(object.id)!
      };
    }))
  };
}

async function checkManagedFile(
  workspaceId: string, object: { backend: string; key: string; state: string; byteSize: number }, workspaceDirectory: Promise<boolean>
) {
  if (object.state !== 'committed' || !diskBackends.includes(object.backend)) return 'unchecked';
  try {
    if (!await workspaceDirectory) return 'unavailable';
    const stat = await lstat(managedArtifactPath(workspaceId, object.key));
    return stat.isFile() && stat.size === object.byteSize ? 'present' : 'unavailable';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unavailable';
  }
}
