import { builtinCreationSkills } from '../skills/builtin-skills.js';
import type { Prisma } from '@maxsocial/db';
import { creationTemplateSkills, imageCreationPresetIds, creationPresetSchema, creationPresets, nativeProductionMode, productionImageMaxBytes, projectMediaMaxBytes, projectMediaPinsSchema } from '@maxsocial/shared';

export const reusableRole = 'workspace_asset';

export function reusableMediaScope(workspaceId: string): Prisma.FileReferenceWhereInput {
  return { workspaceId, role: reusableRole, file: { state: 'active' }, version: { storageObject: { state: 'committed' } } };
}

export async function listReusableMedia(db: Pick<Prisma.TransactionClient, 'fileReference'>, workspaceId: string) {
  const rows = await db.fileReference.findMany({
    where: reusableMediaScope(workspaceId),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100,
    distinct: ['versionId'],
    select: { id: true, projectId: true, fileId: true, versionId: true, createdAt: true, file: { select: { defaultName: true, originProjectId: true, originProject: { select: { title: true } } } }, version: {
      select: { filename: true, contentType: true, byteSize: true, sha256: true, ordinal: true, provenance: true, createdAt: true, storageObject: { select: { backend: true } } }
    } }
  });
  return rows.map(({ file, version, ...rest }) => ({
    ...rest,
    file: { originProjectId: file.originProjectId, originProject: file.originProject },
    version: { ...version, filename: file.defaultName || version.filename }
  }));
}

export async function creationLibrary(db: Prisma.TransactionClient, workspaceId: string, preset: string | undefined, ready: boolean, projectId?: string) {
  const selected = creationPresetSchema.safeParse(preset);
  const catalogIds = new Set([...imageCreationPresetIds, ...(selected.success ? [selected.data] : [])]);
  const catalogTemplates = [...catalogIds].map(id => {
    const template = creationPresets[id];
    const mode = nativeProductionMode(id);
    const status = preset && preset !== id ? 'outside_project_template'
      : !ready ? 'runtime_not_ready' : 'available';
    return {
      id, name: template.nameZh, skill: creationTemplateSkills[id].skills[0],
      mode: template.mode, status, executable: status === 'available' && Boolean(mode),
      limits: mode === 'carousel' ? '4–6 PNG/JPEG' : 'One PNG/JPEG'
    };
  });
  const templates = catalogTemplates.filter(template => preset ? template.id === preset : Boolean(nativeProductionMode(template.id)));
  const media = (await listReusableMedia(db, workspaceId)).filter(({ version }) =>
    ['image/png', 'image/jpeg'].includes(version.contentType) && version.byteSize <= productionImageMaxBytes)
    .slice(0, 40).map(({ versionId, version }) => ({ versionId, filename: version.filename }));
  const projectMedia = projectId ? (await db.fileReference.findMany({
    where: { workspaceId, projectId, role: { in: ['library_upload', 'library_shared'] }, file: { state: 'active' },
      version: { contentType: { in: ['image/png', 'image/jpeg'] }, byteSize: { lte: projectMediaMaxBytes },
        storageObject: { state: 'committed', backend: { in: ['creator_upload', 'managed_artifact'] } } } },
    orderBy: { createdAt: 'desc' }, take: 30, distinct: ['versionId'],
    select: { versionId: true, version: { select: { filename: true, provenance: true, sha256: true, contentType: true, byteSize: true } } }
  })).map(({ versionId, version }) => {
    const prompt = (version.provenance as { prompt?: unknown } | null)?.prompt;
    return { versionId, filename: version.filename, contentType: version.contentType, byteSize: version.byteSize, sha256: version.sha256,
      description: typeof prompt === 'string' ? prompt.slice(0, 600) : undefined,
      graphicCompatible: version.byteSize <= productionImageMaxBytes };
  }) : [];
  const skills = builtinCreationSkills.map(({ id, name, nameZh, tags }) => ({
    id, name, nameZh, tags,
    templates: catalogTemplates.flatMap(template =>
      (creationTemplateSkills[template.id].skills as readonly string[]).includes(id)
        ? [{ id: template.id, binding: creationTemplateSkills[template.id].binding, status: template.status }]
        : [])
  }));
  return { skills, templates, media, projectMedia };
}

export function pinProjectMedia(media: Awaited<ReturnType<typeof creationLibrary>>['projectMedia']) {
  const pins = [];
  let total = 0;
  for (const { graphicCompatible: _graphicCompatible, ...pin } of media) {
    if (total + pin.byteSize > 128 * 1024 * 1024) continue;
    pins.push(pin);
    total += pin.byteSize;
  }
  return projectMediaPinsSchema.parse(pins);
}
