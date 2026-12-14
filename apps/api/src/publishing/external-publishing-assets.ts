import { BadRequestException, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Prisma } from '@maxsocial/db';
import { externalPublishUploadMaxBytes, externalPublishVideoSchema } from '@maxsocial/shared';
import { probeVideo } from '../creator-projects/project-library.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import type { PrismaService } from '../prisma.service.js';
import { hydrateExternalAssetIfMissing } from './publish-cloud-sync.service.js';

const externalAssetSelect = {
  id: true, filename: true, contentType: true, byteSize: true, sha256: true, videoMetadata: true, cloudStorageKey: true, cloudSyncedAt: true
} as const;

export async function getDraftAssets(db: Prisma.TransactionClient, workspaceId: string, userId: string, assetIds: string[], coverAssetId?: string, inspectVideo: 'preview' | 'confirm' | false = false) {
  const ids = [...assetIds, ...(coverAssetId ? [coverAssetId] : [])];
  if (new Set(ids).size !== ids.length) throw new BadRequestException('Each publishing asset can only be selected once.');
  if (!ids.length) return { media: [], cover: undefined };
  const records = await db.externalPublishAsset.findMany({
    where: { workspaceId, userId, id: { in: ids } },
    select: externalAssetSelect
  });
  const byId = new Map(records.map((record) => [record.id, record]));
  if (records.length !== ids.length) throw new BadRequestException('A publishing asset does not belong to this draft owner and workspace.');
  const cover = coverAssetId ? byId.get(coverAssetId) : undefined;
  if (cover && !cover.contentType.startsWith('image/')) throw new BadRequestException('The cover must be an image.');
  const media = assetIds.map((id) => byId.get(id)!);
  const videos = media.filter((asset) => asset.contentType === 'video/mp4');
  if ((videos.length && media.length !== 1) || (cover && !videos.length)) {
    throw new BadRequestException('Choose one video or an image collection. A separate cover requires a video.');
  }
  if (inspectVideo && videos.length) {
    const video = videos[0];
    const stored = externalPublishVideoSchema.safeParse(video.videoMetadata);
    const videoMetadata = stored.success ? stored.data : await probeVideo(managedArtifactPath(workspaceId, video.id), true).catch((error: unknown) => {
      if (inspectVideo === 'confirm') throw error;
      return undefined;
    });
    if (!videoMetadata) return { media, cover };
    return { media: [{ ...video, videoMetadata }], cover };
  }
  return { media, cover };
}

export async function uploadExternalAsset(db: Prisma.TransactionClient, workspaceId: string, userId: string, upload?: { originalname: string; buffer: Buffer }) {
  if (!upload?.buffer.length || upload.buffer.length > externalPublishUploadMaxBytes) {
    throw new BadRequestException('Select a nonempty file up to 64 MiB.');
  }
  const filename = upload.originalname.normalize('NFC').trim();
  const hasControlCharacter = [...filename].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
  if (!filename || filename.length > 160 || filename.includes('/') || filename.includes('\\') || hasControlCharacter) {
    throw new BadRequestException('Invalid filename.');
  }
  const bytes = upload.buffer;
  const contentType = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
    : bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'image/jpeg'
    : bytes.subarray(4, 8).toString() === 'ftyp' ? 'video/mp4' : null;
  if (!contentType) throw new BadRequestException('Use PNG, JPEG or MP4 publishing media.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const identity = { workspaceId, userId, sha256, filename };
  const where = { workspaceId_userId_sha256_filename: identity };
  const existing = await db.externalPublishAsset.findUnique({ where, select: externalAssetSelect });
  if (existing) return existing;

  const id = randomUUID();
  const path = managedArtifactPath(workspaceId, id);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let retained = false;
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600, flush: true });
    const videoMetadata = contentType === 'video/mp4' ? await probeVideo(path, true) : undefined;
    const result = await db.externalPublishAsset.createMany({
      data: { id, ...identity, contentType, byteSize: bytes.length, videoMetadata },
      skipDuplicates: true
    });
    retained = result.count === 1;
    return await db.externalPublishAsset.findUniqueOrThrow({ where, select: externalAssetSelect });
  } finally {
    if (!retained) await rm(path, { force: true });
  }
}

export async function openExternalAsset(db: Prisma.TransactionClient, workspaceId: string, userId: string, id: string) {
  const asset = await db.externalPublishAsset.findFirst({
    where: { id, workspaceId, OR: [{ userId }, { shared: true }] },
    select: externalAssetSelect
  });
  if (!asset) throw new NotFoundException('Publishing asset not found.');
  await hydrateExternalAssetIfMissing(db as unknown as PrismaService, workspaceId, asset);
  return { ...asset, stream: createReadStream(managedArtifactPath(workspaceId, asset.id)) };
}
