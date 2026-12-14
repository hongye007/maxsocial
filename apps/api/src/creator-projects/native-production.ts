import { loadProductionImages } from './production-materials.js';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { AgentTaskStatus, Prisma } from '@maxsocial/db';
import { creationTemplateSkills, creationPresetSchema, creationPresets, nativeProductionCapability, nativeProductionMode, nativeProductionInputSchema, nativeProductionRecipeId } from '@maxsocial/shared';
import type { z } from 'zod';
import { readEffectiveRuntimeCapabilities } from '../local-runtime/local-runtime.service.js';
import { canonicalDigest } from './creator-contract.js';

export const nativeProductionActive: AgentTaskStatus[] = ['pending', 'claimed', 'running', 'cancel_requested'];
const nativePermissions = { tools: ['recipe.render'], externalSend: false, paidCalls: false };

export function nativeRuntimeReady(runtime: {
  status: string; disabledAt: Date | null; lastHeartbeatAt: Date | null;
  capabilities: Prisma.JsonValue; providerManifest: Prisma.JsonValue | null;
}) {
  const capabilities = readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest);
  return runtime.status === 'online' && !runtime.disabledAt && runtime.lastHeartbeatAt !== null
    && Date.now() - runtime.lastHeartbeatAt.getTime() < 120000
    && [nativeProductionCapability, 'creator_contract_v1', 'task_lease_v1'].every(capability => capabilities.includes(capability));
}

export async function resolveNativeProduction(tx: Prisma.TransactionClient, workspaceId: string, projectId: string,
  revisionId: string, input: z.infer<typeof nativeProductionInputSchema>) {
  const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, include: { confirmedRevision: true } });
  const revision = project?.confirmedRevision;
  if (!project || !revision || revision.id !== revisionId || project.headRevisionId !== revision.id) {
    throw new ConflictException('Confirm the current Brief before preparing production.');
  }
  const preset = (revision.brief as { creationPreset?: string }).creationPreset;
  const mode = nativeProductionMode(preset);
  if (!mode || !preset) throw new ConflictException('This template requires its own production preparation.');
  const count = input.imageVersionIds?.length ?? input.images?.length ?? 0;
  if ((mode === 'image' && count !== 1) || (mode === 'carousel' && count < 4)) {
    throw new BadRequestException('Upload one image for a single post, or four to six for a carousel.');
  }
  const pinned = input.imageVersionIds ? await loadProductionImages(tx,workspaceId,projectId,input.imageVersionIds) : [];
  const images = input.images ? input.images.map(encoded => {
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.toString('base64') !== encoded) throw new BadRequestException('Invalid image encoding.');
    if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { type: 'png', encoded };
    if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return { type: 'jpeg', encoded };
    throw new BadRequestException('Only PNG and JPEG materials are accepted.');
  }) : pinned.map(image => ({type:image.contentType==='image/png'?'png':'jpeg',encoded:image.encoded,sha256:image.pin.sha256}));
  const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, status: 'online' }, orderBy: { lastHeartbeatAt: 'desc' } });
  const runtime = runtimes.find(nativeRuntimeReady);
  if (!runtime) throw new ConflictException('Start an updated Runtime with FFmpeg and FFprobe before preparing production.');
  const sourceIds = revision.sourceIds as string[];
  const sources = await tx.projectSource.findMany({ where: { workspaceId, projectId, id: { in: sourceIds } }, orderBy: { id: 'asc' }, select: { id: true, snapshot: true, snapshotDigest: true } });
  const templateId = creationPresetSchema.parse(preset);
  const template = creationPresets[templateId];
  const compatibleSkills: readonly string[] = creationTemplateSkills[templateId].skills;
  const pin = revision.skillSelection as { recipeId?: string; skillVersionId?: string; templateVersionId?: string; manifestDigest?: string } | null;
  const [version, skillVersion] = pin?.recipeId === nativeProductionRecipeId ? await Promise.all([
    tx.templateVersion.findFirst({ where: { id: pin.templateVersionId, workspaceId, template: { key: preset, workspaceId } } }),
    tx.skillVersion.findFirst({ where: { id: pin.skillVersionId, workspaceId, trust: 'approved_builtin', skill: { workspaceId, source: 'builtin_registry' } } })
  ]) : [null, null];
  const manifest = skillVersion?.manifest as { skill?: string; name?: string; modes?: string[]; executor?: string; recipeId?: string } | undefined;
  const compatible = !!manifest?.skill && compatibleSkills.includes(manifest.skill);
  if (pin?.recipeId === nativeProductionRecipeId && (!version || !skillVersion || !compatible || manifest?.executor !== 'native_production' || manifest.recipeId !== nativeProductionRecipeId ||
      skillVersion.manifestDigest !== pin.manifestDigest || canonicalDigest(skillVersion.manifest) !== pin.manifestDigest ||
      canonicalDigest(version.configuration) !== version.digest || (version.skillVersionId && version.skillVersionId !== skillVersion.id))) {
    throw new ConflictException('The selected Skill or template version is unavailable or incompatible.');
  }
  const nativeProduction = {
    preset, mode, recipeId: nativeProductionRecipeId, recipeVersion: '1.0.0',
    skill: manifest?.skill ?? manifest?.name ?? compatibleSkills[0], skillMode: template.mode, ...(version && skillVersion ? { library: { skillVersionId: skillVersion.id, templateVersionId: version.id, configuration: version.configuration } } : {}), images, copy: input.copy, sources, ...(pinned.length ? {materialPins:pinned.map(image=>image.pin)} : {})
  };
  const resolved = { projectId, confirmedRevisionId: revision.id, productionDigest: revision.productionDigest,
    runtimeId: runtime.id, permissions: nativePermissions, nativeProduction };
  return { ...resolved, planDigest: canonicalDigest(resolved) };
}
