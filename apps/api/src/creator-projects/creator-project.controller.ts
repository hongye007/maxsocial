import { PrismaService } from '../prisma.service.js';
import { createDraftAuditions, readDraftAuditions, retainPreviousVoice, selectDraftVoice } from './narration-voice.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { Body, Controller, Get, Headers, Inject, Param, Post, Query, Req } from '@nestjs/common';
import {z} from 'zod';
import type { Request } from 'express';
import { creatorIntakeSchema, creatorRevisionSchema, creatorConfirmSchema, creatorExecutionPlanSchema, creatorGrantSchema, nativeProductionInputSchema, publicGitHubRepository } from '@maxsocial/shared';
import { channelPlatformSchema, readRuntimeSkillMention } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { CreatorExecutionService } from './creator-execution.service.js';
import { CreatorVoicePreviewService, isFullNarrationRequest, isVoicePreviewRequest } from './creator-voice-preview.service.js';
import { mixedSourceScriptSchema } from './mixed-source-routing.js';
import { CreatorProjectService } from './creator-project.service.js';
import { createSeriesPlanSchema, seriesDedupSchema, SeriesPlanService } from './series-plan.service.js';
import { readCreativeFeedbackProfile } from './creative-feedback.js';
import { remotionApprovalSchema } from './remotion-approval-contract.js';
const conversationMessageSchema = z.object({
  content: z.string().trim().min(1).max(120000),
  clientMessageId: z.string().uuid(),
  respond: z.boolean().optional(),
  edit: z.object({ messageId: z.string().min(1).max(100), conversationId: z.string().min(1).max(100) }).strict().optional(),
  videoReviewVersionId: z.string().min(1).max(100).optional(),
  voiceReviewVersionId: z.string().min(1).max(100).optional(),
  attachmentIds: z.array(z.string().min(1)).max(3).optional(),
  eventKind: z.enum(['checklist_confirmed', 'material_search_result', 'material_choice', 'shots_batch_approved']).optional()
}).strict().refine(input => input.eventKind ? !input.respond && !input.attachmentIds?.length && !input.videoReviewVersionId && !input.voiceReviewVersionId
  : input.content.length <= (input.videoReviewVersionId || input.voiceReviewVersionId ? 2000 : 20000))
  .refine(input => !(input.videoReviewVersionId && input.voiceReviewVersionId))
  .refine(input => !input.edit || (input.respond && !input.eventKind && !input.videoReviewVersionId && !input.voiceReviewVersionId && !input.attachmentIds?.length));

const materialCandidate = z.object({ title: z.string().min(1).max(500),
  url: z.url({ protocol: /^https$/ }).max(2000), source: z.string().max(100).optional(),
  license: z.string().max(200).optional(), creator: z.string().max(200).optional() }).strict();
const githubSourcesSchema = z.object({
  expectedGeneration: z.number().int().nonnegative(),
  baseRevisionId: z.string().min(1),
  repositories: z.array(z.object({
    url: z.string().trim().max(200).transform(publicGitHubRepository).pipe(z.string()),
    note: z.string().trim().max(600),
  }).strict()).length(5).refine(items => new Set(items.map(item => item.url.toLowerCase())).size === items.length),
}).strict();
const materialNeed = z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/i), shot: z.string().min(1).max(100),
  type: z.enum(['photo','illustration','screenshot','screen_recording','motion','music','sound','voice','other']),
  description: z.string().min(1).max(300), method: z.enum(['search','create','user']),
  queries: z.array(z.string().regex(/^[a-z0-9][a-z0-9 -]{1,99}$/i)).max(3), draft: z.string().max(1000).optional() }).strict();
const workflowEventSchemas = {
  shots_batch_approved: z.object({ version: z.string().min(1).max(4000), count: z.number().int().positive() }).strict(),
  checklist_confirmed: z.object({
    version: z.string().min(1).max(4000),
    items: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/i).optional(), title: z.string().min(1), body: z.string().min(1) }).strict()).min(1).max(64),
    requestedMaterials: z.string().optional(),
    batchApprovedCount: z.number().int().positive().optional()
  }).strict(),
  material_search_result: z.object({
    requestId: z.string().min(1).max(100),
    query: z.string().regex(/^[a-z0-9][a-z0-9 -]{1,99}$/i),
    candidates: z.array(materialCandidate).max(6),
    items: z.array(z.object({ need: materialNeed, candidates: z.array(materialCandidate).max(5),
      unavailable: z.boolean().optional(), libraryMatches: z.array(z.object({versionId:z.string().max(128),filename:z.string().max(160)}).strict()).max(5).optional() }).strict()).max(24).optional()
  }).strict(),
  material_choice: z.object({ requestId: z.string().min(1).max(100), needId: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
    action: z.enum(['reference','draft','user','provided']), candidateUrl: z.url({ protocol: /^https$/ }).max(2000).optional(),
    licenseChecked: z.boolean().optional(), note: z.string().min(1).max(2000).optional(),
    fileVersionId: z.string().min(1).max(100).optional(),
    fileVersionIds: z.array(z.string().min(1).max(100)).min(1).max(15).optional() }).strict()
    .refine(input => !input.fileVersionIds || (input.action === 'provided' && !input.fileVersionId))
    .refine(input => input.action !== 'reference' || Boolean(input.candidateUrl && input.licenseChecked))
};
@Controller('workspaces/:workspaceId')
export class CreatorProjectController {
 constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(PrismaService) private readonly db:PrismaService, @Inject(WorkspaceAccessService) private readonly access:WorkspaceAccessService, @Inject(CreatorProjectService) private readonly projects: CreatorProjectService,@Inject(CreatorExecutionService) private readonly execution:CreatorExecutionService, @Inject(CreatorVoicePreviewService) private readonly voicePreview: CreatorVoicePreviewService, @Inject(SeriesPlanService) private readonly seriesPlan: SeriesPlanService) {}
 @Post('series-plan/dedup-check')
 async checkSeriesDedup(@Req() req: Request, @Param('workspaceId') w: string, @Body() body: unknown) {
  return this.seriesPlan.checkSourceDedup((await this.auth.requireSession(req)).userId, w, parseBody(seriesDedupSchema, body));
 }
 @Post('series-plan/create')
 async createSeriesPlan(@Req() req: Request, @Param('workspaceId') w: string, @Body() body: unknown) {
  return this.seriesPlan.createSeriesPlan((await this.auth.requireSession(req)).userId, w, parseBody(createSeriesPlanSchema, body));
 }
 @Get('content-projects/:projectId/messages')
 async messages(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string){return this.projects.messages((await this.auth.requireSession(req)).userId,w,p);}
 @Post('content-projects/:projectId/revoice')
 async revoiceVideo(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
   const input = parseBody(z.object({
     confirmation: z.literal('REVOICE_CURRENT_VIDEO'),
     voiceId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/, '请输入有效的 ElevenLabs Voice ID。').optional(),
     voiceName: z.string().trim().max(160).optional()
   }).strict(), body);
   return this.projects.revoiceVideo((await this.auth.requireSession(req)).userId, w, p, key, {
     ...(input.voiceId ? { voiceId: input.voiceId } : {}),
     ...(input.voiceName ? { voiceName: input.voiceName } : {})
   });
 }
 @Post('content-projects/:projectId/remotion-approval')
 async approveRemotion(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
  const input = parseBody(remotionApprovalSchema, body);
  return this.projects.approveRemotion((await this.auth.requireSession(req)).userId, w, p, key, input);
 }
 @Post('content-projects/:projectId/mixed-source-draft')
 async reviseMixedSource(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
  const input = parseBody(z.object({ revisionId: z.string().min(1), templateId: z.string().min(1), script: mixedSourceScriptSchema }).strict(), body);
  return this.projects.reviseMixedSource((await this.auth.requireSession(req)).userId, w, p, key, input);
 }
 @Post('content-projects/:projectId/mixed-source-approval')
 async approveMixedSource(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
  const input = parseBody(z.object({ revisionId: z.string().min(1), narrationConfirmed: z.literal(true), styleConfirmed: z.literal(true) }).strict(), body);
  return this.projects.approveMixedSource((await this.auth.requireSession(req)).userId, w, p, key, input);
 }
 @Post('content-projects/:projectId/messages')
 async message(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const { userId } = await this.auth.requireSession(req);
  const input = parseBody(conversationMessageSchema, body);
  if (input.eventKind) {
    let payload: unknown;
    try { payload = JSON.parse(input.content); } catch { /* The schema reports invalid JSON as invalid input. */ }
    parseBody(workflowEventSchemas[input.eventKind] as z.ZodType, payload);
  }
  if (input.respond !== undefined && !input.eventKind && !input.videoReviewVersionId && !input.voiceReviewVersionId && !input.attachmentIds?.length
    && !readRuntimeSkillMention(input.content)) {
    // The composer sends respond=false when the local Copilot is offline. Narration uses the workspace TTS provider.
    const mode = isFullNarrationRequest(input.content) ? 'full' : input.respond && isVoicePreviewRequest(input.content) ? 'preview' : null;
    if (mode) return this.voicePreview.run(userId, w, p, key,
      { content: input.content, clientMessageId: input.clientMessageId, ...(input.edit ? { edit: input.edit } : {}) }, mode);
  }
  return this.projects.message(userId,w,p,key,input);
 }
 @Post('content-projects/:projectId/voice-previews')
 async createVoicePreview(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
   const { userId } = await this.auth.requireSession(req);
   const { clientMessageId } = parseBody(z.object({ clientMessageId: z.string().uuid() }).strict(), body);
   return this.voicePreview.run(userId, w, p, key, { content: '/试听', clientMessageId });
 }
 @Get('content-projects/:projectId/narration-auditions')
 async narrationAuditions(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string) {
   const {userId}=await this.auth.requireSession(req);await this.access.requireMembership(userId,w);
   return readDraftAuditions(this.db,w,p);
 }
 @Post('content-projects/:projectId/narration-auditions')
 async createNarrationAuditions(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,
   @Headers('idempotency-key') key:string,@Body() body:unknown) {
   const {userId}=await this.auth.requireSession(req);
   const {draftTaskId}=parseBody(z.object({draftTaskId:z.string().min(1)}).strict(),body);
   return createDraftAuditions(this.db,this.projects,userId,w,p,draftTaskId,key);
 }
 @Post('content-projects/:projectId/narration-auditions/:versionId/select')
 async selectNarrationVoice(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,
   @Param('versionId') versionId:string,@Headers('idempotency-key') key:string,@Body() body:unknown) {
   const {userId}=await this.auth.requireSession(req);
   parseBody(z.object({confirmation:z.literal('SELECT_PROJECT_VOICE')}).strict(),body);
   return selectDraftVoice(this.projects,userId,w,p,versionId,key);
 }
 @Post('content-projects/:projectId/narration-auditions/retain-previous')
 async retainNarrationVoice(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,
   @Headers('idempotency-key') key:string,@Body() body:unknown) {
   const {userId}=await this.auth.requireSession(req);
   const {draftTaskId}=parseBody(z.object({draftTaskId:z.string().min(1),confirmation:z.literal('RETAIN_PREVIOUS_VOICE')}).strict(),body);
   return retainPreviousVoice(this.projects,userId,w,p,draftTaskId,key);
 }
 @Post('content-projects/:projectId/voice-previews/:versionId/approve')
 async approveVoicePreview(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Param('versionId') versionId: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
   parseBody(z.object({ confirmation: z.literal('APPROVE_VOICE_PREVIEW') }).strict(), body);
   return this.projects.approveVoicePreview((await this.auth.requireSession(req)).userId, w, p, versionId, key);
 }
 @Get('content-projects/:projectId/sample-versions/:versionId/voice-previews')
 async sampleVoicePreviews(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string, @Param('versionId') versionId: string) {
   const { userId } = await this.auth.requireSession(req);
   return this.projects.sampleVoicePreviews(userId, w, p, versionId);
 }
 @Post('content-projects/:projectId/voice-previews/:versionId/align')
 async alignVoiceVideo(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Param('versionId') versionId: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
   parseBody(z.object({ confirmation: z.literal('ALIGN_APPROVED_NARRATION') }).strict(), body);
   return this.projects.alignVoiceVideo((await this.auth.requireSession(req)).userId, w, p, versionId, key);
 }
 @Post('content-projects/:projectId/video-versions/:versionId/prepare-release')
 async prepareVideoRelease(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Param('versionId') versionId: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
   const { testOnly, platforms } = parseBody(z.object({
     confirmation: z.literal('PREPARE_RELEASE_WITHOUT_PUBLISHING'),
     testOnly: z.boolean().optional(),
     platforms: z.array(channelPlatformSchema).min(1).max(10).optional()
   }).strict(), body);
   return this.projects.prepareVideoRelease((await this.auth.requireSession(req)).userId, w, p, versionId, key, testOnly, platforms);
 }
 @Post('content-projects/:projectId/release-packages/:packageId/items')
 async updateReleaseItem(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Param('packageId') packageId: string, @Headers('idempotency-key') key: string, @Body() body: unknown) {
   const input = parseBody(z.object({
     platform: channelPlatformSchema,
     title: z.string().trim().max(200),
     body: z.string().trim().max(10000)
   }).strict(), body);
   return this.projects.updateReleaseItem((await this.auth.requireSession(req)).userId, w, p, packageId, input, key);
 }
 @Post('content-projects/:projectId/conversation-version')
 async selectConversation(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
  @Headers('idempotency-key') key: string, @Body() body: unknown) {
  const { conversationId } = parseBody(z.object({ conversationId: z.string().min(1).max(100) }).strict(), body);
  return this.projects.selectConversationBranch((await this.auth.requireSession(req)).userId, w, p, key, conversationId);
 }
 @Post('content-projects/:projectId/messages/:messageId/respond')
 async resumeMessage(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('projectId') projectId: string,
  @Param('messageId') messageId: string, @Headers('idempotency-key') key: string) {
  return this.projects.resumeMessage((await this.auth.requireSession(req)).userId, workspaceId, projectId, messageId, key);
 }
 @Post('content-projects/:projectId/copilot-proposals/:taskId/apply')
 async applyCopilot(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,@Param('taskId') taskId:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const {expectedGeneration}=parseBody(z.object({expectedGeneration:z.number().int().min(0)}).strict(),body);
  return this.projects.applyCopilot((await this.auth.requireSession(req)).userId,w,p,taskId,key,expectedGeneration);
 }
 @Get('creative-feedback')
 async creativeFeedback(@Req() req:Request,@Param('workspaceId') w:string,@Query('language') language?:string){
  await this.access.requireMembership((await this.auth.requireSession(req)).userId,w);
  return readCreativeFeedbackProfile(this.db,w,language==='en'?'en':'zh');
 }
 @Post('content-project-intakes')
 async intake(@Req() req: Request, @Param('workspaceId') w: string, @Headers('idempotency-key') key: string, @Body() body: unknown) { return this.projects.intake((await this.auth.requireSession(req)).userId,w,key,parseBody(creatorIntakeSchema,body)); }
 @Get('content-projects/:projectId/context')
 async context(@Req() req: Request,@Param('workspaceId') w: string,@Param('projectId') p: string) { return this.projects.context((await this.auth.requireSession(req)).userId,w,p); }
 @Post('content-projects/:projectId/revisions')
 async save(@Req() req: Request,@Param('workspaceId') w: string,@Param('projectId') p: string,@Headers('idempotency-key') key: string,@Body() body:unknown) { return this.projects.save((await this.auth.requireSession(req)).userId,w,p,key,parseBody(creatorRevisionSchema,body)); }
 @Post('content-projects/:projectId/github-sources')
 async githubSources(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
   @Headers('idempotency-key') key: string, @Body() body: unknown) {
   return this.projects.selectGitHubSources((await this.auth.requireSession(req)).userId, w, p, key, parseBody(githubSourcesSchema, body));
 }
 @Post('content-projects/:projectId/revisions/:revisionId/confirm')
 async confirm(@Req() req: Request,@Param('workspaceId') w:string,@Param('projectId') p:string,@Param('revisionId') r:string,@Headers('idempotency-key') key:string,@Body() body:unknown) { return this.projects.confirm((await this.auth.requireSession(req)).userId,w,p,r,key,parseBody(creatorConfirmSchema,body)); }
 @Post('content-projects/:projectId/execution-plans')
 async plan(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,@Headers('idempotency-key') key:string,@Body() body:unknown){return this.execution.plan((await this.auth.requireSession(req)).userId,w,p,key,parseBody(creatorExecutionPlanSchema,body));}
 @Post('content-projects/:projectId/native-production-plans')
 async nativePlan(@Req() req:Request,@Param('workspaceId') w:string,@Param('projectId') p:string,@Headers('idempotency-key') key:string,@Body() body:unknown){
  const input=parseBody(z.object({revisionId:z.string().min(1),materials:nativeProductionInputSchema}).strict(),body);
  return this.execution.planNative((await this.auth.requireSession(req)).userId,w,p,key,input.revisionId,input.materials);
 }
 @Post('capability-grants')
 async grant(@Req() req:Request,@Param('workspaceId') w:string,@Headers('idempotency-key') key:string,@Body() body:unknown){return this.execution.grant((await this.auth.requireSession(req)).userId,w,key,parseBody(creatorGrantSchema,body));}
 @Post('capability-grants/:grantId/revoke')
 async revoke(@Req() req:Request,@Param('workspaceId') w:string,@Param('grantId') g:string,@Headers('idempotency-key') key:string){return this.execution.revoke((await this.auth.requireSession(req)).userId,w,g,key);}

}
