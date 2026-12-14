import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import {
  creationTemplateSkills, graphicPageCountMatches, graphicPostCapability, graphicPostSchema, creationPresetSchema, nativeProductionRecipeId
} from '@maxsocial/shared';
import { readEffectiveRuntimeCapabilities } from '../local-runtime/local-runtime.service.js';
import { canonicalDigest } from './creator-contract.js';
import { nativeProductionActive, nativeRuntimeReady } from './native-production.js';
import { loadProductionImages, retainProductionImages } from './production-materials.js';

export async function queueGraphicProduction(
  tx: Prisma.TransactionClient, userId: string, workspaceId: string, projectId: string, preset: string | undefined,
  revision: { id: string; productionDigest: string; sourceIds: Prisma.JsonValue; skillSelection: Prisma.JsonValue }
) {
  const selection = revision.skillSelection as { graphic?: unknown; recipeId?: string } | null;
  if (!selection?.graphic) return null;
  const graphic = graphicPostSchema.parse(selection.graphic);
  if (selection.recipeId !== nativeProductionRecipeId || !graphicPageCountMatches(preset, graphic.pages.length)) {
    throw new ConflictException('图文方案与当前预设不匹配。');
  }
  if (graphic.pages.some(page => page.visual.kind === 'user')) return null;
  const requestKey = 'graphic:' + revision.id;
  const existing = await tx.agentTask.findFirst({
    where: { workspaceId, requestKey },
    select: { id: true, status: true }
  });
  if (existing) return existing;
  if (await tx.agentTask.findFirst({ where: { workspaceId, projectId, status: { in: nativeProductionActive }, kind: { not: 'project_copilot' } } })) {
    throw new ConflictException('此项目已有制作任务正在执行。');
  }
  const runtimes = await tx.agentRuntime.findMany({where:{workspaceId,status:'online'},orderBy:{lastHeartbeatAt:'desc'}});
  const runtime = runtimes.find(item => nativeRuntimeReady(item)
    && readEffectiveRuntimeCapabilities(item.capabilities, item.providerManifest).includes(graphicPostCapability));
  if (!runtime) throw new ConflictException('图文执行服务未就绪。连接支持图文排版的 Runtime 后重新确认。');
  const requested = [...new Set(graphic.pages.flatMap(page => page.visual.kind === 'reuse' ? [page.visual.versionId] : []))];
  const materials = await loadProductionImages(tx, workspaceId, projectId, requested);
  await retainProductionImages(tx, workspaceId, projectId, materials.map(item => item.pin));
  const images = graphic.pages.map(({ visual }) => {
    if (visual.kind !== 'reuse') return null;
    const image = materials.find(item => item.pin.fileVersionId === visual.versionId)!;
    return { encoded: image.encoded, sha256: image.pin.sha256, type: image.contentType === 'image/png' ? 'png' : 'jpeg' };
  });
  const templateId = creationPresetSchema.parse(preset);
  const sources = await tx.projectSource.findMany({ where: { workspaceId, projectId, id: { in: revision.sourceIds as string[] } },
    orderBy: {id:'asc'}, select: {id:true,snapshot:true,snapshotDigest:true} });
  const nativeProduction = { preset:templateId, mode:graphic.pages.length === 1 ? 'image' : 'carousel',
    recipeId:nativeProductionRecipeId, recipeVersion:'1.0.0', skill:creationTemplateSkills[templateId].skills[0],
    skillMode:graphic.pages.length === 1 ? 'single-image' : 'carousel', copy:graphic.caption, graphic, sources,
    images, materialPins:materials.map(item => item.pin) };
  const generationLimit = graphic.pages.filter(page => page.visual.kind === 'generate').length;
  const resources = { projectId, confirmedRevisionId:revision.id, productionDigest:revision.productionDigest, runtimeId:runtime.id, nativeProduction,
    permissions:{tools:generationLimit ? ['recipe.render','atomflow.generate'] : ['recipe.render'], externalSend:false, paidCalls:generationLimit > 0, generationLimit} };
  const planDigest = canonicalDigest(resources);
  const grant = await tx.capabilityGrant.create({data:{workspaceId,projectId,subjectUserId:userId,runtimeId:runtime.id,
    planDigest,resources,expiresAt:new Date(Date.now()+3600000)}});
  const task = await tx.agentTask.create({data:{workspaceId,projectId,kind:'render',requestKey,projectRevisionId:revision.id,
    capabilityGrantId:grant.id,inputDigest:planDigest,input:{source:'content-project-media-task',nativeProduction}},
    select:{id:true,status:true}});
  await tx.auditEvent.create({data:{workspaceId,actorUserId:userId,action:'creator_project.graphic_production_started',
    entityType:'AgentTask',entityId:task.id,metadata:{projectId,revisionId:revision.id,grantId:grant.id,generationLimit,externalSend:false}}});
  return task;
}
