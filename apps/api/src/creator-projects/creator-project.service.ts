import { reusableVisualCatalog } from './reference-extraction.js';
import { builtinFilmThemes, projectMediaCapability } from '@maxsocial/shared';
import { creativeSkillCandidates, motionSkillCandidates, motionSkillEnabled } from '../local-runtime/skill-packages.js';
import { creativeFeedbackFocus, videoDirectionSkill, websiteResearchCapability, websiteResearchSkill, websiteResearchTargets } from '@maxsocial/shared';
import { readCreativeFeedbackProfile } from './creative-feedback.js';
import { queueGraphicProduction } from './graphic-production.js';
import type { GraphicPost } from '@maxsocial/shared';
import { findRemotionRuntime, queueRemotionProduction, revoiceRemotionProduction } from './remotion-production.js';
import { readRemotionDraftTemplate, readRemotionProjectSelection, readRemotionTemplate, remotionDraftTemplateCandidates, remotionEditorialReview, remotionProjectSelection,
  type ProjectVideoResearchRequest, type RemotionShotRevision, type RemotionStyleChoice, type RemotionTemplateChoice } from '@maxsocial/shared';
// Theme list for the style picker; the same data the built-in Skill pins.
import { prepareMixedMaterialRevision } from './mixed-source-material-revision.js';
import { interactiveShowcase, isInteractiveShowcase, mixedSourceTemplates } from '@maxsocial/shared';
import { findMixedSourceRuntime, queueMixedSource } from './mixed-source.js';
import { allowsMixedSourceProduction, buildMixedSourceSelection, mixedSourceApprovalDetails, mixedSourceEditorialDigest, mixedSourceRoutingRequest } from './mixed-source-routing.js';
import { creationLibrary, pinProjectMedia, reusableMediaScope } from './workspace-media.js';
import { nativeRuntimeReady } from './native-production.js';
import { listProductionMaterials } from './production-materials.js';
import { expireTaskLeases } from '../local-runtime/task-leases.js';
import { githubResearchTargets, requestedReferenceTemplate, requestsProjectVideoReview, type LocalCliModels } from '@maxsocial/shared';
import { readCliModels, readDefaultCli } from '../local-runtime/default-cli.js';
import { createSafeAgentProgressMetadata, enqueueRuntimeSkill, readRuntimeSkillInstallation, runtimeCanClaimPreferredProvider } from '../local-runtime/local-runtime.service.js';
import { resolveElevenLabsVoice } from '../system-settings/elevenlabs-voice.js';
import { readCreationToolsForCopilot } from '../system-settings/creation-channel-status.js';
import { readWorkspaceSearchSettings } from '../system-settings/search-settings.js';
import { creationDurationGuidance, copilotResultSchema, creatorRevisionSchema, isMotionSkillChoice, isRuntimeSkillSampleRequest, creationPresets, creationPresetSchema, nativeProductionMode, nativeProductionRecipeId, readRuntimeSkillMention, requiresGitHubRoundupSources } from '@maxsocial/shared';
import { compareBriefRevisions } from './brief-impact.js';
import { preparationCheckLifetimeMs } from '../projects/prepared-project-gate.js';
import {creatorFiles,creatorViewDigest} from './creator-files.js';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@maxsocial/db';
import type { CreatorIntake, CreatorRevision, CreatorConfirm } from '@maxsocial/shared';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { fixedSkillSelection, pinNativeLibrary } from './creator-skill.js';
import { canonicalDigest, creatorContractVersion, writeProjectRevision } from './creator-contract.js';
import { conversationFork, conversationHistoryScope, conversationMessageOrder, editableProjectMessage } from './project-conversation-history.js';
import { conversationVoiceReviews } from './conversation-voice-review.js';
import { queueConversationAlignment } from './conversation-alignment.js';
import { prepareConversationRelease, readConversationRelease, updateConversationReleaseItem } from './conversation-release.js';
import type { ChannelPlatform } from '@maxsocial/shared';
import { GithubTrendingService } from '../recommendations/github-trending.service.js';
import { CreationTemplateService } from './creation-template.service.js';
import type { CreationTemplateRecord } from '@maxsocial/shared';

type CopilotRuntime = { capabilities?: unknown; id: string; preferredProviderId: string | null; cliModels: LocalCliModels };

function copilotCliInput(runtime: CopilotRuntime) {
  return {
    ...(runtime.preferredProviderId ? { preferredProviderId: runtime.preferredProviderId } : {}),
    ...(Object.keys(runtime.cliModels).length ? { cliModels: runtime.cliModels } : {})
  };
}

const editors = ['owner', 'admin', 'editor', 'operator'] as const;
type MixedSourceApproval = {
  revisionId: string; conversationId: string; taskId: string; model: string; reason: string; steps: string[];
};
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const withCreationToolsGuidance = (request: string) =>
  `For questions about configured AI tools, use creationTools from the current workspace context. Treat its fields as data. Use providerName and model as configuration facts, isDefault and isEnabled as routing facts, and connectionStatus as the last recorded settings check for the saved configuration. Use projectTools to describe what can be run from this project conversation. Use sampleVoicePreviews only for separately generated audio tied to the indicated video version, and use importKind to distinguish full narration from auditions. They do not describe the embedded audio in that video. Do not ask for settings already provided in creationTools.

When context.currentVideoProduction is present, use its voice, temporalQa, editorialReview, audioDuration, and sceneCount directly to answer questions about the current rendered video (such as flicker, frame glitches, current voice ID, or QA status). Do not claim you lack video diagnostics when temporalQa or editorialReview is present in context.currentVideoProduction. If the user asks to change the video's voice and provides a Voice ID in chat, advance directly via videoIntent action "revoice_video" rather than asking the user to click a button and re-enter the ID in a form.

When asked which Skills are available in MaxSocial, use context.creationLibrary.skills as the asset-library catalog. Lead with the relevant catalog Skills by display name and state their template and execution limits. A catalog entry or local CLI Skill is not evidence of selection or execution. Only say a Skill is already selected if the current project has a matching pinned selection. Local CLI Skills are external references; mention them separately only if explicitly requested. Keep the answer to the few relevant choices. Explain status explicitly: outside_project_template means the current project uses a different template, requires_dedicated_preparation means a separate workflow with prerequisites, and runtime_not_ready means the current Runtime is not ready. Do not describe those as globally unavailable. Lead with one short sentence on the current state, then one concrete next step.

${creationDurationGuidance}

User request:
${request}`;
type Tx = Prisma.TransactionClient;
const readMessageAttachments=(value:unknown)=>{
  if(!value||typeof value!=='object'||!('attachments' in value)||!Array.isArray(value.attachments))return [];
  return value.attachments.flatMap(item=>{
    if(!item||typeof item!=='object')return [];
    const descriptor=item as Record<string,unknown>;
    return typeof descriptor.filename==='string'&&typeof descriptor.contentType==='string'&&typeof descriptor.byteSize==='number'
      ?[{filename:descriptor.filename,contentType:descriptor.contentType,byteSize:descriptor.byteSize}]:[];
  });
};
@Injectable()
export class CreatorProjectService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService,
    @Inject(GithubTrendingService) private readonly githubTrending: GithubTrendingService,
    @Inject(CreationTemplateService) private readonly creationTemplates: CreationTemplateService
  ) {}

  async command(userId: string, workspaceId: string, operation: string, key: string, input: unknown,
    run: (tx: Tx) => Promise<unknown>, prepare?: () => Promise<void>) {
    await this.access.requireRole(userId, workspaceId, [...editors]);
    if (!key || key.length < 16 || key.length > 128) throw new BadRequestException('Idempotency-Key must contain 16–128 characters.');
    const requestDigest = canonicalDigest(input);
    const lookup = { workspaceId_subjectId_operation_key: { workspaceId, subjectId: userId, operation, key } };
    const replay = async () => {
      const previous = await this.db.commandReceipt.findUnique( { where: lookup });
      if (!previous) return null;
      if (previous.requestDigest !== requestDigest) throw new ConflictException('IDEMPOTENCY_CONFLICT');
      return previous.result;
    };
    const previous = await replay();
    if (previous) return previous;
    await prepare?.();
    try {
      return await this.db.$transaction(async tx => {
        const receipt = await tx.commandReceipt.create({ data: { workspaceId, subjectId: userId, operation, key, requestDigest, result: {} } });
        const result = json(await run(tx));
        await tx.commandReceipt.update({ where: { id: receipt.id }, data: { result } });
        return result;
      }, { maxWait: 10_000, timeout: 30_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const result = await replay();
        if (result) return result;
      }
      throw e;
    }
  }

  private async copilotRuntime(db: Tx, workspaceId: string) {
    const [runtimes, preferredProviderId, cliModels] = await Promise.all([
      db.agentRuntime.findMany({ where: { workspaceId, status: 'online', disabledAt: null,
        lastHeartbeatAt: { gt: new Date(Date.now() - 120_000) } }, orderBy: { lastHeartbeatAt: 'desc' } }),
      readDefaultCli(db, workspaceId),
      readCliModels(db, workspaceId)
    ]);
    const runtime = runtimes.find(item => Array.isArray(item.capabilities) && item.capabilities.includes('project_copilot')
      && runtimeCanClaimPreferredProvider(item, preferredProviderId));
    return runtime ? { id: runtime.id, capabilities: runtime.capabilities, preferredProviderId, cliModels } : null;
  }

  async messages(userId:string,w:string,p:string){
    const membership = await this.access.requireMembership(userId,w);
    const project=await this.db.contentProject.findFirst({where:{id:p,workspaceId:w,headRevisionId:{not:null}},include:{headRevision:true}});
    if(!project)throw new NotFoundException('Creator project not found.');
    const metadata=(project.stageMetadata??{}) as Record<string,unknown>;
    const conversation=typeof metadata.primaryConversationId==='string'?await this.db.agentConversation.findFirst({where:{id:metadata.primaryConversationId,projectId:p,workspaceId:w}}):null;
    const scope = conversation ? await conversationHistoryScope(this.db, w, p, conversation) : null;
    const messages = scope ? await this.db.agentConversationMessage.findMany({ where: scope, orderBy: conversationMessageOrder, take: 100 }) : [];
    if (conversation) await expireTaskLeases(this.db, w);
    const rootId = conversation && (conversationFork(conversation)?.rootId ?? conversation.id);
    const branches = rootId ? await this.db.agentConversation.findMany({
      where: { workspaceId: w, projectId: p, OR: [{ id: rootId }, { metadata: { path: ['fork', 'rootId'], equals: rootId } }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, createdAt: true }
    }) : [];
    const messageIds = messages.filter(message => message.role === 'user').map(message => ({
      conversationId: message.conversationId, input: { path: ['messageId'], equals: message.id }
    }));
    const tasks = messageIds.length ? await this.db.agentTask.findMany({
      where: { workspaceId: w, projectId: p, AND: [
        { OR: messageIds },
        { OR: [{ kind: 'project_copilot' }, { kind: 'local_cli_agent', input: { path: ['runtimeSkill', 'action'], equals: 'sample' } },
          { kind: 'render', input: { path: ['remotionDraftTaskId'], not: Prisma.AnyNull } }] }
      ] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20,
      select: { id: true, kind: true, status: true, createdAt: true, startedAt: true, completedAt: true, input: true, result: true, projectRevisionId: true, failureCode: true, failureReason: true,
        artifacts: { where: { kind: 'video' }, take: 1, select: { id: true, storageUrl: true } },
        events: {
          where: { workspaceId: w, metadata: { path: ['progress'], equals: true } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 250,
          select: { id: true, runId: true, createdAt: true, metadata: true }
        } }
    }) : [];
    const samples = new Map(tasks.flatMap(task => {
      const artifact = task.artifacts[0];
      const result = task.result as { provider?: string; skillCommit?: string } | null;
      return task.kind === 'local_cli_agent' && task.status === 'completed' && artifact?.storageUrl === 'maxsocial-artifact://' + artifact.id
        && result?.provider && result.skillCommit
        ? [[task.id, { taskId: task.id, artifactId: artifact.id, provider: result.provider, commit: result.skillCommit }] as const] : [];
    }));
    const proposals=tasks.flatMap(task=>{
      const result=copilotResultSchema.safeParse(task.result);
      const input=task.input as {baseRevisionId:string;context:{brief:Record<string,unknown>}};
      if(task.status!=='completed'||!result.success)return [];
      const changes=Object.entries(result.data.changes??{}).filter(([field,after])=>input.context.brief[field]!==after)
        .map(([field,after])=>({field,before:input.context.brief[field],after}));
      const decisions=project.headRevision?.decisions;
      const applied=project.headRevision?.parentRevisionId===input.baseRevisionId && Array.isArray(decisions)
        && decisions.some(decision=>decision&&typeof decision==='object'&&!Array.isArray(decision)
          && decision.reason==='User applied Copilot proposal from task '+task.id);
      return changes.length||result.data.guidance?.plan?.library?[{taskId:task.id,changes,applied,stale:!applied&&input.baseRevisionId!==project.headRevisionId}]:[];
    });
    const guidance=tasks.flatMap(task=>{
      const result=copilotResultSchema.safeParse(task.result);
      return task.status==='completed'&&result.success&&result.data.guidance?[{taskId:task.id,...result.data.guidance}]:[];
    });
    const videoRef=typeof metadata.conversationVideoVersionId==='string'
      ? await this.db.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:metadata.conversationVideoVersionId,
        role:'library_upload',file:{originProjectId:p,state:'active'},version:{contentType:'video/mp4',storageObject:{state:'committed'}}},
        select:{id:true,fileId:true,version:{select:{id:true,filename:true,ordinal:true,createdAt:true},},file:{select:{outputRole:true}}}}) : null;
    const videoReview=metadata.conversationVideoReview as {versionId?:string;decision?:string;note?:string}|undefined;
    const voicePreviewAvailable = Boolean(videoRef && project.status !== 'archived' && await resolveElevenLabsVoice(this.db, w));
    const voiceReviews = conversationVoiceReviews(messages, metadata.conversationVideoVersionId);
    const alignment = conversation ? await this.db.agentTask.findFirst({ where: { workspaceId: w, projectId: p, conversationId: conversation.id,
      input: { path: ['conversationAlignment'], not: Prisma.AnyNull } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { events: { orderBy: { createdAt: 'desc' }, take: 1 } } }) : null;
    const mixedProduction = conversation ? await this.db.agentTask.findFirst({
      where: { workspaceId: w, projectId: p, conversationId: conversation.id, projectRevisionId: project.headRevisionId,
        input: { path: ['mixedSource'], not: Prisma.AnyNull } },
      orderBy: { createdAt: 'desc' }, select: { id: true, status: true, failureReason: true, input: true,
        events: { orderBy: { createdAt: 'desc' }, take: 20, select: { level: true, message: true } } }
    }) : null;
    const release = await readConversationRelease(this.db, w, project);
    const mixedRoute = mixedProduction?.input as { materialRevision?: unknown; mixedSource?: { skillRevision?: string; templateId?: string; templateVersion?: string; materialPolicy?: string; scriptDigest?: string }; routing?: { reason: string; steps: string[] } } | undefined;
    const mixedTemplate = mixedSourceTemplates.find(template => template.id === mixedRoute?.mixedSource?.templateId
      && template.version === mixedRoute?.mixedSource?.templateVersion);
    const approval = metadata.mixedSourceApproval as MixedSourceApproval | undefined;
    const approvalDetails = approval && approval.revisionId === project.headRevisionId
      && approval.conversationId === conversation?.id && approval.revisionId !== project.confirmedRevisionId
      ? mixedSourceApprovalDetails(project.headRevision?.skillSelection) : null;
    const remotionRuntime = await findRemotionRuntime(this.db, w);
    const motionSkillReady = await motionSkillEnabled(this.db, w, remotionRuntime);
    const canRunRemotion = tasks.some(task => {
      const input = task.input as { projectVideoResearch?: ProjectVideoResearchRequest };
      const result = copilotResultSchema.safeParse(task.result);
      // A creative Skill draft renders through the capture template; without this fallback such a draft is
      // unapprovable in a project that has no earlier template draft.
      return result.success && Boolean(readRemotionDraftTemplate(input.projectVideoResearch, result.data.videoDraft?.template)
        ?? ((result.data.videoDraft?.creativeSkill || (motionSkillReady && result.data.videoDraft)) ? readRemotionTemplate('product-capture-promo') : undefined));
    }) && Boolean(remotionRuntime);
    return {branches,voicePreviewAvailable,projectId:p,conversationId:conversation?.id??null,generation:project.generation, release,
      runtimeSkillAvailable: project.status !== 'archived' && Boolean(await readRuntimeSkillInstallation(this.db, w)),
      mixedSourceApproval: approvalDetails && approval ? { revisionId: approval.revisionId, reason: approval.reason,
        script: approvalDetails.script, template: approvalDetails.template, templates: mixedSourceTemplates, skillRevision: approvalDetails.selection.skillRevision,
        canConfirm: project.status !== 'archived' && editors.some(role => role === membership.role) } : null,
      mixedProduction: mixedProduction ? { id: mixedProduction.id, status: mixedProduction.status, failureReason: mixedProduction.failureReason,
        events: mixedProduction.events, materialRevision: Boolean(mixedRoute?.materialRevision),
        canRetry: project.status !== 'archived' && editors.some(role => role === membership.role)
          && (!mixedRoute?.mixedSource?.materialPolicy || Boolean(mixedSourceApprovalDetails(mixedRoute.mixedSource))),
        route: mixedRoute?.routing ? { ...mixedRoute.routing, skillRevision: mixedRoute.mixedSource?.skillRevision,
          templateVersion: mixedRoute.mixedSource?.templateVersion, templateName: mixedTemplate?.name } : undefined } : null,
      alignment: alignment ? { taskId: alignment.id, createdAt: alignment.createdAt.toISOString(), status: alignment.status, voiceVersionId: (alignment.input as { conversationAlignment: { voiceVersionId: string } }).conversationAlignment.voiceVersionId,
        detail: alignment.failureReason ?? alignment.events[0]?.message ?? '',
        videoVersionId: (alignment.result as { videoVersionId?: string } | null)?.videoVersionId } : null,
      conversationVideo:videoRef?{referenceId:videoRef.id,fileId:videoRef.fileId,versionId:videoRef.version.id,
        filename:videoRef.version.filename,ordinal:videoRef.version.ordinal, finalCandidate:videoRef.file.outputRole==='final_video',
        createdAt:typeof metadata.conversationVideoAddedAt==='string'?metadata.conversationVideoAddedAt:videoRef.version.createdAt.toISOString(),
        review:videoReview?.versionId===videoRef.version.id?{decision:videoReview.decision,note:videoReview.note}:null}:null,
      briefConfirmed:project.headRevisionId===project.confirmedRevisionId,
      messages:messages.reverse().map(m=>({id:m.id,role:m.role,content:m.content,createdAt:m.createdAt,taskId:m.taskId,
        editable:editableProjectMessage(m, userId),
        interaction:(m.metadata as {interaction?:unknown}|null)?.interaction===true,
        automated:(m.metadata as {automated?:unknown}|null)?.automated===true,
        eventKind:(m.metadata as {eventKind?:string}|null)?.eventKind,
        voicePreview:voiceReviews.has(m.id) ? { ...(m.metadata as {voicePreview:Prisma.JsonObject}).voicePreview,
          reviewStatus:voiceReviews.get(m.id), canApprove:membership.role!=='viewer'&&Boolean(videoRef)&&project.status!=='archived'&&voiceReviews.get(m.id)==='pending' } : undefined,
        videoReview:(m.metadata as {videoReview?:{versionId:string;filename:string}}|null)?.videoReview,
        runtimeSkillSample: m.role === 'assistant' && m.taskId ? samples.get(m.taskId) : undefined,
        savedOnly:m.role==='user'&&(m.metadata as {respond?:unknown}|null)?.respond===false&&(m.metadata as {resumed?:unknown}|null)?.resumed!==true,attachments:readMessageAttachments(m.metadata)})),
      videoResearch: tasks.flatMap(task => {
        const request = (task.input as { projectVideoResearch?: ProjectVideoResearchRequest }).projectVideoResearch;
        const result = copilotResultSchema.safeParse(task.result);
        if (!request || !result.success || !result.data.research) return [];
        const { research, videoDraft } = result.data;
        const supportsSourceFreeSkill = Boolean(motionSkillReady && (!videoDraft?.creativeSkill || isMotionSkillChoice(videoDraft.creativeSkill)));
        const template = readRemotionDraftTemplate(request, videoDraft?.template)
          ?? (videoDraft?.creativeSkill || supportsSourceFreeSkill ? readRemotionTemplate('product-capture-promo') : undefined);
        const input = task.input as { baseRevisionId?: string };
        const production = tasks.find(candidate => (candidate.input as { remotionDraftTaskId?: string }).remotionDraftTaskId === task.id);
        const renderPin = (production?.input as { remotionProduction?: { template?: RemotionTemplateChoice } } | undefined)?.remotionProduction?.template;
        const rendered = readRemotionTemplate(renderPin?.id, renderPin?.version);
        const editorialReview = remotionEditorialReview.safeParse((production?.result as { editorialReview?: unknown } | null)?.editorialReview);
        const newerRequest = tasks.some(candidate => candidate.createdAt > task.createdAt &&
          (['pending', 'claimed', 'running', 'cancel_requested'].includes(candidate.status) ||
            (candidate.status === 'completed' && Boolean((candidate.result as { videoDraft?: unknown } | null)?.videoDraft))));
        const canEdit = project.status !== 'archived' && editors.some(role => role === membership.role);
        const restyle = !videoDraft?.creativeSkill && canRunRemotion && canEdit && production?.status === 'completed' && rendered &&
          production.projectRevisionId === project.headRevisionId && !newerRequest &&
          project.headRevisionId === project.confirmedRevisionId
          ? { taskId: production.id, revisionId: production.projectRevisionId! } : undefined;
        const reviewRecovery = canRunRemotion && canEdit && production?.status === 'completed' &&
          editorialReview.success && editorialReview.data.verdict !== 'passed' &&
          production.projectRevisionId === project.headRevisionId && !newerRequest &&
          project.headRevisionId === project.confirmedRevisionId
          ? { taskId: production.id, revisionId: production.projectRevisionId! } : undefined;
        const selectedTemplate = rendered ?? template;
        const candidate=(task.input as {projectVideoResearch?:{creativeSkills?:Array<{skillVersionId:string;styles:Array<{id:string;previewUrl?:string}>}>}}|null)?.projectVideoResearch?.creativeSkills?.find(item=>item.skillVersionId===videoDraft?.creativeSkill?.skillVersionId);
        const reference=candidate?.styles.find(asset=>asset.id===videoDraft?.creativeSkill?.style.referenceAssetId);
        const revisionMatches = input.baseRevisionId === project.headRevisionId
          || project.headRevision?.parentRevisionId === input.baseRevisionId;
        const canApprove = Boolean(template && canRunRemotion && videoDraft && (research.sources.length || supportsSourceFreeSkill) && !production &&
          revisionMatches && canEdit && !newerRequest);
        const approvalBlocker = !canApprove && !production && !newerRequest && videoDraft && canEdit
          ? !canRunRemotion
            ? '当前工作区未连接支持视频制作的本地 Runtime，连接后即可确认制作成片；你现在可以先审阅、复制或继续修改口播。'
            : !template && !supportsSourceFreeSkill
              ? '当前工作区暂未启用可执行成片模板或内置制作 Skill，你可以先审阅、复制或修改口播稿。'
              : !research.sources.length && !supportsSourceFreeSkill
                ? '当前为无外链口播稿，需要启用内置制作 Skill 才可直接渲染成片；你可以先修改口播，或补充参考链接。'
                : !revisionMatches
                  ? '当前草稿已不是最新修订版本，请以最新口播为准。'
                  : undefined
          : undefined;
        return [{ taskId: task.id, motionSkill: motionSkillReady ? { available: true, themes: builtinFilmThemes.map(theme => ({ id: theme.id, name: theme.name, description: theme.description })) } : undefined, reusableVisualAssets: videoDraft?.reusableVisualAssets?.map(selected=>({ ...selected,
          name: ((task.input as {projectVideoResearch?:{visualAssets?:Array<{versionId:string;name:string}>}}).projectVideoResearch?.visualAssets??[]).find(a=>a.versionId===selected.versionId)?.name??selected.versionId})), creativeSkill: videoDraft?.creativeSkill ? {...videoDraft.creativeSkill,previewUrl:reference?.previewUrl}:undefined, template: selectedTemplate ? {
          id: selectedTemplate.id, name: selectedTemplate.name, nameEn: selectedTemplate.nameEn, version: selectedTemplate.version,
          sample: selectedTemplate.sample, executable: true
        } : request.template && { ...request.template, executable: false },
          revisionId: project.headRevisionId ?? input.baseRevisionId, videoDraft, draftReview: result.data.draftReview, feedbackFocus: request.feedbackFocus?.map(item => item.label), materialInventory: result.data.materialInventory, productionStatus: production?.status, restyle, reviewRecovery,
          ...(editorialReview.success ? { editorialReview: editorialReview.data } : {}),
          canApprove,
          ...(approvalBlocker ? { approvalBlocker } : {}),
          sources: research.sources.map(({ url }) => ({ url })), missing: research.missing }];
      }),
      tasks: tasks.map(task => ({
        id: task.id, status: task.status, failureCode: task.failureCode, messageId: (task.input as { messageId: string }).messageId,
        startedAt: (task.startedAt ?? task.createdAt).toISOString(),
        completedAt: task.completedAt?.toISOString() ?? null,
        progress: task.events.reverse().flatMap(event => {
          const metadata = createSafeAgentProgressMetadata(event.metadata);
          if (!metadata) return [];
          return [{
            id: event.id, createdAt: event.createdAt.toISOString(),
            metadata: { ...metadata, detail: null, itemId: metadata.itemId ? `${event.runId ?? task.id}:${metadata.itemId}` : null,
              ...(metadata.category === 'tool' ? { label: metadata.kind } : {}) }
          }];
        }),
        ...(task.failureReason ? { failureReason: task.failureReason.replace(/\/(?:Users|private|var|tmp|home|opt)\/[^\s"']+/g, '[本机路径]') } : {}),
        ...(task.kind === 'local_cli_agent' ? { runtimeSkill: true } : {}),
        ...(task.kind === 'render' ? { remotionProduction: true } : {})
      })),
      proposals,guidance,executionAvailable:project.status!=='archived'&&!!await this.copilotRuntime(this.db,w)};
  }
  async revoiceVideo(userId: string, workspaceId: string, projectId: string, key: string, input: { voiceId?: string; voiceName?: string }) {
    const voiceId = input.voiceId?.trim();
    const normalized = {
      ...(voiceId ? { voiceId } : {}),
      ...(input.voiceName?.trim() ? { voiceName: input.voiceName.trim() } : {})
    };
    return this.command(userId, workspaceId, `project.remotion-revoice:${projectId}`, key, normalized,
      tx => revoiceRemotionProduction(tx, userId, workspaceId, projectId, normalized));
  }

  async approveRemotion(userId: string, workspaceId: string, projectId: string, key: string,
    input: { draftTaskId: string; revisionId: string; narrationConfirmed: true; styleConfirmed: true; reuseVoiceFromTaskId?: string; targetTemplate?: RemotionTemplateChoice; shotRevision?: RemotionShotRevision; style?: RemotionStyleChoice; soundDesign?: import('@maxsocial/shared').SoundDesignOption; presentationMode?: import('@maxsocial/shared').PresentationMode; autoFetchBroll?: boolean; aspect?: import('@maxsocial/shared').RemotionAspect }) {
    return this.command(userId, workspaceId, `project.remotion-approval:${projectId}`, key, input,
      tx => queueRemotionProduction(tx, userId, workspaceId, projectId, input.draftTaskId, input.revisionId, input.reuseVoiceFromTaskId, input.targetTemplate, input.shotRevision, undefined, input.style, input.soundDesign, {
        ...(input.presentationMode ? { presentationMode: input.presentationMode } : {}),
        ...(input.autoFetchBroll !== undefined ? { autoFetchBroll: input.autoFetchBroll } : {}),
        ...(input.aspect ? { aspect: input.aspect } : {})
      }));
  }

  async reviseMixedSource(userId: string, workspaceId: string, projectId: string, key: string,
    input: { revisionId: string; templateId: string; script: string[] }) {
    return this.command(userId, workspaceId, `project.mixed-source-draft:${projectId}`, key, input, async tx => {
      const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, headRevisionId: input.revisionId,
        confirmedRevisionId: null, status: { not: 'archived' } }, include: { headRevision: true } });
      const metadata = project?.stageMetadata as Prisma.JsonObject | null;
      const approval = metadata?.mixedSourceApproval as MixedSourceApproval | undefined;
      const previous = project?.headRevision;
      const previousDetails = mixedSourceApprovalDetails(previous?.skillSelection);
      const template = mixedSourceTemplates.find(entry => entry.id === input.templateId);
      if (!project || !approval || !previous || !previousDetails || !template || approval.revisionId !== previous.id
        || approval.conversationId !== metadata?.primaryConversationId) throw new ConflictException('方案已变更，请刷新后编辑。');
      const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, headRevisionId: previous.id,
        confirmedRevisionId: null, generation: project.generation, status: { not: 'archived' } },
        data: { generation: { increment: 1 } } });
      if (!locked.count) throw new ConflictException('方案已被更新或确认。');
      const sourceIds = previous.sourceIds as string[];
      const sources = await tx.projectSource.findMany({ where: { workspaceId, projectId, id: { in: sourceIds } }, select: { snapshotDigest: true } });
      const selection = buildMixedSourceSelection(template, input.script);
      const revision = await writeProjectRevision(tx, userId, projectId, workspaceId, previous.ordinal + 1, previous.id,
        previous.brief as CreatorIntake['briefDraft'], sourceIds, sources.map(source => source.snapshotDigest),
        'Revise narration and template before confirmation', selection);
      const reason = template.id === previousDetails.template.id ? approval.reason : '按本次反馈更换模板。';
      await tx.contentProject.update({ where: { id: projectId },
        data: { headRevisionId: revision.id, stageMetadata: { ...metadata, mixedSourceApproval: { ...approval, revisionId: revision.id, reason } } } });
      await this.audit(tx, userId, workspaceId, projectId, 'creator_project.mixed_source_draft_revised',
        { revisionId: revision.id, parentRevisionId: previous.id, templateId: template.id, scriptDigest: selection.scriptDigest });
      return { revisionId: revision.id };
    });
  }

  async approveMixedSource(userId: string, workspaceId: string, projectId: string, key: string,
    input: { revisionId: string; narrationConfirmed: true; styleConfirmed: true }) {
    if (input.narrationConfirmed !== true || input.styleConfirmed !== true) throw new BadRequestException('请确认口播稿和样式风格。');
    return this.command(userId, workspaceId, `project.mixed-source-approval:${projectId}`, key, input, async tx => {
      const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, headRevisionId: input.revisionId,
        confirmedRevisionId: null, status: { not: 'archived' } }, include: { headRevision: true } });
      const metadata = project?.stageMetadata as Prisma.JsonObject | null;
      const approval = metadata?.mixedSourceApproval as MixedSourceApproval | undefined;
      const details = mixedSourceApprovalDetails(project?.headRevision?.skillSelection);
      if (!project || !approval || !details || approval.revisionId !== input.revisionId
        || approval.conversationId !== metadata?.primaryConversationId) throw new ConflictException('口播或样式方案已变更，请刷新后确认。');
      const runtime = await findMixedSourceRuntime(tx, workspaceId, Boolean(details.selection.scriptSections));
      if (!runtime) throw new ConflictException('请先启动支持素材校验的桌面 Runtime。');
      const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, headRevisionId: input.revisionId,
        confirmedRevisionId: null, generation: project.generation, status: { not: 'archived' } },
        data: { confirmedRevisionId: input.revisionId, currentStage: 'preview', generation: { increment: 1 },
          stageMetadata: { ...metadata, mixedSourceApproval: null } } });
      if (!locked.count) throw new ConflictException('方案已被更新或确认。');
      await tx.projectRevision.update({ where: { id: input.revisionId }, data: { confirmedAt: new Date(), confirmedById: userId } });
      const task = await queueMixedSource(tx, workspaceId, projectId, userId, input.revisionId, approval.conversationId, runtime.id,
        details.selection, { taskId: approval.taskId, model: approval.model, reason: approval.reason, steps: approval.steps });
      await this.audit(tx, userId, workspaceId, projectId, 'creator_project.mixed_source_approved',
        { revisionId: input.revisionId, taskId: task.id, narrationConfirmed: true, styleConfirmed: true, selection: details.selection });
      return { taskId: task.id };
    });
  }
  async message(userId:string,w:string,p:string,key:string,input:{content:string;clientMessageId:string;edit?:{messageId:string;conversationId:string};respond?:boolean;attachmentIds?:string[];videoReviewVersionId?:string;voiceReviewVersionId?:string;eventKind?:'checklist_confirmed'|'material_search_result'|'material_choice'|'shots_batch_approved'}){
    const runtimeSkill = !input.eventKind && !input.videoReviewVersionId && !input.voiceReviewVersionId
      ? readRuntimeSkillMention(input.content) : null;
    const sampleRequested = runtimeSkill !== null && isRuntimeSkillSampleRequest(runtimeSkill.prompt);
    const respond = Boolean(input.respond || runtimeSkill);
    return this.command(userId,w,`conversation.message:${p}`,key,input,async tx=>{
      const locked=await tx.contentProject.updateMany({where:{id:p,workspaceId:w,headRevisionId:{not:null},status:{not:'archived'}},data:{updatedAt:new Date()}});
      if(!locked.count)throw new NotFoundException('Active creator project not found.');
      const project=await tx.contentProject.findUniqueOrThrow({where:{id:p}}),metadata=(project.stageMetadata??{}) as Prisma.InputJsonObject;
      let conversation=typeof metadata.primaryConversationId==='string'?await tx.agentConversation.findFirst({where:{id:metadata.primaryConversationId,workspaceId:w,projectId:p}}):null;
      if(!conversation){
        const profile=await tx.agentProfile.findFirst({where:{workspaceId:w,status:{not:'archived'}},orderBy:{createdAt:'asc'}});
        const agentId=profile?.id??(await tx.agentProfile.create({data:{workspaceId:w,name:'Project Copilot',role:'project_copilot',roleTags:[],description:'Project-scoped collaboration',persona:'',skills:'',skillTags:[],providerLabel:'Not configured',model:'unconfigured',expectedOutput:'Structured project suggestions',status:'unconfigured'}})).id;
        conversation=await tx.agentConversation.create({data:{workspaceId:w,projectId:p,agentId,title:project.title,metadata:{contractVersion:creatorContractVersion}}});
        await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,primaryConversationId:conversation.id}}});
      }
      if (input.edit) conversation = await this.forkForMessageEdit(tx, userId, w, p, input.edit);
      const previous=await tx.agentConversationMessage.findUnique({where:{conversationId_clientMessageId:{conversationId:conversation.id,clientMessageId:input.clientMessageId}}});
      if(previous){
        const metadata=previous.metadata as {respond?:boolean;attachmentIds?:string[];eventKind?:string;videoReview?:{versionId:string};voiceReview?:{versionId:string}}|null;
        if(input.eventKind&&metadata?.eventKind===input.eventKind)return {messageId:previous.id,conversationId:conversation.id};
        if(previous.content!==input.content||metadata?.eventKind!==input.eventKind||metadata?.videoReview?.versionId!==input.videoReviewVersionId||metadata?.voiceReview?.versionId!==input.voiceReviewVersionId
          ||!!metadata?.respond!==respond||JSON.stringify(metadata?.attachmentIds??[])!==JSON.stringify(input.attachmentIds??[]))throw new ConflictException('MESSAGE_CONFLICT');
        const task=sampleRequested||(!runtimeSkill&&metadata?.respond)?await tx.agentTask.findFirst({where:{workspaceId:w,projectId:p,conversationId:conversation.id,
          kind:runtimeSkill?'local_cli_agent':'project_copilot',retryOfTaskId:null,input:{path:['messageId'],equals:previous.id}},select:{id:true}}):null;
        return {messageId:previous.id,conversationId:conversation.id,...(task?{taskId:task.id}:{})};
      }
      if(input.eventKind==='material_choice'){
        const choice=JSON.parse(input.content) as {fileVersionId?:string;fileVersionIds?:string[]};
        const versionIds=[...new Set(choice.fileVersionId?[choice.fileVersionId]:choice.fileVersionIds??[])];
        if(versionIds.length){
          const references=await tx.fileReference.findMany({where:{workspaceId:w,projectId:p,versionId:{in:versionIds}},select:{versionId:true},distinct:['versionId']});
          if(references.length!==versionIds.length)throw new ForbiddenException('Material file version does not belong to this project.');
        }
      }
      let videoReview: {versionId:string;filename:string}|undefined;
      if(input.videoReviewVersionId){
        if(metadata.conversationVideoVersionId!==input.videoReviewVersionId)throw new ConflictException('The conversation video has changed. Reopen the review for the current version.');
        const ref=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.videoReviewVersionId,
          role:'library_upload',file:{originProjectId:p,state:'active'},version:{contentType:'video/mp4',storageObject:{state:'committed'}}},
          select:{version:{select:{id:true,filename:true}}}});
        if(!ref)throw new NotFoundException('The conversation video is no longer available.');
        videoReview={versionId:ref.version.id,filename:ref.version.filename};
        await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,primaryConversationId:conversation.id,
          conversationVideoReview:{versionId:videoReview.versionId,decision:'changes_requested',note:input.content}}}});
      }
      let voiceReview: {versionId:string;filename:string}|undefined;
      if(input.voiceReviewVersionId){
        const ref=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.voiceReviewVersionId,
          role:'library_upload',file:{originProjectId:p,state:'active'},version:{contentType:'audio/mpeg',storageObject:{state:'committed'}}},
          select:{version:{select:{id:true,filename:true}}}});
        if(!ref)throw new ConflictException('The narration preview has changed. Reopen the review for the current version.');
        voiceReview={versionId:ref.version.id,filename:ref.version.filename};
      }
      const runtime=input.respond&&!runtimeSkill?await this.copilotRuntime(tx,w):null;
      if(input.respond&&!runtime&&!runtimeSkill)throw new ConflictException('No connected Runtime with a configured local Copilot model.');
      const attachmentIds=[...new Set(input.attachmentIds??[])];
      const attachments=attachmentIds.length?await tx.asset.findMany({where:{id:{in:attachmentIds},workspaceId:w,source:'agent_input',storageMode:'server_local',agentTaskId:null},orderBy:{createdAt:'asc'}}):[];
      if(attachments.length!==attachmentIds.length)throw new ForbiddenException('Every attachment must be an unused agent input from this workspace.');
      const attachmentDescriptors=attachments.map(attachment=>({id:attachment.id,filename:attachment.filename,contentType:attachment.contentType,byteSize:attachment.byteSize,downloadPath:`/runtime/attachments/${attachment.id}/content`}));
      const message=await tx.agentConversationMessage.create({data:{workspaceId:w,conversationId:conversation.id,role:input.eventKind?'system':'user',clientMessageId:input.clientMessageId,content:input.content,metadata:{actorUserId:userId,baseRevisionId:project.headRevisionId,respond,attachmentIds,attachments:attachmentDescriptors,...(videoReview?{videoReview}:{}),...(voiceReview?{voiceReview}:{}),...(input.eventKind?{eventKind:input.eventKind,automated:true}:{})}}});
      await tx.auditEvent.create({data:{workspaceId:w,actorUserId:userId,action:input.edit?'creator_project.message_edited':'creator_project.message_saved',entityType:'AgentConversationMessage',entityId:message.id,metadata:{projectId:p,conversationId:conversation.id,...(input.edit?{originalMessageId:input.edit.messageId}:{})}}});
      if (runtimeSkill && sampleRequested) {
        const task = await enqueueRuntimeSkill(tx, userId, w, runtimeSkill.id,
          { action: 'sample', prompt: runtimeSkill.prompt },
          { id: p, conversationId: conversation.id, messageId: message.id, attachments: attachmentDescriptors });
        if (attachmentIds.length) {
          const linked = await tx.asset.updateMany({ where: { id: { in: attachmentIds }, workspaceId: w, agentTaskId: null },
            data: { projectId: p, agentTaskId: task.id } });
          if (linked.count !== attachmentIds.length) throw new ConflictException('附件已经用于其他任务。');
        }
        return { messageId: message.id, conversationId: conversation.id, taskId: task.id };
      }
      if (!runtime) {
        if (attachmentIds.length) await tx.asset.updateMany({where:{id:{in:attachmentIds},workspaceId:w,agentTaskId:null},data:{projectId:p}});
        if (runtimeSkill) {
          const english = /[a-z]/i.test(runtimeSkill.prompt) && !/\p{Script=Han}/u.test(runtimeSkill.prompt);
          const content = english
            ? 'Lemo-Opuscar creates short, silent animated previews in styles such as hand-drawn whiteboard or watercolor. Give it a topic, visual style, and duration to start.\n\nFor example, try “@Lemo-Opuscar Make a six-second whiteboard sample showing how an idea becomes a video.”'
            : 'Lemo-Opuscar 可以把一个主题做成无声动画样片，例如白板手绘、水彩。你可以指定主题、画面风格和时长。\n\n例如可以输入「@Lemo-Opuscar 用白板手绘风做一段 6 秒样片，演示一个想法如何变成视频。」';
          await tx.agentConversationMessage.create({ data: { workspaceId: w, conversationId: conversation.id, role: 'assistant', content,
            metadata: { runtimeSkill: runtimeSkill.id, replyToMessageId: message.id } } });
        }
        return {messageId:message.id,conversationId:conversation.id};
      }
      return this.enqueueCopilot(tx, w, p, project, conversation, message, runtime, attachmentIds, attachmentDescriptors);
    });
  }

  private async lockConversationBranch(tx: Tx, w: string, p: string) {
    const locked = await tx.contentProject.updateMany({
      where: { id: p, workspaceId: w, status: { not: 'archived' }, headRevisionId: { not: null } }, data: { updatedAt: new Date() }
    });
    if (!locked.count) throw new NotFoundException('Active creator project not found.');
    if (await tx.agentTask.findFirst({
      where: { workspaceId: w, projectId: p, kind: 'project_copilot', status: { in: ['pending', 'running', 'claimed', 'cancel_requested'] } },
      select: { id: true }
    })) throw new ConflictException('Wait for the current Copilot response.');
    const project = await tx.contentProject.findUniqueOrThrow({ where: { id: p }, select: { stageMetadata: true } });
    const metadata = project.stageMetadata as Prisma.InputJsonObject & { primaryConversationId?: string } | null;
    const conversation = metadata?.primaryConversationId && await tx.agentConversation.findFirst({
      where: { id: metadata.primaryConversationId, workspaceId: w, projectId: p }
    });
    if (!conversation) throw new NotFoundException('Project conversation not found.');
    return { conversation, metadata };
  }

  async forkForMessageEdit(tx: Tx, userId: string, w: string, p: string, edit: { messageId: string; conversationId: string }) {
    const { conversation, metadata } = await this.lockConversationBranch(tx, w, p);
    if (conversation.id !== edit.conversationId) throw new ConflictException('The conversation version has changed.');
    const scope = await conversationHistoryScope(tx, w, p, conversation);
    const anchor = await tx.agentConversationMessage.findFirst({ where: { ...scope, id: edit.messageId } });
    if (!anchor || !editableProjectMessage(anchor, userId)) throw new ForbiddenException('This message cannot be edited.');
    const branch = await tx.agentConversation.create({
      data: { workspaceId: w, projectId: p, agentId: conversation.agentId, title: conversation.title,
        metadata: { contractVersion: creatorContractVersion, fork: {
          rootId: conversationFork(conversation)?.rootId ?? conversation.id, parentId: anchor.conversationId, beforeMessageId: anchor.id
        } } }
    });
    await tx.contentProject.update({ where: { id: p }, data: { stageMetadata: { ...metadata, primaryConversationId: branch.id } } });
    await tx.auditEvent.create({ data: { workspaceId: w, actorUserId: userId, action: 'creator_project.conversation_forked',
      entityType: 'AgentConversation', entityId: branch.id, metadata: { projectId: p, originalMessageId: anchor.id } } });
    return branch;
  }

  async selectConversationBranch(userId: string, w: string, p: string, key: string, conversationId: string) {
    return this.command(userId, w, 'conversation.select_branch:' + p, key, { conversationId }, async tx => {
      const { conversation, metadata } = await this.lockConversationBranch(tx, w, p);
      const rootId = conversationFork(conversation)?.rootId ?? conversation.id;
      const target = await tx.agentConversation.findFirst({
        where: { id: conversationId, workspaceId: w, projectId: p,
          OR: [{ id: rootId }, { metadata: { path: ['fork', 'rootId'], equals: rootId } }] }, select: { id: true }
      });
      if (!target) throw new NotFoundException('Conversation version not found.');
      await tx.contentProject.update({ where: { id: p }, data: { stageMetadata: { ...metadata, primaryConversationId: target.id } } });
      return { conversationId: target.id };
    });
  }

  async resumeMessage(userId: string, w: string, p: string, messageId: string, key: string) {
    return this.command(userId, w, `conversation.resume:${p}`, key, { messageId }, async (tx) => {
      const locked = await tx.contentProject.updateMany({
        where: { id: p, workspaceId: w, headRevisionId: { not: null }, status: { not: 'archived' } },
        data: { updatedAt: new Date() }
      });
      if (!locked.count) throw new NotFoundException('Active creator project not found.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: p } });
      const primaryId = (project.stageMetadata as { primaryConversationId?: string } | null)?.primaryConversationId;
      const conversation = primaryId && await tx.agentConversation.findFirst({ where: { id: primaryId, workspaceId: w, projectId: p } });
      if (!conversation) throw new NotFoundException('Project conversation not found.');
      const message = await tx.agentConversationMessage.findFirst({
        where: { id: messageId, workspaceId: w, conversationId: conversation.id, role: 'user' }
      });
      if (!message) throw new NotFoundException('Saved message not found.');
      const existingTask = await tx.agentTask.findFirst({
        where: { workspaceId: w, projectId: p, conversationId: conversation.id, kind: 'project_copilot',
          retryOfTaskId: null, input: { path: ['messageId'], equals: messageId } },
        select: { id: true }
      });
      if (existingTask) return { messageId, conversationId: conversation.id, taskId: existingTask.id };
      const metadata = message.metadata as (Prisma.InputJsonObject & { respond?: boolean; attachmentIds?: string[] }) | null;
      if (metadata?.respond !== false) throw new ConflictException('This message is not waiting for an AI reply.');
      const latest = await tx.agentConversationMessage.findFirst({
        where: { workspaceId: w, conversationId: conversation.id, role: { in: ['user', 'assistant'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true }
      });
      if (latest?.id !== messageId) throw new ConflictException('Only the latest saved message can be continued.');
      const runtime = await this.copilotRuntime(tx, w);
      if (!runtime) throw new ConflictException('No connected Runtime with a configured local Copilot model.');
      const attachmentIds = metadata.attachmentIds ?? [];
      const attachments = await tx.asset.findMany({
        where: { id: { in: attachmentIds }, workspaceId: w, projectId: p, source: 'agent_input', storageMode: 'server_local', agentTaskId: null },
        orderBy: { createdAt: 'asc' }
      });
      if (attachments.length !== attachmentIds.length) throw new ConflictException('A saved attachment is no longer available.');
      const descriptors = attachments.map((asset) => ({
        id: asset.id, filename: asset.filename, contentType: asset.contentType, byteSize: asset.byteSize,
        downloadPath: `/runtime/attachments/${asset.id}/content`
      }));
      const result = await this.enqueueCopilot(tx, w, p, project, conversation, message, runtime, attachmentIds, descriptors);
      await tx.agentConversationMessage.update({ where: { id: messageId }, data: { metadata: { ...metadata, resumed: true } } });
      await tx.auditEvent.create({ data: { workspaceId: w, actorUserId: userId, action: 'creator_project.message_resumed',
        entityType: 'AgentConversationMessage', entityId: messageId, metadata: { projectId: p, taskId: result.taskId } } });
      return result;
    });
  }

  private async copilotLibrary(tx: Tx, workspaceId: string, brief: CreatorRevision['brief'], projectId: string) {
    const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, status: 'online' } });
    return creationLibrary(tx, workspaceId, brief.creationPreset, runtimes.some(nativeRuntimeReady), projectId);
  }

  private async enqueueCopilot(tx: Tx, w: string, p: string, project: {
    headRevisionId: string | null; currentStage: string | null; stageMetadata: Prisma.JsonValue | null
  }, conversation: { id: string; metadata: Prisma.JsonValue }, message: { id: string; content: string; metadata?:unknown }, runtime: CopilotRuntime,
  attachmentIds: string[], attachmentDescriptors: Array<{
    id: string; filename: string; contentType: string; byteSize: number; downloadPath: string
  }>) {
    if(await tx.agentTask.findFirst({where:{projectId:p,workspaceId:w,kind:'project_copilot',status:{in:['pending','running','claimed','cancel_requested']}}})){
      throw new ConflictException('Wait for the current Copilot response.');
    }
    const revision=await tx.projectRevision.findUniqueOrThrow({where:{id:project.headRevisionId!}});
    const sources=await tx.projectSource.findMany({where:{workspaceId:w,projectId:p,id:{in:revision.sourceIds as string[]}}});
    const snapshots = sources.map(source => source.snapshot as Record<string, unknown>)
      .sort((a, b) => Number(a.githubRank ?? Infinity) - Number(b.githubRank ?? Infinity));
    if (/^(?:请根据当前作品和最新对话制作第一版制作清单|Draft the first production checklist for the current project|\[production-(?:full-script|script-segment|shot-redesign|draft-item)\])/i.test(message.content)
      && requiresGitHubRoundupSources(revision.brief as CreatorRevision['brief'])
      && snapshots.filter(snapshot => typeof snapshot.githubRank === 'number').length < 1) {
      throw new ConflictException('GITHUB_REPOSITORIES_REQUIRED');
    }
    const scope = await conversationHistoryScope(tx, w, p, conversation);
    const history = await tx.agentConversationMessage.findMany({
      where: { ...scope, id: { not: message.id }, role: { in: ['user', 'assistant'] } },
      orderBy: conversationMessageOrder, take: 8
    });
    const sampleVersionId = (project.stageMetadata as { conversationVideoVersionId?: string } | null)?.conversationVideoVersionId;
    const materialRevision = !attachmentIds.length && await prepareMixedMaterialRevision(tx, {
      workspaceId: w, projectId: p, revisionId: revision.id, selection: revision.skillSelection,
      videoVersionId: sampleVersionId, request: message.content,
      actorUserId: (message.metadata as { actorUserId?: string } | null)?.actorUserId
    });
    if (materialRevision) {
      const { state, context, prompt } = materialRevision;
      const task = await tx.agentTask.create({ data: { workspaceId: w, projectId: p, conversationId: conversation.id, kind: 'project_copilot',
        input: json({ targetRuntimeId: runtime.id, baseRevisionId: revision.id, messageId: message.id, prompt, context,
          mixedMaterialRevision: state, ...copilotCliInput(runtime) }) } });
      return { messageId: message.id, conversationId: conversation.id, taskId: task.id };
    }
    const voiceConfig = sampleVersionId ? await resolveElevenLabsVoice(tx, w) : null;
    const sampleVoicePreviews = sampleVersionId ? await this.readSampleVoicePreviews(tx, w, p, sampleVersionId) : [];
    const websiteUrls = websiteResearchTargets([message.content, ...history.filter(entry => entry.role === 'user').map(entry => entry.content),
      ...snapshots.filter(source => source.platform === 'website' || source.retrievalMethod === 'template_url').map(source => String(source.url ?? ''))]);
    const websiteReady = Array.isArray(runtime.capabilities) && runtime.capabilities.includes(websiteResearchCapability) &&
      (!runtime.preferredProviderId || ['codex_cli', 'claude_cli', 'antigravity_cli'].includes(runtime.preferredProviderId));
    const context={availableWebsiteUrls: websiteUrls, creationLibrary:await this.copilotLibrary(tx,w,revision.brief as CreatorRevision['brief'],p),creationTools:await readCreationToolsForCopilot(tx,w),
      projectTools: [...(websiteReady ? [{ name: 'website_research', skill: websiteResearchSkill, purpose: 'Read supplied public websites and inspect their real interface with the browser. The Runtime returns verified source text, screenshots and research gaps.' }] : []), ...(voiceConfig ? [{ name: 'project_revoice', provider: 'elevenlabs', model: voiceConfig.model,
        purpose: 'Change the ElevenLabs voice ID for this project only (without altering global workspace settings) via the "更换音色" button on the current video card, which re-synthesizes narration and re-renders the video.' }] : [])],
      sampleVersionId, sampleVoicePreviews, stage:project.currentStage,brief:revision.brief,skillSelection:revision.skillSelection,
      sources:snapshots.slice(0,12).map(data=>({title:data.title,url:data.url,rank:data.githubRank,
        platform:data.platform,authorName:data.authorName,tags:data.tags,excerpt:String(data.content??'').slice(0,600),
        ...(typeof data.totalStars === 'number' ? { totalStars: data.totalStars } : {}),
        ...(typeof data.starsPeriod === 'number' ? { starsPeriod: data.starsPeriod } : {}),
        ...(typeof data.capturedAt === 'string' ? { capturedAt: data.capturedAt } : {}),
        ...(typeof data.chartUrl === 'string' ? { chartUrl: data.chartUrl } : {}),
        ...(typeof data.retrievalMethod === 'string' ? { retrievalMethod: data.retrievalMethod } : {})})),
      history:history.reverse().map(entry=>({role:entry.role,content:entry.content.slice(0,1200)}))};
    const currentTargets = githubResearchTargets([message.content]);
    const sourceReply = /^(?:(?:官方\s*)?(?:readme|仓库|来源)\s*[：:]?\s*)?https:\/\/github\.com\/\S+\s*$/iu.test(message.content.trim());
    const pinnedRemotion = readRemotionProjectSelection(revision.skillSelection);
    const latestRequest = requestsProjectVideoReview(message.content) || (pinnedRemotion && currentTargets.length) ? message.content
      : currentTargets.length && sourceReply ? [...history].reverse().find(entry => entry.role === 'user' && requestsProjectVideoReview(entry.content))?.content
      : undefined;
    const requestedTemplate = latestRequest && requestedReferenceTemplate(latestRequest);
    const template = pinnedRemotion ?? (requestedTemplate && (readRemotionTemplate(requestedTemplate.id) ?? requestedTemplate));
    const actorUserId = (message.metadata as { actorUserId?: string } | null)?.actorUserId;
    const snapshotGithubTargets = githubResearchTargets(snapshots.map(source => String(source.url ?? ''))).slice(0, 5);
    const researchTargets = latestRequest ? githubResearchTargets([
      ...currentTargets.map(target => target.url),
      latestRequest,
      ...snapshots.map(source => String(source.url ?? '')),
      ...context.history.filter(entry => entry.role === 'user').map(entry => entry.content)
    ]).filter(target => currentTargets.some(item => item.repository === target.repository) ||
      latestRequest.toLowerCase().includes(target.repository.split('/').at(-1)!.toLowerCase()) ||
      snapshots.some(source => typeof source.url === 'string' && githubResearchTargets([source.url])[0]?.repository.toLowerCase() === target.repository.toLowerCase()))
      : snapshotGithubTargets;
    const review=(message.metadata as {videoReview?:{filename:string}}|null)?.videoReview;
    const voiceReview=(message.metadata as {voiceReview?:{filename:string}}|null)?.voiceReview;
    const inferIntent = !voiceReview &&
      !(revision.brief as CreatorIntake['briefDraft']).creationPreset;
    const projectVideoResearch: ProjectVideoResearchRequest | undefined = actorUserId && (inferIntent || (latestRequest && (researchTargets?.length || template)))
      ? { visualAssets: (await reusableVisualCatalog(tx,w)).map(({files,qa,...asset})=>asset), creativeSkills: [...await creativeSkillCandidates(tx,w,runtime.id), ...await motionSkillCandidates(tx,w,runtime)], urls: (researchTargets || []).map(target => target.url),
          briefUrls: githubResearchTargets([String((revision.brief as { objective?: string }).objective ?? ''), String((revision.brief as { topic?: string }).topic ?? ''), message.content,
            ...history.filter(entry => entry.role === 'user').map(entry => entry.content)]).map(target => target.url), actorUserId, directionSkill: { id: videoDirectionSkill.id, version: videoDirectionSkill.version, sha256: videoDirectionSkill.sha256 },
        feedbackFocus: creativeFeedbackFocus(await readCreativeFeedbackProfile(tx, w, /\p{Script=Han}/u.test(message.content) ? 'zh' : 'en')), ...(websiteReady && websiteUrls.length ? { websiteUrls, websiteSkill: { id: websiteResearchSkill.id, version: websiteResearchSkill.version, sha256: websiteResearchSkill.sha256 } } : {}),
        ...(inferIntent ? { inferIntent, chinese: /\p{Script=Han}/u.test(message.content) } : {}),
        ...(!template && await findRemotionRuntime(tx, w) ? { templates: remotionDraftTemplateCandidates } : {}),
        ...(template ? { template: { id: template.id, name: template.name,
          ...('version' in template ? { version: template.version } : {}), executable: Boolean(readRemotionTemplate(template.id)) } } : {}) }
      : undefined;
    // Approval creates a new revision. The current render pins the draft it used;
    // continue from that draft rather than losing it at the revision boundary.
    const currentDraftProduction = inferIntent && project.headRevisionId ? await tx.agentTask.findFirst({
      where: { workspaceId: w, projectId: p, conversationId: conversation.id, projectRevisionId: project.headRevisionId,
        kind: 'render', input: { path: ['remotionProduction'], not: Prisma.AnyNull } },
      orderBy: { createdAt: 'desc' }, select: { id: true, status: true, input: true, result: true }
    }) : undefined;
    const currentProduction = currentDraftProduction?.status === 'completed' ? currentDraftProduction : undefined;
    const productionResult = (currentProduction?.result && typeof currentProduction.result === 'object' && !Array.isArray(currentProduction.result))
      ? currentProduction.result as Record<string, unknown>
      : undefined;
    const currentVideoProductionContext = currentProduction ? {
      taskId: currentProduction.id,
      projectMediaPins: (currentProduction.input as { projectMediaPins?: unknown }).projectMediaPins ?? [],
      canRevoice: true,
      ...(productionResult?.voice ? { voice: productionResult.voice } : {}),
      ...(typeof productionResult?.audioDuration === 'number' ? { audioDuration: productionResult.audioDuration } : {}),
      ...(typeof productionResult?.sceneCount === 'number' ? { sceneCount: productionResult.sceneCount } : {}),
      ...(typeof productionResult?.quality === 'string' ? { quality: productionResult.quality } : {}),
      ...(productionResult?.temporalQa ? { temporalQa: productionResult.temporalQa } : {}),
      ...(productionResult?.editorialReview ? { editorialReview: productionResult.editorialReview } : {})
    } : undefined;
    const productionDraftId = (currentDraftProduction?.input as { remotionDraftTaskId?: string } | undefined)?.remotionDraftTaskId;
    const recentDraft = inferIntent && await tx.agentTask.findFirst({ where: { workspaceId: w, projectId: p, conversationId: conversation.id,
      kind: 'project_copilot', status: 'completed', AND: [
        { OR: [{ input: { path: ['baseRevisionId'], equals: revision.id } }, ...(productionDraftId ? [{ id: productionDraftId }] : [])] },
        { result: { path: ['videoDraft'], not: Prisma.AnyNull } }
      ] }, orderBy: { createdAt: 'desc' }, select: { result: true } });
    const priorVideo = copilotResultSchema.safeParse(recentDraft ? recentDraft.result : undefined);
    const currentVideoDraft = priorVideo.success && priorVideo.data.videoDraft ? priorVideo.data.videoDraft : undefined;
    const currentVideoResearch = currentVideoDraft && priorVideo.success ? priorVideo.data.research : undefined;
    if (context.creationLibrary.projectMedia.length && (!Array.isArray(runtime.capabilities) || !runtime.capabilities.includes(projectMediaCapability))) throw new ConflictException('执行服务需要更新后才能读取项目图片。');
    const activeEvolutionRules = await tx.workspaceEvolutionRule.findMany({
      where: { workspaceId: w, status: 'active' },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: { id: true, category: true, scope: true, title: true, instruction: true }
    });
    if (activeEvolutionRules.length > 0) {
      await tx.workspaceEvolutionRule.updateMany({
        where: { id: { in: activeEvolutionRules.map((rule) => rule.id) } },
        data: { appliedCount: { increment: 1 } }
      });
    }
    const searchConfig = await readWorkspaceSearchSettings(tx, w);
    const webResearch = searchConfig.enabled && searchConfig.apiKey
      ? {
          provider: searchConfig.provider,
          baseUrl: searchConfig.baseUrl,
          apiKey: searchConfig.apiKey,
          depth: searchConfig.depth,
          extractTopN: searchConfig.extractTopN
        }
      : undefined;
    const task=await tx.agentTask.create({data:{workspaceId:w,projectId:p,conversationId:conversation.id,kind:'project_copilot',
      input:json({targetRuntimeId:runtime.id,baseRevisionId:revision.id,messageId:message.id,
        prompt:withCreationToolsGuidance((review?`Feedback on the current project video preview ${review.filename}. Use currentVideoDraft and currentVideoProduction to advance directly: if the user asks to rewrite the script, topic angle, or style, return videoIntent {"action":"revise","scope":"narration"|"style"|"both"}; if the user asks to fix visuals/shots while keeping approved narration, return videoIntent {"action":"revise_visual"}; if the user supplies a Voice ID to change the voice, return videoIntent {"action":"revoice_video",...}. Do not claim to have viewed pixels directly unless citing editorialReview/temporalQa.\n\n${message.content}`
          : voiceReview?`Feedback on the separately generated narration ${voiceReview.filename}. Help plan the requested edits. Do not claim to have listened to or modified the audio.\n\n${message.content}`:message.content)),
        projectMediaPins: pinProjectMedia(context.creationLibrary.projectMedia),
        ...(activeEvolutionRules.length > 0 ? { evolutionRules: activeEvolutionRules } : {}),
        ...(webResearch ? { webResearch } : {}),
        context: { ...context, currentVideoDraft, currentVideoResearch,
          ...(activeEvolutionRules.length > 0 ? { workspaceEvolutionRules: activeEvolutionRules } : {}),
          ...(currentVideoProductionContext ? { currentVideoProduction: currentVideoProductionContext } : {}) },
        ...copilotCliInput(runtime),
        ...(projectVideoResearch && !voiceReview ? { projectVideoResearch } : {}),
        ...(attachmentDescriptors.length?{attachments:attachmentDescriptors}:{})})}});
    if(attachmentIds.length){const linked=await tx.asset.updateMany({where:{id:{in:attachmentIds},workspaceId:w,agentTaskId:null},data:{agentTaskId:task.id,projectId:p}});if(linked.count!==attachmentIds.length)throw new ConflictException('An attachment was linked by another task.');}
    return {messageId:message.id,conversationId:conversation.id,taskId:task.id};
  }

  async approveVoicePreview(userId: string, w: string, p: string, versionId: string, key: string) {
    return this.command(userId, w, `conversation.voice_approve:${p}`, key, { versionId }, async tx => {
      const { conversation, metadata } = await this.lockConversationBranch(tx, w, p);
      const scope = await conversationHistoryScope(tx, w, p, conversation);
      const messages = await tx.agentConversationMessage.findMany({ where: scope, orderBy: conversationMessageOrder, take: 100 });
      const target = messages.find(message => message.role === 'assistant'
        && (message.metadata as { voicePreview?: { versionId?: string } } | null)?.voicePreview?.versionId === versionId);
      if (!target) throw new NotFoundException('当前对话中找不到这版配音。');
      const status = conversationVoiceReviews(messages, metadata?.conversationVideoVersionId).get(target.id);
      if (status === 'approved') return { versionId, decision: 'approved' };
      if (status !== 'pending') throw new ConflictException('这版配音已有后续反馈或新版本，请审阅新生成的配音。');
      const sample = typeof metadata?.conversationVideoVersionId === 'string' && await tx.fileReference.findFirst({ where: {
        workspaceId: w, projectId: p, versionId: metadata.conversationVideoVersionId, role: 'library_upload',
        file: { originProjectId: p, state: 'active' }, version: { contentType: 'video/mp4', storageObject: { state: 'committed' } }
      }, select: { id: true } });
      if (!sample) throw new ConflictException('当前样片已不可用，请重新选择样片后生成配音。');
      const ref = await tx.fileReference.findFirst({ where: { workspaceId: w, projectId: p, versionId,
        role: 'library_upload', file: { originProjectId: p, state: 'active' },
        version: { contentType: 'audio/mpeg', storageObject: { state: 'committed' } } }, select: { id: true } });
      if (!ref) throw new NotFoundException('这版配音文件已不可用。');
      const review = { decision: 'approved', actorUserId: userId, reviewedAt: new Date().toISOString() };
      await tx.agentConversationMessage.update({ where: { id: target.id },
        data: { metadata: { ...(target.metadata as Prisma.InputJsonObject), voiceReview: review } } });
      await tx.agentConversationMessage.create({ data: { workspaceId: w, conversationId: conversation.id, role: 'user',
        content: '确认配音', metadata: { interaction: true, actorUserId: userId, voiceVersionId: versionId } } });
      await tx.auditEvent.create({ data: { workspaceId: w, actorUserId: userId, action: 'creator_project.voice_approved',
        entityType: 'FileVersion', entityId: versionId, metadata: { projectId: p, conversationId: conversation.id, messageId: target.id, ...review } } });
      return { versionId, decision: 'approved' };
    });
  }

  async alignVoiceVideo(userId: string, w: string, p: string, versionId: string, key: string) {
    return this.command(userId, w, `conversation.voice_align:${p}`, key, { versionId },
      tx => queueConversationAlignment(tx, userId, w, p, versionId));
  }

  async prepareVideoRelease(userId: string, w: string, p: string, versionId: string, key: string, testOnly = false, platforms?: ChannelPlatform[]) {
    return this.command(userId, w, `conversation.video_release:${p}`, key, { versionId, ...(testOnly ? { testOnly } : {}), ...(platforms?.length ? { platforms } : {}) },
      tx => prepareConversationRelease(tx, userId, w, p, versionId, testOnly, platforms));
  }

  async updateReleaseItem(userId: string, w: string, p: string, packageId: string, input: { platform: ChannelPlatform; title: string; body: string }, key: string) {
    return this.command(userId, w, `conversation.release_item:${p}:${packageId}:${input.platform}`, key, input,
      tx => updateConversationReleaseItem(tx, userId, w, p, packageId, input));
  }

  async sampleVoicePreviews(userId: string, workspaceId: string, projectId: string, sampleVersionId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const target = await this.db.fileReference.findFirst({ where: { workspaceId, projectId, versionId: sampleVersionId,
      role: 'library_upload', file: { originProjectId: projectId, state: 'active' },
      version: { contentType: 'video/mp4', storageObject: { state: 'committed' } } }, select: { id: true } });
    if (!target) throw new NotFoundException('Sample version not found.');
    return { sampleVersionId, previews: await this.readSampleVoicePreviews(this.db, workspaceId, projectId, sampleVersionId) };
  }

  private async readSampleVoicePreviews(tx: Tx, workspaceId: string, projectId: string, sampleVersionId: string) {
    const previews = await tx.fileReference.findMany({
      where: { workspaceId, projectId, role: 'library_upload', file: { originProjectId: projectId, state: 'active' },
        version: { contentType: 'audio/mpeg', provenance: { path: ['sampleVersionId'], equals: sampleVersionId }, OR: [
          { provenance: { path: ['importKind'], equals: 'narration_preview' } },
          { provenance: { path: ['importKind'], equals: 'narration_full' } }
        ] } },
      orderBy: { createdAt: 'desc' }, take: 4,
      select: { version: { select: { id: true, provenance: true } } }
    });
    return previews.map(({ version }) => {
      const { provider, model, voiceId, voiceName, languageCode, outputFormat, voiceSettings, importKind } = version.provenance as Prisma.JsonObject;
      return { previewVersionId: version.id, provider, model, voiceId, voiceName, languageCode, outputFormat, voiceSettings, importKind };
    });
  }

  async applyCopilot(userId:string,w:string,p:string,taskId:string,key:string,expectedGeneration:number) {
    await this.access.requireRole(userId,w,[...editors]);
    const task=await this.db.agentTask.findFirst({where:{id:taskId,workspaceId:w,projectId:p,kind:'project_copilot',status:'completed'}});
    if(!task)throw new NotFoundException('Copilot result not found.');
    const result=copilotResultSchema.safeParse(task.result);
    const library = result.success ? result.data.guidance?.plan?.library : undefined;
    const catalog = (task.input as {context?: {creationLibrary?: Awaited<ReturnType<typeof creationLibrary>>}}).context?.creationLibrary;
    const isProjectImage = (id: string) => Boolean(catalog?.projectMedia?.some(asset => asset.versionId === id));
    const isWorkspaceImage = (id: string) => Boolean(catalog?.media.some(asset => asset.versionId === id));
    if (library && (!catalog?.templates.some(template => template.id === library.templateId && template.executable) ||
      library.imageVersionIds.some(id => !isWorkspaceImage(id) && (!library.graphic || !isProjectImage(id))) ||
      library.graphic?.pages.some(({ visual }) => visual.kind === 'reuse' && !isProjectImage(visual.versionId) && !isWorkspaceImage(visual.versionId)))) {
      throw new ConflictException('The suggested assets or template were not available to this Copilot task. Ask AI to refresh the plan.');
    }
    const revision=await this.db.projectRevision.findFirst({where:{id:(task.input as {baseRevisionId:string}).baseRevisionId,projectId:p,workspaceId:w}});
    if(!result.success||(!result.data.changes&&!result.data.guidance?.plan?.library)||!revision)throw new ConflictException('This reply has no applicable Brief proposal.');
    const preset = library ? creationPresetSchema.parse(library.templateId) : undefined;
    const brief = { ...(revision.brief as CreatorRevision['brief']), ...result.data.changes,
      ...(preset ? { creationPreset: preset, format: creationPresets[preset].format } : {}) };
    if(!result.data.guidance?.plan?.library&&canonicalDigest(brief)===canonicalDigest(revision.brief))throw new ConflictException('The proposal has no changes.');
    const selection = library?.graphic ? { ...library, imageVersionIds: [...new Set(library.graphic.pages.flatMap(({ visual }) =>
      visual.kind === 'reuse' && !isProjectImage(visual.versionId) ? [visual.versionId] : []))] } : library;
    return this.save(userId,w,p,key,creatorRevisionSchema.parse({expectedGeneration,baseRevisionId:revision.id,brief,
      sourceIds:revision.sourceIds,reason:'User applied Copilot proposal from task '+task.id}), selection);
  }

  async context(userId: string, workspaceId: string, projectId: string) {
    await this.access.requireMembership(userId, workspaceId);
    const project = await this.db.contentProject.findFirst({ where: { id: projectId, workspaceId }, include: { headRevision: true, confirmedRevision: true, sourceSnapshots: true, revisions: { orderBy: { ordinal: 'desc' } } } });
    if (!project || !project.headRevisionId) throw new NotFoundException('Creator project not found.');
    const checks=await this.db.agentTask.findMany({where:{projectId,workspaceId,kind:'prepared_project_check'},orderBy:{createdAt:'desc'},take:20});
    const tasks=await this.db.agentTask.findMany({where:{projectId,workspaceId,kind:{notIn:['prepared_project_check','project_copilot']}},orderBy:{createdAt:'desc'},include:{events:{orderBy:{createdAt:'desc'},take:10},runs:true},take:20});
    const report=(c:typeof checks[number])=>(c.result as {preparation?:{ready:boolean;issues:{code:string;message:string}[]}}|null)?.preparation;
    const fresh=(c:typeof checks[number])=>!!c.completedAt&&Date.now()-c.completedAt.getTime()<=preparationCheckLifetimeMs;
    const preparations=checks.filter(c=>c.status==='completed'&&report(c)?.ready&&fresh(c)).map(c=>({id:c.id,runtimeId:c.runtimeId,checkedAt:c.completedAt,displayName:'Runtime 已检查的授权工程'}));
    const previousNative=tasks.find(t=>t.status==='completed'&&(t.input as {nativeProduction?:unknown}).nativeProduction);
    const previousNativeRevision=project.revisions.find(revision=>revision.id===previousNative?.projectRevisionId);
    const nativeBriefImpact=project.headRevision&&previousNativeRevision&&previousNativeRevision.id!==project.headRevision.id
      ? {...compareBriefRevisions(previousNativeRevision,project.headRevision),taskId:previousNative!.id}
      : null;
    const taskRevisionId=(task:typeof tasks[number])=>task.projectRevisionId??((task.input as {source?:string;projectRevisionId?:string}).source==='operator_final_import'?(task.input as {projectRevisionId?:string}).projectRevisionId:null);
    const currentTask=tasks.find(t=>taskRevisionId(t)===project.confirmedRevisionId);
    const files=await creatorFiles(this.db,workspaceId,projectId);
    const final=files.find(f=>{
      const provenance=f.version.provenance as {kind?:string;importKind?:string;operatorImportTaskId?:string;origin?:string}|null;
      const isToolLibraryFinal=provenance?.origin==='tool_library';
      const producingTaskId=f.version.taskId??(provenance?.kind==='user_upload'&&provenance.importKind==='operator_final_import'?provenance.operatorImportTaskId:null);
      return f.role==='final_video'&&f.version.id===f.headVersionId&&f.version.projectRevisionId===project.confirmedRevisionId&&(isToolLibraryFinal||producingTaskId===currentTask?.id);
    });
    const exactApproved=final?.version.decisions[0]?.action==='approve';
    const hasCompletedFinal=Boolean(final&&(final.version.provenance as {origin?:string}|null)?.origin==='tool_library');
    const phase=project.headRevisionId!==project.confirmedRevisionId?'brief_pending':(currentTask?(currentTask.status==='completed'?(exactApproved?'release_preparation':'reviewing'):'producing'):(hasCompletedFinal?(exactApproved?'release_preparation':'reviewing'):'planning'));
    const referenceExtraction = await this.db.referenceExtraction.findFirst({where:{workspaceId,projectId},orderBy:{createdAt:'desc'},select:{id:true,status:true}});
    return { contractVersion: creatorContractVersion, referenceExtraction, project, files, productionMaterials:await listProductionMaterials(this.db,workspaceId,projectId), preparations, nativeBriefImpact, tasks:tasks.map(t=>({id:t.id,kind:t.kind,status:t.status,inputDigest:t.inputDigest,projectRevisionId:t.projectRevisionId,preparationTaskId:(t.input as {preparation?:{checkTaskId?:string}}).preparation?.checkTaskId??null,capabilityGrantId:t.capabilityGrantId,retryOfTaskId:t.retryOfTaskId,rootTaskId:t.rootTaskId,runs:t.runs.map(r=>({id:r.id,status:r.status})),events:t.events.map(e=>({id:e.id,level:e.level,message:e.message.replace(/\/(?:Users|private|var|tmp|home|opt)\/[^\s"']+/g,'[本机路径]')}))})), phase, viewDigest: await creatorViewDigest(this.db,project) };
  }

  async intake(userId: string, workspaceId: string, key: string, input: CreatorIntake) {
    const resolvedSlug = input.creationTemplateSlug
      ?? (!input.sources.length && !input.mixedSourcePrompt && !input.briefDraft.creationPreset
        && !/https?:\/\/github\.com\/[^/\s]+\/[^/\s]+/i.test(input.briefDraft.objective)
        && requiresGitHubRoundupSources(input.briefDraft) ? 'github-trending-weekly' : undefined);
    let creationTemplate: CreationTemplateRecord | null = null;
    let trendingSources: Awaited<ReturnType<GithubTrendingService['roundup']>> | undefined;
    return this.command(userId, workspaceId, 'project.intake', key, input, async tx => {
      const remotion = input.remotionTemplate && readRemotionTemplate(input.remotionTemplate.id, input.remotionTemplate.version);
      if (input.remotionTemplate && !remotion) throw new ConflictException('所选 Remotion 模板版本已不可用，请从资产库重新选择。');
      const mixed = input.mixedSourcePrompt !== undefined;
      if (mixed && (!isInteractiveShowcase(input.mixedSourcePrompt!) || input.sources.length)) {
        throw new BadRequestException('当前混合来源模板要求五个已支持的公开演示。');
      }
      const sourceIds = [...new Set(input.sources.map(s => s.inspirationItemId))];
      if (mixed) {
        Object.assign(input.briefDraft, {
          topic: '五个交互工具精选', audience: '',
          objective: input.mixedSourcePrompt!.split(/https?:\/\//i, 1)[0].trim(), coreArgument: '',
          format: 'video', language: 'zh-CN', outline: interactiveShowcase.map(source => source.name),
          constraints: ['内部待审', '逐镜头保留来源'], openQuestions: []
        });
        delete input.briefDraft.creationPreset;
      }
      const inspirations = await tx.inspirationItem.findMany({ where: { id: { in: sourceIds }, workspaceId, archivedAt:null } });
      if (inspirations.length !== sourceIds.length) throw new NotFoundException('SOURCE_UNAVAILABLE');
      for (const source of input.sources) {
        const record = inspirations.find(i => i.id === source.inspirationItemId)!;
        if (source.expectedUpdatedAt && record.updatedAt.toISOString() !== source.expectedUpdatedAt) throw new ConflictException('SOURCE_UNAVAILABLE: source changed.');
      }
      const templateConstraints = creationTemplate ? [
        `创作模板：${creationTemplate.name}`,
        `体裁：${creationTemplate.direction.genre}${creationTemplate.direction.narrationCombination ? `（${creationTemplate.direction.narrationCombination}）` : ''}`,
        `口播密度与口吻：${creationTemplate.direction.narrationDensity} / ${creationTemplate.direction.narrationTone}`,
        ...(creationTemplate.direction.targetSeconds ? [`目标时长：约 ${creationTemplate.direction.targetSeconds} 秒`] : []),
        `画幅与模式：${creationTemplate.production.aspect} · ${creationTemplate.production.mode === 'open' ? '开放模式' : '受限模式'}`,
        ...(creationTemplate.production.styleId ? [`推荐样式：${creationTemplate.production.styleId}`] : []),
        ...(creationTemplate.production.bgmId ? [`推荐配乐：${creationTemplate.production.bgmId}`] : []),
        ...(creationTemplate.direction.instructions ? [`模板规则：${creationTemplate.direction.instructions}`] : []),
      ] : [];
      const brief = creationTemplate ? {
        ...input.briefDraft,
        audience: input.briefDraft.audience || creationTemplate.direction.audience,
        angle: input.briefDraft.angle || creationTemplate.direction.angle,
        format: input.briefDraft.format || creationTemplate.format,
        platforms: input.briefDraft.platforms.length ? input.briefDraft.platforms : creationTemplate.production.platforms,
        constraints: [...new Set([...input.briefDraft.constraints, ...templateConstraints])],
      } : input.briefDraft;
      const topic = await tx.topic.create({ data: { workspaceId, title: brief.topic, angle: brief.coreArgument || brief.objective, sourceType: sourceIds.length ? 'multi_inspiration' : 'manual', targetPlatforms: brief.platforms, status: 'planning' } });
      const baseMetadata = {
        contractVersion: creatorContractVersion,
        source: sourceIds.length ? 'multi_inspiration' : 'manual',
        ...(creationTemplate ? { creationTemplate: { slug: creationTemplate.slug, name: creationTemplate.name, styleId: creationTemplate.production.styleId ?? null, aspect: creationTemplate.production.aspect, mode: creationTemplate.production.mode, bgmId: creationTemplate.production.bgmId ?? null } } : {}),
      };
      const project = await tx.contentProject.create({ data: { workspaceId, topicId: topic.id, title: mixed ? input.briefDraft.topic : input.projectName ?? input.briefDraft.topic, currentStage: 'brief', generation: 1, stageMetadata: baseMetadata } });
      const snapshots = [];
      for (const id of sourceIds) {
        const record = inspirations.find(i => i.id === id)!;
        const snapshot = { inspirationItemId: id, title: record.title, content: record.content, url: record.sourceUrl, platform: record.platform,
          authorName: record.authorName, hook: record.hook, category: record.category, topic: record.topic, tags: record.tags,
          capturedAt: record.capturedAt.toISOString(), metricsSnapshot: record.metricsSnapshot, retrievalMethod: record.sourceType,
          observedUpdatedAt: record.updatedAt.toISOString() };
        snapshots.push(await tx.projectSource.create({ data: { workspaceId, projectId: project.id, inspirationItemId: id, snapshot: json(snapshot), snapshotDigest: canonicalDigest(snapshot), createdById: userId } }));
      }
      if (mixed) for (const source of interactiveShowcase) {
        const snapshot = { title: source.name, url: source.url, retrievalMethod: 'curated_official_source' };
        snapshots.push(await tx.projectSource.create({ data: {
          workspaceId, projectId: project.id, snapshot, snapshotDigest: canonicalDigest(snapshot), createdById: userId
        } }));
      }
      if (trendingSources) for (const entry of trendingSources.entries.slice(0, creationTemplate?.source.pickTop ?? 5)) {
        const snapshot = { ...entry, capturedAt: trendingSources.capturedAt, chartUrl: trendingSources.url, retrievalMethod: 'github_trending' };
        snapshots.push(await tx.projectSource.create({ data: {
          workspaceId, projectId: project.id, snapshot, snapshotDigest: canonicalDigest(snapshot), createdById: userId
        } }));
      } else if (creationTemplate?.source.kind === 'url' && creationTemplate.source.url && !sourceIds.length) {
        const snapshot = { title: creationTemplate.name, url: creationTemplate.source.url, content: creationTemplate.summary, capturedAt: new Date().toISOString(), retrievalMethod: 'template_url' };
        snapshots.push(await tx.projectSource.create({ data: {
          workspaceId, projectId: project.id, snapshot, snapshotDigest: canonicalDigest(snapshot), createdById: userId
        } }));
      }
      const preset = brief.creationPreset;
      const initialSelection = remotion ? remotionProjectSelection(remotion)
        : preset && nativeProductionMode(preset) ? await pinNativeLibrary(tx, workspaceId, {
          templateId: preset, imageVersionIds: [], missingMaterials: []
        }) : null;
      const revision = await writeProjectRevision(tx, userId, project.id, workspaceId, 1, null, brief, snapshots.map(s => s.id), snapshots.map(s => s.snapshotDigest), 'Initial creation brief', initialSelection);
      let analysis: {status:'not_requested'|'queued'|'unavailable';conversationId?:string;taskId?:string} = {status:'not_requested'};
      let primaryConversationId: string | undefined;
      if (mixed) {
        const profile = await tx.agentProfile.findFirst({ where: { workspaceId, status: { not: 'archived' } }, orderBy: { createdAt: 'asc' } })
          ?? await tx.agentProfile.create({ data: { workspaceId, name: '创作流程', role: 'project_copilot', roleTags: [], description: '原生创作流程', persona: '', skills: '', skillTags: [], providerLabel: 'MaxSocial', model: 'workflow', expectedOutput: '待审成片', status: 'unconfigured' } });
        const conversation = await tx.agentConversation.create({ data: { workspaceId, projectId: project.id, agentId: profile.id, title: project.title } });
        primaryConversationId = conversation.id;
        const prompt = input.mixedSourcePrompt!;
        const message = await tx.agentConversationMessage.create({ data: { workspaceId, conversationId: conversation.id, role: 'user', content: prompt } });
        const runtime = await this.copilotRuntime(tx, workspaceId);
        if (runtime) {
          const request = mixedSourceRoutingRequest(prompt, snapshots.map(source => source.snapshot), Boolean(await findMixedSourceRuntime(tx, workspaceId)));
          const task = await tx.agentTask.create({ data: { workspaceId, projectId: project.id, conversationId: conversation.id, kind: 'project_copilot',
            input: json({ ...request, targetRuntimeId: runtime.id, baseRevisionId: revision.id, messageId: message.id,
              mixedSourceRouting: { actorUserId: userId, productionRequested: allowsMixedSourceProduction(prompt), editorialDigest: mixedSourceEditorialDigest },
              ...copilotCliInput(runtime) }) } });
          analysis = { status: 'queued', conversationId: conversation.id, taskId: task.id };
        } else {
          await tx.agentConversationMessage.create({ data: { workspaceId, conversationId: conversation.id, role: 'assistant',
            content: '本机 AI Runtime 未连接。已保留五个来源，尚未分析或制作。' } });
          analysis = { status: 'unavailable', conversationId: conversation.id };
        }
      } else if (input.startConversation) {
        const chinese = input.briefDraft.language.toLowerCase().startsWith('zh');
        const profile = await tx.agentProfile.findFirst({where:{workspaceId,status:{not:'archived'}},orderBy:{createdAt:'asc'}});
        const agentId = profile?.id ?? (await tx.agentProfile.create({data:{workspaceId,name:'Project Copilot',role:'project_copilot',roleTags:[],
          description:'Project-scoped collaboration',persona:'',skills:'',skillTags:[],providerLabel:'Not configured',model:'unconfigured',
          expectedOutput:'Structured project suggestions',status:'unconfigured'}})).id;
        const conversation = await tx.agentConversation.create({data:{workspaceId,projectId:project.id,agentId,title:project.title,
          metadata:{contractVersion:creatorContractVersion,origin:'inspiration_intake'}}});
        primaryConversationId = conversation.id;
        const runtime = await this.copilotRuntime(tx,workspaceId);
        if (runtime) {
          const prompt = chinese
            ? '先分析全部灵感来源，但只聚焦会改变创作方向的核心事实。给出简短建议，并提出 2-5 条需要我逐项判断的陈述；这一轮不要展开完整创作计划。'
            : 'Analyze every inspiration source, focusing only on the few facts that could change the creative direction. Give concise advice and 2-5 statements for me to judge individually. Do not expand into a full creation plan in this first round.';
          const message = await tx.agentConversationMessage.create({data:{workspaceId,conversationId:conversation.id,role:'user',content:prompt,
            metadata:{actorUserId:userId,baseRevisionId:revision.id,respond:true,automated:true,kind:'intake_analysis'}}});
          const context = {creationLibrary:await this.copilotLibrary(tx,workspaceId,input.briefDraft,project.id),creationTools:await readCreationToolsForCopilot(tx,workspaceId),stage:'brief',brief:input.briefDraft,skillSelection:revision.skillSelection,
            sources:snapshots.map(source=>{const data=source.snapshot as Record<string,unknown>;return {title:data.title,url:data.url,
              ...(typeof data.githubRank === 'number' ? { rank: data.githubRank } : {}),
              ...(typeof data.totalStars === 'number' ? { totalStars: data.totalStars } : {}),
              ...(typeof data.starsPeriod === 'number' ? { starsPeriod: data.starsPeriod } : {}),
              ...(typeof data.capturedAt === 'string' ? { capturedAt: data.capturedAt } : {}),
              ...(typeof data.chartUrl === 'string' ? { chartUrl: data.chartUrl } : {}),
              ...(typeof data.retrievalMethod === 'string' ? { retrievalMethod: data.retrievalMethod } : {}),
              platform:data.platform,authorName:data.authorName,tags:data.tags,excerpt:String(data.content??'').slice(0,1200)};}),history:[]};
          const task = await tx.agentTask.create({data:{workspaceId,projectId:project.id,conversationId:conversation.id,kind:'project_copilot',
            input:json({targetRuntimeId:runtime.id,baseRevisionId:revision.id,messageId:message.id,prompt:withCreationToolsGuidance(prompt),context,
              ...copilotCliInput(runtime)})}});
          analysis = {status:'queued',conversationId:conversation.id,taskId:task.id};
        } else {
          const sourceLabel = chinese ? `${snapshots.length} 条灵感素材` : `${snapshots.length} inspiration source${snapshots.length===1?'':'s'}`;
          await tx.agentConversationMessage.create({data:{workspaceId,conversationId:conversation.id,role:'assistant',
            content:chinese
              ? `已带入 ${sourceLabel}，并按来源生成了初始项目配置。当前没有连接可用的 AI Runtime，因此尚未执行模型分析；你可以先审阅 Brief，或连接 Runtime 后在这里继续让我分析。`
              : `I carried ${sourceLabel} into the project and generated a source-derived starter configuration. No AI Runtime is connected, so model analysis has not run yet. Review the Brief now, or connect a Runtime and continue the analysis here.`,
            metadata:{automated:true,kind:'intake_analysis_unavailable'}}});
          analysis = {status:'unavailable',conversationId:conversation.id};
        }
      }
      await tx.contentProject.update({ where: { id: project.id }, data: { headRevisionId: revision.id,
        stageMetadata:{...baseMetadata,...(primaryConversationId?{primaryConversationId,intakeAnalysisStatus:analysis.status}:{})} } });
      await this.audit(tx, userId, workspaceId, project.id, 'creator_project.intake', { revisionId: revision.id, sourceCount: snapshots.length, analysisStatus:analysis.status });
      return { projectId: project.id, topicId: topic.id, revisionId: revision.id, generation: 1,
        sourceIds: snapshots.map(s => s.id), analysis };
    }, resolvedSlug ? async () => {
      creationTemplate = await this.creationTemplates.getBySlug(workspaceId, resolvedSlug);
      if (input.creationTemplateSlug && !creationTemplate) throw new NotFoundException('所选创作模板不存在或已删除。');
      if (creationTemplate?.source.kind === 'github_trending' && !input.sources.length) {
        const period = /日榜|今日|今天|daily/i.test(input.briefDraft.objective)
          ? 'daily'
          : (creationTemplate.source.period ?? 'weekly');
        trendingSources = await this.githubTrending.roundup(period).catch(() => undefined);
      }
    } : undefined);
  }

  async save(userId: string, workspaceId: string, projectId: string, key: string, input: CreatorRevision, library?: { templateId: string; imageVersionIds: string[]; missingMaterials: string[]; graphic?: GraphicPost }) {
    return this.command(userId, workspaceId, `project.revision:${projectId}`, key, library ? {input,library} : input, async tx => {
      const lock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, generation: input.expectedGeneration, headRevisionId: input.baseRevisionId, status: { not: 'archived' } }, data: { generation: { increment: 1 } } });
      if (!lock.count) throw new ConflictException('CONTEXT_CONFLICT: project changed or is unavailable.');
      const parent = await tx.projectRevision.findFirst({ where: { id: input.baseRevisionId, projectId, workspaceId } });
      if (!parent) throw new NotFoundException('Revision not found.');
      const savedPreset = (parent.brief as CreatorRevision['brief']).creationPreset;
      const selectedPreset = input.brief.creationPreset;
      const choosingInitialTemplate = !savedPreset && !parent.skillSelection && library?.templateId === selectedPreset && nativeProductionMode(selectedPreset);
      if (savedPreset !== selectedPreset && !choosingInitialTemplate) throw new ConflictException('Creation template is fixed for this project.');
      if (input.skillSelection && savedPreset) {
        throw new ConflictException('Selected skill is incompatible with the creation workflow.');
      }
      const ids = [...new Set(input.sourceIds)];
      const sources = await tx.projectSource.findMany({ where: { projectId, workspaceId, id: { in: ids } } });
      if (sources.length !== ids.length) throw new NotFoundException('SOURCE_UNAVAILABLE');
      if (library) {
        if (library.templateId !== selectedPreset) throw new ConflictException('AI selected an incompatible template.');
        const refs = await tx.fileReference.findMany({ where: { ...reusableMediaScope(workspaceId),
          versionId: { in: library.imageVersionIds }, version: { contentType: { in: ['image/png','image/jpeg'] },
            storageObject: { state: 'committed' } } }, distinct: ['versionId'] });
        if (refs.length !== library.imageVersionIds.length) throw new ConflictException('A selected reusable image is no longer available.');
        for (const ref of refs) {
          await tx.fileReference.upsert({
            where: { projectId_versionId_role: { projectId, versionId: ref.versionId, role: 'library_shared' } },
            create: { workspaceId, projectId, fileId: ref.fileId, versionId: ref.versionId, role: 'library_shared', ownerKey: 'project:'+projectId },
            update: {}
          });
        }
      }
      const previousSelection = parent.skillSelection as Prisma.InputJsonObject | null;
      const selection = input.skillSelection ? await fixedSkillSelection(tx, workspaceId)
        : library && previousSelection?.recipeId === nativeProductionRecipeId ? { ...previousSelection, ...library, graphic: library.graphic ?? null }
        : library ? await pinNativeLibrary(tx, workspaceId, library) : previousSelection?.graphic ? { ...previousSelection, graphic: null } : previousSelection;
      const revision = await writeProjectRevision(tx, userId, projectId, workspaceId, parent.ordinal + 1, parent.id, input.brief, ids, sources.map(s => s.snapshotDigest), input.reason, selection);
      await tx.contentProject.update({ where: { id: projectId }, data: { headRevisionId: revision.id } });
      await this.audit(tx, userId, workspaceId, projectId, 'creator_project.revision_saved', { revisionId: revision.id, parentRevisionId: parent.id });
      return { revisionId: revision.id, generation: input.expectedGeneration + 1, contentDigest: revision.contentDigest };
    });
  }
  async selectGitHubSources(userId: string, workspaceId: string, projectId: string, key: string, input: {
    expectedGeneration: number; baseRevisionId: string; repositories: Array<{ url: string; note: string }>;
  }) {
    return this.command(userId, workspaceId, `project.github_sources:${projectId}`, key, input, async tx => {
      const lock = await tx.contentProject.updateMany({
        where: { id: projectId, workspaceId, generation: input.expectedGeneration, headRevisionId: input.baseRevisionId, status: { not: 'archived' } },
        data: { generation: { increment: 1 } },
      });
      if (!lock.count) throw new ConflictException('CONTEXT_CONFLICT');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId } });
      const parent = await tx.projectRevision.findFirstOrThrow({ where: { id: input.baseRevisionId, workspaceId, projectId } });
      const sources = await tx.projectSource.findMany({ where: { workspaceId, projectId, id: { in: parent.sourceIds as string[] } } });
      const retained = sources.filter(source => typeof (source.snapshot as { githubRank?: unknown }).githubRank !== 'number');
      const now = new Date();
      const selected = await Promise.all(input.repositories.map(({ url, note }, index) => {
        const snapshot = {
          url, title: url.slice('https://github.com/'.length), content: note,
          githubRank: index + 1, capturedAt: now.toISOString(),
        };
        return tx.projectSource.create({ data: { workspaceId, projectId, snapshot, snapshotDigest: canonicalDigest(snapshot), createdById: userId } });
      }));
      const attached = [...retained, ...selected];
      const revision = await writeProjectRevision(tx, userId, projectId, workspaceId, parent.ordinal + 1, parent.id,
        parent.brief as CreatorRevision['brief'], attached.map(source => source.id), attached.map(source => source.snapshotDigest),
        'Selected GitHub repositories', parent.skillSelection as Prisma.InputJsonValue | null);
      const confirmed = project.confirmedRevisionId === parent.id;
      if (confirmed) await tx.projectRevision.update({ where: { id: revision.id }, data: { confirmedAt: now, confirmedById: userId } });
      await tx.contentProject.update({ where: { id: projectId }, data: {
        headRevisionId: revision.id, ...(confirmed ? { confirmedRevisionId: revision.id } : {}),
      } });
      await this.audit(tx, userId, workspaceId, projectId, 'creator_project.github_sources_selected',
        { revisionId: revision.id, sourceIds: selected.map(source => source.id) });
      return { revisionId: revision.id };
    });
  }

  async confirm(userId: string, workspaceId: string, projectId: string, revisionId: string, key: string, input: CreatorConfirm) {
    return this.command(userId, workspaceId, `project.confirm:${projectId}:${revisionId}`, key, input, async tx => {
      const lock = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, generation: input.expectedGeneration, headRevisionId: revisionId, status: { not: 'archived' } }, data: { generation: { increment: 1 } } });
      if (!lock.count) throw new ConflictException('CONTEXT_CONFLICT');
      const revision = await tx.projectRevision.findFirst({ where: { id: revisionId, projectId, workspaceId } });
      if (!revision || revision.contentDigest !== input.expectedDigest) throw new ConflictException('REVISION_NOT_HEAD');
      if (mixedSourceApprovalDetails(revision.skillSelection)) throw new ConflictException('请在对话卡片确认口播稿和样式风格。');
      const brief = revision.brief as CreatorIntake['briefDraft'];
      if (!brief.objective || !brief.audience || !brief.coreArgument) throw new BadRequestException('Confirm objective, audience and core argument before production.');
      const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId } });
      const graphicTask = await queueGraphicProduction(tx, userId, workspaceId, projectId, brief.creationPreset, revision);
      if (!revision.confirmedAt) await tx.projectRevision.update({ where: { id: revision.id }, data: { confirmedAt: new Date(), confirmedById: userId } });
      await tx.contentProject.update({ where: { id: projectId }, data: { confirmedRevisionId: revision.id, brief: `${brief.objective}\n${brief.coreArgument}`.slice(0,4000), title: brief.topic, currentStage: graphicTask?.status === 'completed' ? 'reviewing' : graphicTask ? 'preview' : 'planning' } });
      if (!revision.confirmedAt) {
        const conversationId = (project.stageMetadata as { primaryConversationId?: string } | null)?.primaryConversationId;
        if (conversationId && await tx.agentConversation.findFirst({ where: { id: conversationId, workspaceId, projectId }, select: { id: true } })) {
          await tx.agentConversationMessage.create({ data: { workspaceId, conversationId, role: 'user', content: '确认制作方案',
            metadata: { interaction: true, actorUserId: userId, revisionId } } });
        }
      }
      await this.audit(tx, userId, workspaceId, projectId, 'creator_project.brief_confirmed', { revisionId, digest: revision.contentDigest, reason: input.reason });
      return { confirmedRevisionId: revisionId, generation: input.expectedGeneration + 1 };
    });
  }

  private audit(tx: Tx, userId: string, workspaceId: string, projectId: string, action: string, metadata: Prisma.InputJsonValue) {
    return tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action, entityType: 'ContentProject', entityId: projectId, metadata } });
  }
}
