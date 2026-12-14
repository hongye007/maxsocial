import { pinReusableVisualAssets } from './reference-extraction.js';
import { builtinFilmThemes, customBgmContentTypes, customBgmPinSchema, isMotionSkillChoice, motionSkillIdentity, motionSkillRelease, projectMediaCapability, projectMediaPinsSchema, readBuiltinFilmTheme,
  skillPackageManifestSchema, usableSkillPackageAssets, validateFilmTheme, type CustomBgmPin, type SoundDesignOption } from '@maxsocial/shared';
import { motionSkillEnabled } from '../local-runtime/skill-packages.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { importCreatorArtifacts } from './creator-files.js';
import { ConflictException } from '@nestjs/common';
import { readCliModels, readDefaultCli, readRenderPerformance } from '../local-runtime/default-cli.js';
import { Prisma } from '@maxsocial/db';
import { builtinSkillReleases, copilotResultSchema, readRemotionDraftTemplate, readRemotionProjectSelection, readRemotionRanking, readRemotionTemplate, remotionInputSchema, resolveRemotionOutputDimensions, skillRepository,
  remotionEditorialReview, remotionMaterialCapability, remotionProductionCapability, remotionProjectSelection, remotionRecipeId, remotionNarration, productionArtifactSchema, remotionTemplates,
  type CreatorIntake, type ProjectVideoResearchRequest, type RemotionAspect, type RemotionShotRevision, type RemotionStyleChoice, type RemotionTemplateChoice } from '@maxsocial/shared';
import { resolveElevenLabsVoice } from '../system-settings/elevenlabs-voice.js';
import { canonicalDigest, writeProjectRevision } from './creator-contract.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { z } from 'zod';

const active = ['pending', 'claimed', 'running', 'cancel_requested'] as const;

export async function findRemotionRuntime(tx: Pick<Prisma.TransactionClient, 'agentRuntime'>, workspaceId: string, runtimeId?: string) {
  const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, status: 'online', disabledAt: null,
    lastHeartbeatAt: { gt: new Date(Date.now() - 120_000) } }, orderBy: { lastHeartbeatAt: 'desc' }, select: { id: true, capabilities: true } });
  return runtimes.find(runtime => (!runtimeId || runtime.id === runtimeId) && Array.isArray(runtime.capabilities) && runtime.capabilities.includes(remotionProductionCapability) &&
    runtime.capabilities.includes(remotionMaterialCapability));
}

export async function queueRemotionProduction(tx: Prisma.TransactionClient, actor: string, workspaceId: string, projectId: string,
  draftTaskId: string, revisionId: string, reuseVoiceFromTaskId?: string, targetTemplate?: RemotionTemplateChoice, shotRevision?: RemotionShotRevision,
  visualFeedback?: string, style?: RemotionStyleChoice, soundDesign?: SoundDesignOption,
  opinionOptions?: { presentationMode?: import('@maxsocial/shared').PresentationMode; autoFetchBroll?: boolean; aspect?: RemotionAspect }) {
  const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, headRevisionId: revisionId,
    status: { not: 'archived' } }, data: { updatedAt: new Date() } });
  if (!locked.count) throw new ConflictException('草稿已变化，请打开最新版本确认。');
  const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: { headRevision: true } });
  const metadata = (project.stageMetadata ?? {}) as Prisma.JsonObject;
  const audition = metadata.draftVoiceAuditions as {draftTaskId?:string;status?:string;choices?:unknown[];selectedVersionId?:string;retainedVoice?:{id:string;sourceTaskId:string}}|undefined;
  const draftForMode = await tx.agentTask.findFirst({ where: { id: draftTaskId, workspaceId, projectId }, select: { result: true } });
  const silent = (draftForMode?.result as { videoDraft?: { voiceMode?: string } } | null)?.videoDraft?.voiceMode === 'none';
  if (!silent && audition?.draftTaskId === draftTaskId && audition.status === 'ready' && (audition.choices?.length ?? 0) > 0 && !audition.selectedVersionId && !audition.retainedVoice) throw new ConflictException('请选择试听音色或沿用原音色，再开始制作。');
  const selectedVoice = metadata.narrationVoice ? z.object({id:z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),name:z.string().min(1).max(160),
    sourceVersionId:z.string().optional(),sourceTaskId:z.string().optional(),customOverride:z.literal(true).optional()}).refine(voice=>Boolean(voice.customOverride)||Boolean(voice.sourceVersionId)!==Boolean(voice.sourceTaskId)).parse(metadata.narrationVoice) : undefined;
  if(!silent&&audition?.draftTaskId===draftTaskId&&audition.retainedVoice&&(!selectedVoice||selectedVoice.id!==audition.retainedVoice.id||selectedVoice.sourceTaskId!==audition.retainedVoice.sourceTaskId))throw new ConflictException('沿用音色记录与本次制作不一致。');
  const narrationVoiceBinding = selectedVoice && !silent ? {narrationVoice:selectedVoice} : {};
  const conversationId = typeof metadata.primaryConversationId === 'string' ? metadata.primaryConversationId : '';
  const previous = await tx.agentTask.findFirst({ where: { workspaceId, projectId, conversationId, kind: 'render',
    input: { path: ['remotionDraftTaskId'], equals: draftTaskId } }, orderBy: { createdAt: 'desc' } });
  if (!reuseVoiceFromTaskId && previous && previous.projectRevisionId === revisionId) return { taskId: previous.id, revisionId };
  const draft = await tx.agentTask.findFirst({ where: { id: draftTaskId, workspaceId, projectId, conversationId,
    kind: 'project_copilot', status: 'completed' } });
  const input = draft?.input as { baseRevisionId?: string; projectVideoResearch?: ProjectVideoResearchRequest; projectMediaPins?: unknown } | undefined;
  const projectMediaPins = projectMediaPinsSchema.parse(input?.projectMediaPins ?? []);
  const parsed = copilotResultSchema.safeParse(draft?.result);
  const projectMaterialInventory = parsed.success ? parsed.data.materialInventory ?? [] : [];
  if (projectMediaPins.length && (projectMaterialInventory.length !== projectMediaPins.length ||
    new Set(projectMaterialInventory.map(item=>item.versionId)).size !== projectMediaPins.length ||
    projectMaterialInventory.some(item=>!projectMediaPins.some(pin=>pin.versionId===item.versionId)))) {
    throw new ConflictException('素材盘点与锁定清单不一致，请先完成项目图片识别。');
  }
  const projectMediaBinding = projectMediaPins.length ? { projectMediaPins, projectMaterialInventory } : {};
  const head = project.headRevision;
  const draftTemplate = readRemotionDraftTemplate(input?.projectVideoResearch, parsed.success ? parsed.data.videoDraft?.template : undefined);
  const pinned = readRemotionProjectSelection(head?.skillSelection);
  const draftChoice = parsed.success ? parsed.data.videoDraft?.creativeSkill : undefined;
  const allowsSourceFreeSkill = !draftChoice || isMotionSkillChoice(draftChoice);
  const hasSources = Boolean(parsed.success && parsed.data.research?.sources.length);
  // An explicit style choice overrides the draft: "skill" forces the built-in production Skill, "template" keeps the
  // standard template library when available and falls back to the default capture-motion container for source-free drafts.
  const template = style?.route === 'skill' ? readRemotionTemplate('product-capture-promo')
    : targetTemplate ? readRemotionTemplate(targetTemplate.id, targetTemplate.version) ?? readRemotionTemplate('product-capture-promo')
    : style?.route === 'template' ? pinned ?? draftTemplate ?? (parsed.success && parsed.data.videoDraft ? readRemotionTemplate('product-capture-promo') : undefined)
    : reuseVoiceFromTaskId ? readRemotionTemplate((pinned ?? draftTemplate)?.id) ?? readRemotionTemplate('product-capture-promo')
    : pinned ?? draftTemplate ?? (parsed.success && parsed.data.videoDraft ? readRemotionTemplate('product-capture-promo') : undefined);
  if (!template || !head || !parsed.success || !parsed.data.videoDraft || (!hasSources && !allowsSourceFreeSkill)) {
    throw new ConflictException('当前草稿、官方来源或模板版本不可用，请重新起草。');
  }
  let previousPlan;
  let previousRuntimeId: string | undefined;
  let repairReview;
  if (reuseVoiceFromTaskId) {
    const old = await tx.agentTask.findFirst({ where: { id: reuseVoiceFromTaskId, workspaceId, projectId, conversationId,
      projectRevisionId: revisionId, status: 'completed', kind: 'render',
      input: { path: ['remotionDraftTaskId'], equals: draftTaskId }, OR: ['passed', 'revision_required', 'review_unavailable']
        .map(quality => ({ result: { path: ['quality'], equals: quality } })) } });
    const oldPlan = remotionInputSchema.safeParse((old?.input as Prisma.JsonObject | undefined)?.remotionProduction);
    if (!old || project.confirmedRevisionId !== revisionId || !oldPlan.success ||
      oldPlan.data.template.id !== pinned?.id || oldPlan.data.template.archiveSha256 !== pinned.archiveSha256) {
      throw new ConflictException('请从当前待审成片重新制作。');
    }
    previousPlan = oldPlan.data;
    previousRuntimeId = old.runtimeId ?? undefined;
    const priorReview = remotionEditorialReview.safeParse((old.result as { editorialReview?: unknown } | null)?.editorialReview);
    if (!shotRevision && priorReview.success && priorReview.data.verdict !== 'passed' &&
      oldPlan.data.template.archiveSha256 === template.archiveSha256) repairReview = priorReview.data;
  } else if (input?.baseRevisionId !== revisionId && head.parentRevisionId !== input?.baseRevisionId) {
    throw new ConflictException('当前草稿已变化，请打开最新版本确认。');
  }
  const recent = await tx.agentTask.findFirst({ where: { workspaceId, projectId, conversationId, kind: 'project_copilot',
    OR: [{ status: { in: [...active] } }, { createdAt: { gt: draft!.createdAt },
      result: { path: ['videoDraft'], not: Prisma.AnyNull }, status: 'completed' }] }, select: { id: true } });
  if (recent) throw new ConflictException('有更新的创作请求，请打开最新草稿。');
  if (await tx.agentTask.findFirst({ where: { workspaceId, projectId, kind: { in: ['render', 'voiceover', 'media_pipeline'] },
    status: { in: [...active] } } })) throw new ConflictException('作品已有制作任务。');
  if (shotRevision && (!previousPlan || !previousRuntimeId || previousPlan.template.id !== template.id)) {
    throw new ConflictException('调整分镜需要沿用当前模板和原制作服务。');
  }
  if (shotRevision?.shots.some(shot => shot.cuts.some(cut => cut.matrix)) && template.id !== 'trending-blue-grid-remotion') {
    throw new ConflictException('当前模板不支持四张能力卡总览。');
  }
  if (shotRevision?.shots.some(shot => shot.cuts.some(cut => cut.story)) &&
      (template.id !== 'trending-blue-grid-remotion' || template.version !== remotionTemplates['trending-blue-grid-remotion'].version)) {
    throw new ConflictException('请使用最新版浅蓝工程榜单模板进行逐步讲解。');
  }
  const websiteEvidence = parsed.data.research?.website;
  const websiteBinding = websiteEvidence ? { websiteResearchTaskId: websiteEvidence.taskId, websiteEvidence } : {};
  const websiteTask = websiteEvidence ? await tx.agentTask.findFirst({ where: { id: websiteEvidence.taskId, workspaceId, projectId, conversationId,
    kind: 'project_copilot', status: 'completed' }, select: { runtimeId: true, result: true } }) : null;
  if (websiteEvidence && (!websiteTask?.runtimeId || canonicalDigest((websiteTask.result as { research?: { website?: unknown } })?.research?.website ?? null) !== canonicalDigest(websiteEvidence))) throw new ConflictException('网站调研记录与确认版本不一致，请重新调研。');
  const runtime = await findRemotionRuntime(tx, workspaceId, websiteEvidence ? websiteTask?.runtimeId ?? undefined : shotRevision || repairReview || visualFeedback ? previousRuntimeId : undefined);
  if (!runtime) throw new ConflictException('Remotion 执行服务暂不可用。');
  if (projectMediaPins.length && (!Array.isArray(runtime.capabilities) || !runtime.capabilities.includes(projectMediaCapability))) throw new ConflictException('执行服务需要更新后才能使用项目图片。');
  let creativeSkill;
  // A user-chosen style builds the same locked choice shape the copilot would return, so every downstream check
  // (identity, theme, mode, digest) applies unchanged.
  const chosenTheme = readBuiltinFilmTheme(style?.themeId) ?? builtinFilmThemes[0];
  const motionReady = await motionSkillEnabled(tx, workspaceId, runtime);
  const choice = (style?.route === 'skill' || motionReady || (!draftChoice && !hasSources))
    ? { ...motionSkillIdentity, reason: hasSources ? '使用内置制作 Skill' : '纯想法短视频使用内置制作 Skill',
        style: { name: chosenTheme.name, description: chosenTheme.description },
        themeId: chosenTheme.id, mode: style?.mode ?? 'open' as const }
    : draftChoice;
  if (choice && isMotionSkillChoice(choice)) {
    if (!await motionSkillEnabled(tx, workspaceId, runtime) || choice.commit !== motionSkillIdentity.commit || choice.entrySha256 !== motionSkillIdentity.entrySha256) {
      throw new ConflictException('内置制作 Skill 未启用或版本不匹配，请重新起草。');
    }
    const proposed = choice.theme ? validateFilmTheme(choice.theme) : undefined;
    if (proposed && !proposed.ok) throw new ConflictException('提议的主题未通过检查：' + proposed.reasons.slice(0, 3).join('；'));
    const theme = proposed?.ok ? proposed.theme : readBuiltinFilmTheme(choice.themeId) ?? builtinFilmThemes[0];
    creativeSkill = { ...choice, theme, themeId: theme.id, mode: choice.mode ?? 'open' as const,
      source: { repository: 'hongye007/maxsocial-skills', commit: motionSkillIdentity.commit, id: motionSkillRelease.id },
      adapter: 'maxsocial-remotion' as const, manifestDigest: motionSkillRelease.bundleDigest };
  } else if (choice) {
    await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
    const version = await tx.skillVersion.findFirst({ where: { id: choice.skillVersionId, workspaceId, trust: 'installed_package' }, include: { skill: true } });
    const manifest = skillPackageManifestSchema.safeParse(version?.manifest);
    const installation = version?.skill.metadata as { active?: boolean; runtimeId?: string } | null;
    if (!version || !manifest.success || !installation?.active || installation.runtimeId !== runtime.id ||
      manifest.data.source.id !== choice.id || manifest.data.source.commit !== choice.commit || manifest.data.entrySha256 !== choice.entrySha256 ||
      !['shotcraft','lemo'].includes(manifest.data.adapter) || (choice.style.referenceAssetId && !usableSkillPackageAssets(manifest.data).some(asset=>asset.id===choice.style.referenceAssetId))) {
      throw new ConflictException('所选制作 Skill 已停用、版本不匹配或尚未完成适配，请重新选择。');
    }
    creativeSkill = { ...choice, source: manifest.data.source, adapter: manifest.data.adapter, manifestDigest: version.manifestDigest };
  }

  const reusableVisualAssets = await pinReusableVisualAssets(tx,workspaceId,projectId,parsed.data.videoDraft.reusableVisualAssets,creativeSkill?.adapter);
  const visualAssetBinding = reusableVisualAssets.length ? {reusableVisualAssets} : {};

  if (!previousPlan && !silent) {
    const voice = await resolveElevenLabsVoice(tx, workspaceId);
    if (!voice) throw new ConflictException('请先配置 ElevenLabs 的默认配音。');
    try { voice.credential(); } catch { throw new ConflictException('当前服务无法解开工作区的 ElevenLabs 凭据。请检查凭据加密配置。'); }
  }
  const approvedSources = await tx.projectSource.findMany({ where: { workspaceId, projectId, id: { in: head.sourceIds as string[] } } });
  const sources = (parsed.data.research?.sources ?? []).filter(source => approvedSources.some(row => {
    const saved = row.snapshot as { url?: string; content?: string };
    return saved.url === source.url && saved.content === source.content;
  })).map(source => source.url);
  const brief = head.brief as CreatorIntake['briefDraft'];
  const ranking = template.id === 'trending-blue-grid-remotion'
    ? readRemotionRanking(approvedSources.map(row => row.snapshot), previousPlan?.sources ?? sources) : undefined;
  const effectiveSoundDesign = soundDesign ?? previousPlan?.soundDesign;
  let customBgmPin: CustomBgmPin | undefined;
  let customBgmFileId: string | undefined;
  if (effectiveSoundDesign?.bgm && effectiveSoundDesign.customBgmVersionId) {
    const bgmRef = await tx.fileReference.findFirst({
      where: {
        workspaceId,
        projectId,
        versionId: effectiveSoundDesign.customBgmVersionId,
        role: { in: ['library_upload', 'library_shared'] },
        file: { state: 'active' }
      },
      include: { version: true }
    });
    if (!bgmRef?.version || !(customBgmContentTypes as readonly string[]).includes(bgmRef.version.contentType)) {
      throw new ConflictException('所选自定义背景音乐不可用或格式不受支持，请上传 MP3/M4A/WAV/OGG/FLAC 音频。');
    }
    customBgmPin = customBgmPinSchema.parse({
      versionId: bgmRef.version.id,
      filename: bgmRef.version.filename,
      contentType: bgmRef.version.contentType,
      byteSize: bgmRef.version.byteSize,
      sha256: bgmRef.version.sha256
    });
    customBgmFileId = bgmRef.fileId;
  }
  const customBgmBinding = customBgmPin ? { customBgmPin } : {};
  const rawTemplateAspect = (metadata.creationTemplate as { aspect?: unknown } | undefined)?.aspect;
  const aspectCorpus = [
    brief.topic,
    ...(Array.isArray(brief.constraints) ? brief.constraints.filter((c): c is string => typeof c === 'string') : []),
    typeof (draft?.input as { prompt?: unknown } | undefined)?.prompt === 'string' ? String((draft!.input as { prompt: string }).prompt) : '',
    parsed.data.videoDraft.creativeSkill?.style?.name,
    parsed.data.videoDraft.creativeSkill?.style?.description
  ].filter(Boolean).join(' ');
  const inferredAspect: RemotionAspect | undefined =
    /16\s*[:：]\s*9|横屏|宽屏|1920\s*[×xX*]\s*1080|\blandscape\b|\bwidescreen\b/iu.test(aspectCorpus) && !/9\s*[:：]\s*16|竖屏/u.test(aspectCorpus)
      ? '16:9'
      : /4\s*[:：]\s*5/u.test(aspectCorpus)
        ? '4:5'
        : undefined;
  const resolvedAspect: RemotionAspect | undefined = opinionOptions?.aspect
    ?? previousPlan?.aspect
    ?? (rawTemplateAspect === '9:16' || rawTemplateAspect === '4:5' || rawTemplateAspect === '16:9' ? rawTemplateAspect : undefined)
    ?? inferredAspect;
  const resolvedPresentationMode = opinionOptions?.presentationMode
    ?? previousPlan?.presentationMode
    ?? parsed.data.videoDraft.direction?.presentationMode;
  const resolvedAutoFetchBroll = opinionOptions?.autoFetchBroll
    ?? previousPlan?.autoFetchBroll
    ?? (resolvedPresentationMode === 'faceless-tts' && parsed.data.videoDraft.direction?.genre === 'opinion' ? true : undefined);
  const plan = remotionInputSchema.parse({ title: parsed.data.videoDraft.title, narration: parsed.data.videoDraft.narration, visual: parsed.data.videoDraft.visual, sources,
    language: brief.language?.startsWith('en') ? 'en' : 'zh',
    ...(previousPlan ? {
      title: previousPlan.title, narration: previousPlan.narration, visual: previousPlan.visual,
      sources: previousPlan.sources, language: previousPlan.language
    } : {}),
    ...(ranking ? { ranking } : {}),
    ...((previousPlan ? previousPlan.voice === 'none' : silent) ? { voice: 'none' as const } : {}),
    ...(previousPlan ? (previousPlan.targetSeconds ? { targetSeconds: previousPlan.targetSeconds } : {})
      : silent && parsed.data.videoDraft.direction?.targetSeconds ? { targetSeconds: Math.min(180, Math.round(parsed.data.videoDraft.direction.targetSeconds)) } : {}),
    ...(effectiveSoundDesign ? { soundDesign: effectiveSoundDesign } : {}),
    ...(resolvedAspect ? { aspect: resolvedAspect } : {}),
    ...(resolvedPresentationMode ? { presentationMode: resolvedPresentationMode } : {}),
    ...(resolvedAutoFetchBroll !== undefined ? { autoFetchBroll: resolvedAutoFetchBroll } : {}),
    template: { id: template.id, version: template.version, archiveSha256: template.archiveSha256 } });
  const voiceBinding = reuseVoiceFromTaskId ? { remotionVoiceSourceTaskId: reuseVoiceFromTaskId } : {};
  const shotBinding = shotRevision ? { remotionShotRevision: shotRevision } : {};
  const repairBinding = { ...(repairReview ? { remotionRepairReview: JSON.parse(JSON.stringify(repairReview)) as Prisma.InputJsonObject } : {}),
    ...(visualFeedback ? { remotionVisualFeedback: visualFeedback } : {}) };
  if (reuseVoiceFromTaskId && plan.voice !== 'none') await readArchivedRemotionVoice(tx, workspaceId, reuseVoiceFromTaskId, remotionNarration(plan.narration));
  const planDigest = canonicalDigest({ projectId, draftTaskId, ...(creativeSkill ? {creativeSkill} : {}), plan, ...voiceBinding, ...narrationVoiceBinding, ...shotBinding, ...repairBinding, ...websiteBinding, ...projectMediaBinding, ...visualAssetBinding, ...customBgmBinding });
  const selection = { ...visualAssetBinding, ...(creativeSkill ? { creativeSkill } : {}), ...remotionProjectSelection(template), draftTaskId, draftDigest: planDigest,
    skillId: 'video-direction' as const, skillVersion: builtinSkillReleases['video-direction'].version, skillCommit: skillRepository.commit,
    ...(websiteEvidence ? { researchSkills: [websiteEvidence.skill] } : {}) };
  const approved = await writeProjectRevision(tx, actor, projectId, workspaceId, head.ordinal + 1, head.id, brief,
    approvedSources.map(source => source.id), approvedSources.map(source => source.snapshotDigest),
    shotRevision ? 'Revised Remotion shot footage with approved narration' :
      previousPlan ? 'User upgraded Remotion template with approved narration' : 'User approved narration and Remotion template', selection);
  const now = new Date();
  await tx.projectRevision.update({ where: { id: approved.id }, data: { confirmedAt: now, confirmedById: actor } });
  await tx.contentProject.update({ where: { id: projectId }, data: { generation: { increment: 1 }, headRevisionId: approved.id,
    confirmedRevisionId: approved.id, currentStage: 'preview' } });
  const grant = await tx.capabilityGrant.create({ data: { workspaceId, projectId, subjectUserId: actor, runtimeId: runtime.id, planDigest,
    resources: { ...(creativeSkill ? { creativeSkill } : {}), remotionProduction: plan, ...voiceBinding, ...narrationVoiceBinding, ...shotBinding, ...repairBinding, ...websiteBinding, ...projectMediaBinding, ...visualAssetBinding, ...customBgmBinding, providers: previousPlan || plan.voice === 'none' ? [] : ['elevenlabs'],
      remotionMaterials: { illustrationProvider: 'atomflow', illustrationLimit: 3 },
      paidCalls: !previousPlan && plan.voice !== 'none', externalSend: false }, expiresAt: new Date(Date.now() + 86_400_000) } });
  const message = await tx.agentConversationMessage.create({ data: { workspaceId, conversationId, role: 'user',
    content: visualFeedback ? '按最新画面修改意见重新制作' : shotRevision ? '沿用口播和配音，调整分镜素材并重新制作' :
      previousPlan ? `沿用口播和配音，使用 ${template.name} v${template.version} 重新制作` : `${plan.voice === 'none' ? '确认画面文字和样式' : '确认口播和样式'}，开始制作（${creativeSkill ? creativeSkill.id + " @" + creativeSkill.commit.slice(0,8) + " · " + creativeSkill.style.name : template.name + " v" + template.version}）`,
    metadata: { interaction: true, actorUserId: actor, baseRevisionId: approved.id, remotionDraftTaskId: draftTaskId } } });
  const task = await tx.agentTask.create({ data: { workspaceId, projectId, conversationId, projectRevisionId: approved.id,
    kind: 'render', inputDigest: planDigest, capabilityGrantId: grant.id,
    input: { targetRuntimeId: runtime.id, ...(creativeSkill ? { creativeSkill } : {}), remotionProduction: plan, renderPerformance: await readRenderPerformance(tx, workspaceId), ...voiceBinding, ...narrationVoiceBinding, ...shotBinding, ...repairBinding, ...websiteBinding, ...projectMediaBinding, ...visualAssetBinding, ...customBgmBinding, remotionDraftTaskId: draftTaskId,
      remotionShotMaterials: true, remotionEditorialQa: true, messageId: message.id,
      ...(input?.projectVideoResearch?.templates?.length && !shotRevision ? { remotionPlanShots: true } : {}),
      ...(typeof (draft!.input as Prisma.JsonObject).preferredProviderId === 'string'
        ? { preferredProviderId: (draft!.input as Prisma.JsonObject).preferredProviderId! } : {}),
      ...((draft!.input as Prisma.JsonObject).cliModels ? { cliModels: (draft!.input as Prisma.JsonObject).cliModels! } : {})
    } } });
  if (customBgmPin && customBgmFileId) {
    await tx.fileReference.create({ data: { workspaceId, projectId, fileId: customBgmFileId, versionId: customBgmPin.versionId,
      role: 'library_skill_input:' + task.id, ownerKey: 'project:' + projectId, mode: 'pinned' } });
  }
  for (const media of projectMediaPins) {
    const ref = await tx.fileReference.findFirst({where: {workspaceId, projectId, versionId: media.versionId,
      role: {in: ['library_upload','library_shared']}, file: {state: 'active'},
      version: {sha256: media.sha256, byteSize: media.byteSize, contentType: media.contentType}}, select: {fileId: true}});
    if (!ref) throw new ConflictException('项目素材版本已变化，请重新分析素材并确认。');
    await tx.fileReference.create({data: {workspaceId, projectId, fileId: ref.fileId, versionId: media.versionId,
      role: 'library_skill_input:' + task.id, ownerKey: 'project:' + projectId, mode: 'pinned'}});
  }
  await tx.auditEvent.create({ data: { workspaceId, actorUserId: actor, action: 'creator_project.remotion_approved', entityType: 'AgentTask',
    entityId: task.id, metadata: { projectId, revisionId: approved.id, planDigest, ...voiceBinding, templateId: template.id, templateVersion: template.version } } });
  return { taskId: task.id, revisionId: approved.id };
}

export async function revoiceRemotionProduction(
  tx: Prisma.TransactionClient,
  actor: string,
  workspaceId: string,
  projectId: string,
  input: { voiceId?: string; voiceName?: string }
) {
  const voiceId = input.voiceId?.trim() || '';
  const voiceName = voiceId ? (input.voiceName?.trim() || voiceId) : '';
  const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
  if (!locked.count) throw new ConflictException('作品不存在或已归档。');
  const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: { headRevision: true, sourceSnapshots: true } });
  const head = project.headRevision;
  const metadata = (project.stageMetadata as Prisma.InputJsonObject & { primaryConversationId?: string }) ?? {};
  const conversationId = typeof metadata.primaryConversationId === 'string' ? metadata.primaryConversationId : '';
  if (!head || !conversationId) throw new ConflictException('当前项目没有可重配的视频记录。');
  if (await tx.agentTask.findFirst({ where: { workspaceId, projectId, kind: { in: ['render', 'voiceover', 'media_pipeline'] }, status: { in: [...active] } } })) {
    throw new ConflictException('作品已有制作任务正在运行，请等待完成或先取消。');
  }
  const source = await tx.agentTask.findFirst({
    where: { workspaceId, projectId, conversationId, kind: 'render', status: 'completed', input: { path: ['remotionProduction'], not: Prisma.AnyNull } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });
  const sourceInput = (source?.input as Record<string, unknown> | undefined) ?? undefined;
  const parsedPlan = remotionInputSchema.safeParse(sourceInput?.remotionProduction);
  if (!source || !sourceInput || !parsedPlan.success || typeof sourceInput.remotionDraftTaskId !== 'string') {
    throw new ConflictException('当前作品还没有可更换音色的已制作视频。');
  }
  if (parsedPlan.data.voice === 'none') {
    throw new ConflictException('无口播视频不支持更换配音音色。');
  }
  const runtime = await findRemotionRuntime(tx, workspaceId, source.runtimeId ?? undefined);
  if (!runtime) throw new ConflictException('Remotion 执行服务暂不可用。');
  const voiceOverride = voiceId ? { id: voiceId, name: voiceName, customOverride: true as const } : undefined;
  const plan = parsedPlan.data;
  const baseInput: Record<string, unknown> = { ...sourceInput };
  delete baseInput.remotionVoiceSourceTaskId;
  delete baseInput.remotionRepairReview;
  delete baseInput.remotionRepairSourceTaskId;
  delete baseInput.narrationVoice;
  delete baseInput.messageId;
  const creativeSkill = baseInput.creativeSkill;
  const shotBinding = baseInput.remotionShotRevision ? { remotionShotRevision: baseInput.remotionShotRevision } : {};
  const websiteBinding = baseInput.websiteEvidence ? { websiteResearchTaskId: baseInput.websiteResearchTaskId, websiteEvidence: baseInput.websiteEvidence } : {};
  const projectMediaBinding = baseInput.projectMediaPins ? { projectMediaPins: baseInput.projectMediaPins, projectMaterialInventory: baseInput.projectMaterialInventory } : {};
  const visualAssetBinding = baseInput.reusableVisualAssets ? { reusableVisualAssets: baseInput.reusableVisualAssets } : {};
  const customBgmBinding = baseInput.customBgmPin ? { customBgmPin: baseInput.customBgmPin } : {};
  const narrationVoiceBinding = voiceOverride ? { narrationVoice: voiceOverride } : {};
  const planDigest = canonicalDigest({
    projectId,
    draftTaskId: sourceInput.remotionDraftTaskId,
    ...(creativeSkill ? { creativeSkill } : {}),
    plan,
    ...narrationVoiceBinding,
    ...shotBinding,
    ...websiteBinding,
    ...projectMediaBinding,
    ...visualAssetBinding,
    ...customBgmBinding
  });
  const approved = await writeProjectRevision(
    tx,
    actor,
    projectId,
    workspaceId,
    head.ordinal + 1,
    head.id,
    head.brief as Parameters<typeof writeProjectRevision>[6],
    project.sourceSnapshots.map((sourceItem) => sourceItem.id),
    project.sourceSnapshots.map((sourceItem) => sourceItem.snapshotDigest),
    voiceOverride ? `User changed project narration voice to ${voiceName}` : 'User regenerated narration with current workspace default voice settings',
    (head.skillSelection as Prisma.InputJsonValue | null | undefined) ?? undefined
  );
  await tx.projectRevision.update({ where: { id: approved.id }, data: { confirmedAt: new Date(), confirmedById: actor } });
  const nextStageMetadata: Record<string, unknown> = { ...metadata };
  if (voiceOverride) nextStageMetadata.narrationVoice = voiceOverride;
  else delete nextStageMetadata.narrationVoice;
  await tx.contentProject.update({
    where: { id: projectId },
    data: {
      generation: { increment: 1 },
      headRevisionId: approved.id,
      confirmedRevisionId: approved.id,
      currentStage: 'preview',
      stageMetadata: nextStageMetadata as unknown as Prisma.InputJsonObject
    }
  });
  const grant = await tx.capabilityGrant.create({
    data: {
      workspaceId,
      projectId,
      subjectUserId: actor,
      runtimeId: runtime.id,
      planDigest,
      resources: {
        ...(creativeSkill ? { creativeSkill } : {}),
        remotionProduction: plan,
        ...narrationVoiceBinding,
        ...shotBinding,
        ...websiteBinding,
        ...projectMediaBinding,
        ...visualAssetBinding,
        ...customBgmBinding,
        providers: ['elevenlabs'],
        remotionMaterials: { illustrationProvider: 'atomflow', illustrationLimit: 3 },
        paidCalls: true,
        externalSend: false
      } as Prisma.InputJsonObject,
      expiresAt: new Date(Date.now() + 86_400_000)
    }
  });
  const message = await tx.agentConversationMessage.create({
    data: {
      workspaceId,
      conversationId,
      role: 'user',
      content: voiceOverride
        ? `仅本期切换音色为 ${voiceName}（${voiceId}），保留现有脚本与样式重新配音合成`
        : '沿用工作区当前默认配音模型与音色，保留现有脚本与样式重新配音合成',
      metadata: { interaction: true, actorUserId: actor, baseRevisionId: approved.id, remotionDraftTaskId: sourceInput.remotionDraftTaskId }
    }
  });
  const [defaultCli, cliModels] = await Promise.all([readDefaultCli(tx, workspaceId), readCliModels(tx, workspaceId)]);
  const task = await tx.agentTask.create({
    data: {
      workspaceId,
      projectId,
      conversationId,
      projectRevisionId: approved.id,
      kind: 'render',
      inputDigest: planDigest,
      capabilityGrantId: grant.id,
      input: {
        ...baseInput,
        targetRuntimeId: runtime.id,
        ...narrationVoiceBinding,
        messageId: message.id,
        ...(defaultCli ? { preferredProviderId: defaultCli } : {}),
        ...(Object.keys(cliModels).length ? { cliModels } : {})
      } as Prisma.InputJsonObject
    }
  });
  await tx.auditEvent.create({
    data: {
      workspaceId,
      actorUserId: actor,
      action: 'creator_project.voice_changed',
      entityType: 'AgentTask',
      entityId: task.id,
      metadata: {
        projectId,
        sourceTaskId: source.id,
        revisionId: approved.id,
        ...(voiceOverride ? { voiceId, voiceName } : { useWorkspaceDefault: true }),
        globalDefaultChanged: false
      }
    }
  });
  return { taskId: task.id, revisionId: approved.id };
}

export async function finishRemotionVisualRevision(tx: Prisma.TransactionClient, task: {
  id: string; workspaceId: string; projectId: string | null; conversationId: string | null; input: Prisma.JsonValue
}, result: unknown) {
  const parsed = copilotResultSchema.safeParse(result);
  if (!parsed.success || (!parsed.data.visualRevision && !parsed.data.voiceRevision) || !task.projectId || !task.conversationId) return;
  const input = task.input as { baseRevisionId?: string; messageId?: string; projectVideoResearch?: ProjectVideoResearchRequest; projectMediaPins?: unknown };
  const actor = input.projectVideoResearch?.actorUserId;
  if (!actor || !input.baseRevisionId || !input.messageId) return;
  if (parsed.data.voiceRevision) {
    const message = await tx.agentConversationMessage.findFirst({ where: { id: input.messageId, workspaceId: task.workspaceId,
      conversationId: task.conversationId, role: 'user' }, select: { metadata: true } });
    const member = await tx.workspaceMember.findFirst({ where: { userId: actor, workspaceId: task.workspaceId, disabledAt: null,
      role: { in: ['owner', 'admin', 'editor', 'operator'] } } });
    if (!message || !member || (message.metadata as { actorUserId?: string } | null)?.actorUserId !== actor) return;
    await revoiceRemotionProduction(tx, actor, task.workspaceId, task.projectId, {
      voiceId: parsed.data.voiceRevision.voiceId,
      ...(parsed.data.voiceRevision.voiceName ? { voiceName: parsed.data.voiceRevision.voiceName } : {})
    });
    return;
  }
  if (!parsed.data.visualRevision) return;
  const source = await tx.agentTask.findFirst({ where: { id: parsed.data.visualRevision.sourceTaskId, workspaceId: task.workspaceId,
    projectId: task.projectId, conversationId: task.conversationId, kind: 'render', status: 'completed', projectRevisionId: input.baseRevisionId },
    select: { id: true, input: true } });
  const message = await tx.agentConversationMessage.findFirst({ where: { id: input.messageId, workspaceId: task.workspaceId,
    conversationId: task.conversationId, role: 'user' }, select: { content: true, metadata: true } });
  const member = await tx.workspaceMember.findFirst({ where: { userId: actor, workspaceId: task.workspaceId, disabledAt: null,
    role: { in: ['owner', 'admin', 'editor', 'operator'] } } });
  const project = await tx.contentProject.findFirst({ where: { id: task.projectId, workspaceId: task.workspaceId,
    headRevisionId: input.baseRevisionId, confirmedRevisionId: input.baseRevisionId, status: { not: 'archived' } },
    select: { headRevisionId: true } });
  const sourceInput = source?.input as { remotionDraftTaskId?: string; remotionProduction?: { template?: RemotionTemplateChoice } } | undefined;
  const requestedPins = projectMediaPinsSchema.parse(input.projectMediaPins ?? []);
  const approvedPins = projectMediaPinsSchema.parse((source?.input as {projectMediaPins?:unknown}|undefined)?.projectMediaPins ?? []);
  if (requestedPins.some(pin=>!approvedPins.some(old=>old.versionId===pin.versionId&&old.sha256===pin.sha256))) {
    throw new ConflictException('新增项目素材需要先进入创作草稿，不能沿用旧清单直接重制。');
  }
  if (!source || !message || !member || !project || !sourceInput?.remotionDraftTaskId || !sourceInput.remotionProduction?.template ||
    (message.metadata as { actorUserId?: string } | null)?.actorUserId !== actor) return;
  await queueRemotionProduction(tx, actor, task.workspaceId, task.projectId, sourceInput.remotionDraftTaskId, input.baseRevisionId,
    source.id, sourceInput.remotionProduction.template, undefined, message.content.slice(0, 1600));
}

const archivedTiming = z.object({
  characters: z.array(z.string()),
  timing: z.array(z.object({ start: z.number().min(0), end: z.number().min(0) })),
  provider: z.looseObject({ provider: z.literal('elevenlabs'), providerRequestId: z.string().nullable() })
});

export async function readArchivedRemotionVoice(tx: Pick<Prisma.TransactionClient, 'agentArtifact'>, workspaceId: string,
  sourceTaskId: string, script: string) {
  const artifacts = await tx.agentArtifact.findMany({ where: { workspaceId, taskId: sourceTaskId, task: { status: 'completed' } } });
  async function readRole(role: string, limit: number) {
    const matches = artifacts.filter(artifact => {
      const metadata = productionArtifactSchema.safeParse((artifact.metadata as Prisma.JsonObject | null)?.production);
      return metadata.success && metadata.data.role === role && metadata.data.recipeId === remotionRecipeId && !metadata.data.dryRun;
    });
    const [artifact] = matches;
    const error = new ConflictException('已确认的配音或逐字时间戳缺失，无法沿用。');
    if (matches.length !== 1 || artifact.storageUrl !== `maxsocial-artifact://${artifact.id}` || artifact.byteSize > limit) throw error;
    const bytes = await readFile(managedArtifactPath(workspaceId, artifact.id)).catch(() => { throw error; });
    const stored = productionArtifactSchema.parse((artifact.metadata as Prisma.JsonObject).production);
    if (artifact.byteSize !== bytes.byteLength || stored.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw error;
    return bytes;
  }
  const [audio, alignment] = await Promise.all([readRole('narration_audio', 16 * 1024 * 1024), readRole('caption_timing', 2 * 1024 * 1024)]);
  const raw = JSON.parse(alignment.toString('utf8'));
  // The first external-engine checkpoint used provenance as its provider key.
  // Accept it only with the separate, hash-verified approved script artifact.
  if (!raw.characters && raw.provenance) {
    const storedScript=await readRole('script',512*1024);
    if(storedScript.toString('utf8')!==script)throw new ConflictException('归档口播与已确认稿不一致。');
    raw.characters=Array.from(script);raw.provider=raw.provenance;
  }
  const parsed = archivedTiming.safeParse(raw);
  if (!parsed.success || parsed.data.characters.join('') !== script || parsed.data.timing.length !== Array.from(script).length) {
    throw new ConflictException('归档配音的逐字时间戳与已确认稿不一致。');
  }
  return { audio: audio.toString('base64'), timing: parsed.data.timing, provenance: parsed.data.provider };
}

export async function publishRemotionProduction(tx: Prisma.TransactionClient, task: Parameters<typeof importCreatorArtifacts>[1] & {
  conversationId: string | null; result: Prisma.JsonValue | null
}, artifacts: Parameters<typeof importCreatorArtifacts>[2]) {
  const plan = remotionInputSchema.parse((task.input as { remotionProduction?: unknown }).remotionProduction);
  const template = readRemotionTemplate(plan.template.id, plan.template.version);
  const result = task.result as { quality?: unknown; audioDuration?: number; editorialReview?: unknown;
    template?: { id?: string; version?: string; archiveSha256?: string } } | null;
  const pin = (task.input as {creativeSkill?: unknown}).creativeSkill;
  if (pin && canonicalDigest(pin) !== canonicalDigest((task.result as {creativeSkill?: unknown}|null)?.creativeSkill ?? null)) throw new ConflictException('交付使用的 Skill 与批准版本不一致。');
  if (pin && canonicalDigest((task.input as {projectMediaPins?:unknown}).projectMediaPins ?? []) !==
    canonicalDigest((task.result as {projectMediaPins?:unknown}|null)?.projectMediaPins ?? [])) throw new ConflictException('交付使用的项目素材与批准版本不一致。');
  if (canonicalDigest((task.input as {reusableVisualAssets?:unknown}).reusableVisualAssets ?? []) !== canonicalDigest((task.result as {reusableVisualAssets?:unknown}|null)?.reusableVisualAssets ?? [])) throw new ConflictException('交付使用的视觉资产与批准版本不一致。');
  const outputs = artifacts.map(artifact => {
    const parsed = productionArtifactSchema.safeParse((artifact.metadata as { production?: unknown } | null)?.production);
    return parsed.success ? parsed.data : undefined;
  });
  const final = outputs.find(item => item?.role === 'final_video');
  const preview = outputs.find(item => item?.role === 'preview');
  const script = outputs.find(item => item?.role === 'script');
  const approvedScriptSha = createHash('sha256').update(remotionNarration(plan.narration)).digest('hex');
  if (!task.projectId || !task.projectRevisionId || !task.conversationId || !template ||
    result?.template?.archiveSha256 !== template.archiveSha256 || result.template.id !== template.id || result.template.version !== template.version ||
    script?.sha256 !== approvedScriptSha) {
    throw new ConflictException('Remotion 成片未通过版本、稿件或媒体校验。');
  }
  const required = (task.input as { remotionEditorialQa?: boolean }).remotionEditorialQa === true;
  const review = remotionEditorialReview.safeParse(result.editorialReview);
  if (required && (!review.success || result.quality !== review.data.verdict ||
    !(typeof result.audioDuration === 'number' && result.audioDuration > 0) ||
    review.data.findings.some(issue => issue.end > result.audioDuration! + .15))) {
    throw new ConflictException('当前成片缺少与本次制作绑定的 Agent 验收结果。');
  }
  const reviewOnly = required && review.success && review.data.verdict !== 'passed';
  const expectedDims = resolveRemotionOutputDimensions(template, plan.aspect);
  const hasCandidateMedia = Boolean(final && preview);
  const mediaMatches = Boolean(
    final && preview &&
    final.width === expectedDims.width && final.height === expectedDims.height &&
    preview.width === expectedDims.width / 3 && preview.height === expectedDims.height / 3 &&
    Math.abs(final.duration! - preview.duration!) <= .15 &&
    (!required || !review.success || final.sha256 === review.data.candidateSha256)
  );
  if (reviewOnly ? (Boolean(final || preview) && !mediaMatches) : (result.quality !== 'passed' || !mediaMatches)) {
    throw new ConflictException('Remotion 成片未通过交付验收或媒体校验。');
  }
  const project = await tx.contentProject.findFirst({ where: { id: task.projectId, workspaceId: task.workspaceId,
    headRevisionId: task.projectRevisionId, confirmedRevisionId: task.projectRevisionId, status: { not: 'archived' },
    stageMetadata: { path: ['primaryConversationId'], equals: task.conversationId } } });
  if (!project) return;
  await importCreatorArtifacts(tx, task, artifacts, reviewOnly && !hasCandidateMedia);
  if (reviewOnly && !hasCandidateMedia) return;
  const video = await tx.fileVersion.findFirstOrThrow({ where: { workspaceId: task.workspaceId, taskId: task.id, file: { outputRole: 'final_video' } } });
  await tx.fileReference.create({ data: { workspaceId: task.workspaceId, projectId: task.projectId,
    fileId: video.fileId, versionId: video.id, role: 'library_upload', ownerKind: 'project', ownerKey: 'project:' + task.projectId, mode: 'pinned' } });
  await tx.contentProject.update({ where: { id: project.id }, data: { stageMetadata: {
    ...((project.stageMetadata ?? {}) as Prisma.JsonObject), conversationVideoVersionId: video.id,
    conversationVideoAddedAt: new Date().toISOString(), conversationVideoReview: null
  } } });
}
