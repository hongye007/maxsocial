import { BadRequestException, Body, Controller, Get, Inject, Param, Patch, Post, Put, Req, StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import {
  agentVideoAttachmentContentType,
  appendAgentConversationMessageInputSchema,
  appendAgentArtifactInputSchema,
  appendAgentEventInputSchema,
  archiveAgentProfileInputSchema,
  cancelAgentTaskInputSchema,
  claimAgentTaskInputSchema,
  completeAgentTaskInputSchema,
  createAgentConversationInputSchema,
  createAgentProfileInputSchema,
  createAgentTextAttachmentInputSchema,
  createAgentTaskInputSchema,
  disableAgentRuntimeInputSchema,
  heartbeatAgentRuntimeInputSchema,
  reportAgentRuntimeDiagnosticsInputSchema,
  registerAgentRuntimeInputSchema,
  retryAgentTaskInputSchema,
  renewTaskLeaseInputSchema,
  remotionIllustrationRequestSchema,
  updateAgentProfileInputSchema
} from '@maxsocial/shared';

import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { LocalRuntimeService } from './local-runtime.service.js';
import { cliModelInputSchema, defaultCliInputSchema, renderPerformanceInputSchema } from './default-cli.js';

function requireRuntimeToken(request: Request): string {
  const authorization = request.header('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    return '';
  }
  return authorization.slice('Bearer '.length);
}

@Controller()
export class LocalRuntimeController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(LocalRuntimeService) private readonly localRuntimeService: LocalRuntimeService
  ) {}

  @Post('workspaces/:workspaceId/runtime-pairing')
  async createRuntimePairing(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createPairingCode(session.userId, session.sessionId, workspaceId);
  }

  @Post('agent-runtimes')
  async registerRuntime(@Req() request: Request, @Body() body: unknown) {
    const input = parseBody(registerAgentRuntimeInputSchema, body);
    const token = requireRuntimeToken(request);
    if (token.startsWith('ms_pair_')) return this.localRuntimeService.registerPairedRuntime(token, input);

    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.registerRuntime(session.userId, input);
  }

  @Get('workspaces/:workspaceId/agent-runtimes')
  async listRuntimes(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listRuntimes(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/agent-runtimes/:runtimeId/disable')
  async disableRuntime(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('runtimeId') runtimeId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.disableRuntime(
      session.userId,
      workspaceId,
      runtimeId,
      parseBody(disableAgentRuntimeInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-profiles')
  async listAgentProfiles(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listAgentProfiles(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/agent-profile-options')
  async listAgentProfileOptions(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listAgentProfileOptions(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/agent-provider-options')
  async listAgentProviderOptions(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listAgentProviderOptions(session.userId, workspaceId);
  }

  @Post('agent-profiles')
  async createAgentProfile(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createAgentProfile(
      session.userId,
      parseBody(createAgentProfileInputSchema, body)
    );
  }

  @Patch('workspaces/:workspaceId/agent-profiles/:agentProfileId')
  async updateAgentProfile(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('agentProfileId') agentProfileId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.updateAgentProfile(
      session.userId,
      workspaceId,
      agentProfileId,
      parseBody(updateAgentProfileInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/agent-profiles/:agentProfileId/archive')
  async archiveAgentProfile(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('agentProfileId') agentProfileId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.archiveAgentProfile(
      session.userId,
      workspaceId,
      agentProfileId,
      parseBody(archiveAgentProfileInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-conversations')
  async listConversations(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listConversations(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/agent-conversations')
  async createConversation(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createConversation(
      session.userId,
      workspaceId,
      parseBody(createAgentConversationInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-conversations/:conversationId/messages')
  async listConversationMessages(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('conversationId') conversationId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listConversationMessages(session.userId, workspaceId, conversationId);
  }

  @Post('workspaces/:workspaceId/agent-conversations/:conversationId/messages')
  async appendConversationMessage(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.appendConversationMessage(
      session.userId,
      workspaceId,
      conversationId,
      parseBody(appendAgentConversationMessageInputSchema, body)
    );
  }

  @Post('agent-tasks')
  async createTask(@Req() request: Request, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createTask(
      session.userId,
      parseBody(createAgentTaskInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/runtime-skills')
  async listRuntimeSkills(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listRuntimeSkills(session.userId, workspaceId);
  }

  @Post('workspaces/:workspaceId/runtime-skills/:skillId/install')
  async installRuntimeSkill(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('skillId') skillId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.installRuntimeSkill(session.userId, workspaceId, skillId);
  }

  @Post('workspaces/:workspaceId/agent-input-attachments')
  async createTextAttachment(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.createTextAttachment(
      session.userId,
      workspaceId,
      parseBody(createAgentTextAttachmentInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/agent-input-video')
  async createVideoAttachment(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    let filename: string;
    try { filename = decodeURIComponent(request.get('x-attachment-filename') ?? ''); }
    catch { throw new BadRequestException('Invalid video filename.'); }
    const contentType = agentVideoAttachmentContentType(request.get('content-type') ?? '', filename);
    if (!filename.trim() || filename.length > 240 || !contentType || !Buffer.isBuffer(body)) {
      throw new BadRequestException('Upload an MP4, MOV, or WebM video with a valid filename.');
    }
    return this.localRuntimeService.createVideoAttachment(session.userId, workspaceId, filename, contentType, body);
  }

  @Get('workspaces/:workspaceId/agent-tasks')
  async listTasks(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.listTasks(session.userId, workspaceId);
  }

  @Get('workspaces/:workspaceId/agent-tasks/:taskId/diagnostics')
  async getTaskDiagnostics(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.getTaskDiagnostics(session.userId, workspaceId, taskId);
  }

  @Post('workspaces/:workspaceId/agent-tasks/:taskId/cancel')
  async cancelTask(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.cancelTask(
      session.userId,
      workspaceId,
      taskId,
      parseBody(cancelAgentTaskInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/agent-tasks/:taskId/retry')
  async retryTask(
    @Req() request: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.retryTask(
      session.userId,
      workspaceId,
      taskId,
      parseBody(retryAgentTaskInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/local-runtime-readiness')
  async getReadiness(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.getReadiness(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/default-cli')
  async setDefaultCli(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.setDefaultCli(session.userId, workspaceId, parseBody(defaultCliInputSchema, body));
  }

  @Patch('workspaces/:workspaceId/cli-models')
  async setCliModel(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.setCliModel(session.userId, workspaceId, parseBody(cliModelInputSchema, body));
  }

  @Get('workspaces/:workspaceId/render-performance')
  async getRenderPerformance(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.getRenderPerformance(session.userId, workspaceId);
  }

  @Patch('workspaces/:workspaceId/render-performance')
  async setRenderPerformance(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.setRenderPerformance(
      session.userId,
      workspaceId,
      parseBody(renderPerformanceInputSchema, body)
    );
  }

  @Post('workspaces/:workspaceId/local-runtime-support-bundle/export')
  async exportWorkspaceSupportBundle(@Req() request: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.authService.requireSession(request);
    return this.localRuntimeService.exportWorkspaceSupportBundle(session.userId, workspaceId);
  }

  @Get('runtime/support-bundle')
  async getRuntimeSupportBundle(@Req() request: Request) {
    return this.localRuntimeService.getRuntimeSupportBundle(requireRuntimeToken(request));
  }

  @Get('runtime/readiness')
  async getRuntimeReadiness(@Req() request: Request) {
    return this.localRuntimeService.getRuntimeReadiness(requireRuntimeToken(request));
  }

  @Post('runtime/heartbeat')
  async heartbeat(@Req() request: Request, @Body() body: unknown) {
    return this.localRuntimeService.heartbeat(
      requireRuntimeToken(request),
      parseBody(heartbeatAgentRuntimeInputSchema, body)
    );
  }

  @Post('runtime/diagnostics')
  async reportDiagnostics(@Req() request: Request, @Body() body: unknown) {
    return this.localRuntimeService.reportDiagnostics(
      requireRuntimeToken(request),
      parseBody(reportAgentRuntimeDiagnosticsInputSchema, body)
    );
  }

  @Post('runtime/tasks/:taskId/lease')
  async renewTaskLease(@Req() request: Request, @Param('taskId') taskId: string, @Body() body: unknown) {
    return this.localRuntimeService.renewTaskLease(requireRuntimeToken(request), taskId, parseBody(renewTaskLeaseInputSchema, body));
  }

  @Post('runtime/tasks/claim')
  async claimTask(@Req() request: Request, @Body() body: unknown) {
    return this.localRuntimeService.claimNextTask(
      requireRuntimeToken(request),
      parseBody(claimAgentTaskInputSchema, body)
    );
  }

  @Get('runtime/attachments/:attachmentId/content')
  async downloadAttachment(@Req() request: Request, @Param('attachmentId') attachmentId: string) {
    const attachment = await this.localRuntimeService.downloadTextAttachment(
      requireRuntimeToken(request),
      attachmentId
    );
    return new StreamableFile(attachment.content, {
      type: attachment.contentType,
      length: attachment.content.byteLength,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`
    });
  }

  @Post('runtime/tasks/:taskId/remotion-voice')
  async remotionVoice(@Req() request: Request, @Param('taskId') taskId: string, @Body() body: unknown) {
    const { runId } = parseBody(renewTaskLeaseInputSchema.pick({ runId: true }), body);
    return this.localRuntimeService.remotionVoice(requireRuntimeToken(request), taskId, runId);
  }

  @Post('runtime/tasks/:taskId/remotion-illustration')
  async remotionIllustration(@Req() request: Request, @Param('taskId') taskId: string, @Body() body: unknown) {
    const { runId, section } = parseBody(remotionIllustrationRequestSchema, body);
    return new StreamableFile(await this.localRuntimeService.remotionIllustration(
      requireRuntimeToken(request), taskId, runId, section), { type: 'image/png' });
  }

  @Post('runtime/tasks/:taskId/graphic-illustration')
  async graphicIllustration(@Req() request: Request, @Param('taskId') taskId: string, @Body() body: unknown) {
    const { runId, section } = parseBody(remotionIllustrationRequestSchema, body);
    return new StreamableFile(await this.localRuntimeService.graphicIllustration(
      requireRuntimeToken(request), taskId, runId, section), { type: 'image/png' });
  }

  @Post('runtime/tasks/:taskId/mixed-source-voice')
  async mixedSourceVoice(@Req() request: Request, @Param('taskId') taskId: string) {
    return this.localRuntimeService.mixedSourceVoice(requireRuntimeToken(request), taskId);
  }

  @Get('runtime/tasks/:taskId/material-inputs/:versionId/content')
  async mixedMaterialInput(@Req() request: Request, @Param('taskId') taskId: string, @Param('versionId') versionId: string) {
    const { stream, version } = await this.localRuntimeService.readMixedMaterialInput(requireRuntimeToken(request), taskId, versionId);
    return new StreamableFile(stream, { type: version.contentType, length: version.byteSize });
  }

  @Post('runtime/tasks/:taskId/workspace-tools')
  async workspaceTool(@Req() request:Request,@Param('taskId') taskId:string,@Body() body:unknown){
    return this.localRuntimeService.workspaceAssistantTool(requireRuntimeToken(request),taskId,body);
  }

  @Get('runtime/tasks/:taskId/project-media/:versionId/content')
  async projectMediaInput(@Req() request: Request, @Param('taskId') taskId: string, @Param('versionId') versionId: string) {
    const {stream, version} = await this.localRuntimeService.readProjectMediaInput(requireRuntimeToken(request), taskId, versionId);
    return new StreamableFile(stream, {type: version.contentType, length: version.byteSize});
  }

  @Get('runtime/tasks/:taskId/alignment-inputs/:versionId/content')
  async alignmentInput(@Req() request: Request, @Param('taskId') taskId: string, @Param('versionId') versionId: string) {
    const { stream, version } = await this.localRuntimeService.readAlignmentInput(requireRuntimeToken(request), taskId, versionId);
    return new StreamableFile(stream, { type: version.contentType, length: version.byteSize });
  }

  @Post('runtime/tasks/:taskId/events')
  async appendEvent(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.appendEvent(
      requireRuntimeToken(request),
      taskId,
      parseBody(appendAgentEventInputSchema, body)
    );
  }

  @Post('runtime/tasks/:taskId/artifacts')
  async appendArtifact(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.appendArtifact(
      requireRuntimeToken(request),
      taskId,
      parseBody(appendAgentArtifactInputSchema, body)
    );
  }

  @Get('workspaces/:workspaceId/agent-tasks/:taskId/artifacts/:artifactId/content')
  async readTaskArtifact(@Req() request: Request, @Param('workspaceId') workspaceId: string, @Param('taskId') taskId: string, @Param('artifactId') artifactId: string) {
    const session = await this.authService.requireSession(request);
    const { artifact, stream } = await this.localRuntimeService.readTaskArtifact(session.userId, workspaceId, taskId, artifactId);
    return new StreamableFile(stream, { type: artifact.contentType, length: artifact.byteSize, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(artifact.filename)}` });
  }

  @Get('runtime/tasks/:taskId/artifacts/:artifactId/content/chunks')
  async artifactChunkStatus(@Req() request: Request, @Param('taskId') taskId: string, @Param('artifactId') artifactId: string) {
    return this.localRuntimeService.getArtifactChunkStatus(requireRuntimeToken(request), taskId, artifactId, request.query.total);
  }

  @Put('runtime/tasks/:taskId/artifacts/:artifactId/content')
  async uploadArtifactContent(@Req() request: Request, @Param('taskId') taskId: string, @Param('artifactId') artifactId: string) {
    return this.localRuntimeService.uploadArtifactContent(requireRuntimeToken(request), taskId, artifactId, request);
  }

  @Post('runtime/tasks/:taskId/complete')
  async completeTask(
    @Req() request: Request,
    @Param('taskId') taskId: string,
    @Body() body: unknown
  ) {
    return this.localRuntimeService.completeTask(
      requireRuntimeToken(request),
      taskId,
      parseBody(completeAgentTaskInputSchema, body)
    );
  }
}
