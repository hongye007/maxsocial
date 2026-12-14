import { Body, Controller, Delete, Get, Inject, Param, Post, Req, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { parseBody } from '../http/parse-body.js';
import { ProjectUploadGuard } from './creator-file.controller.js';
import {
  CharacterSwapService,
  attachToWorkSchema,
  extractTemplateFrameSchema,
  generateMotionRefImageSchema,
  presignCharacterSwapUploadSchema,
  promoteToWorkSchema,
  saveToLibrarySchema,
  startCharacterSheetSchema,
  startCharacterSwapSchema,
  startMotionTransferSchema,
  startOutfitExtractSchema,
  startUpscale2kSchema
} from './character-swap.service.js';

@Controller('workspaces/:workspaceId/character-swap')
export class CharacterSwapController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CharacterSwapService) private readonly characterSwap: CharacterSwapService
  ) {}

  @Get('status')
  async status(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.status(session.userId, workspaceId);
  }

  @Post('upload/presign')
  @UseGuards(ProjectUploadGuard)
  async presignUpload(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Body() body: unknown
  ) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(presignCharacterSwapUploadSchema, body);
    return this.characterSwap.presignDirectUpload(session.userId, workspaceId, input);
  }

  @Post('upload')
  @UseGuards(ProjectUploadGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 64 * 1024 * 1024, files: 1 } }))
  async upload(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @UploadedFile() file: { originalname: string; buffer: Buffer; mimetype?: string } | undefined
  ) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.uploadDirect(session.userId, workspaceId, file);
  }

  @Get('jobs')
  async listJobs(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.listJobs(session.userId, workspaceId);
  }

  @Post('jobs')
  async startJob(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(startCharacterSwapSchema, body);
    return this.characterSwap.startJob(session.userId, workspaceId, input);
  }

  @Post('sheet-jobs')
  async startSheetJob(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(startCharacterSheetSchema, body);
    return this.characterSwap.startCharacterSheetJob(session.userId, workspaceId, input);
  }

  @Post('outfit-extract-jobs')
  async startOutfitExtractJob(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(startOutfitExtractSchema, body);
    return this.characterSwap.startOutfitExtractJob(session.userId, workspaceId, input);
  }

  @Post('upscale-jobs')
  async startUpscaleJob(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(startUpscale2kSchema, body);
    return this.characterSwap.startUpscale2kJob(session.userId, workspaceId, input);
  }

  @Post('motion-ref-image')
  async generateMotionRefImage(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(generateMotionRefImageSchema, body);
    return this.characterSwap.generateMotionReferenceImage(session.userId, workspaceId, input);
  }

  @Post('extract-template-frame')
  async extractTemplateFrame(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(extractTemplateFrameSchema, body);
    return this.characterSwap.extractTemplateFrameFromVideo(session.userId, workspaceId, input);
  }

  @Post('motion-transfer-jobs')
  async startMotionTransferJob(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(startMotionTransferSchema, body);
    return this.characterSwap.startMotionTransferJob(session.userId, workspaceId, input);
  }

  @Post('dispatch-scheduled')
  async dispatchScheduled(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.triggerScheduledDispatch(session.userId, workspaceId);
  }

  @Post('jobs/:jobId/promote-to-work')
  async promoteJobToWork(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(promoteToWorkSchema, body ?? {});
    return this.characterSwap.promoteJobToWork(session.userId, workspaceId, jobId, input);
  }

  @Post('jobs/:jobId/attach-to-work')
  async attachJobToWork(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(attachToWorkSchema, body ?? {});
    return this.characterSwap.attachJobToWork(session.userId, workspaceId, jobId, input);
  }

  @Post('jobs/:jobId/save-to-library')
  async saveJobToLibrary(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string,
    @Body() body: unknown
  ) {
    const session = await this.auth.requireSession(req);
    const input = parseBody(saveToLibrarySchema, body ?? {});
    return this.characterSwap.saveJobToLibrary(session.userId, workspaceId, jobId, input);
  }

  @Post('library/upload')
  @UseGuards(ProjectUploadGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 64 * 1024 * 1024, files: 1 } }))
  async uploadToLibrary(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @UploadedFile() file: { originalname: string; buffer: Buffer; mimetype?: string } | undefined
  ) {
    const session = await this.auth.requireSession(req);
    const category = typeof req.body?.category === 'string' ? req.body.category : undefined;
    const subTag = typeof req.body?.subTag === 'string' ? req.body.subTag : undefined;
    return this.characterSwap.uploadToLibrary(session.userId, workspaceId, file, category, subTag);
  }

  @Get('jobs/:jobId')
  async syncJob(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.syncJob(session.userId, workspaceId, jobId);
  }

  @Get('jobs/:jobId/output')
  async downloadOutput(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.auth.requireSession(req);
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const file = await this.characterSwap.downloadJobOutput(session.userId, workspaceId, jobId, refresh);
    const safeAscii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'output.bin';
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    res.setHeader('X-MaxSocial-Cache', file.fromCache ? 'HIT' : 'MISS');
    return new StreamableFile(file.buffer);
  }

  @Get('jobs/:jobId/source')
  async downloadSource(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.auth.requireSession(req);
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const file = await this.characterSwap.downloadJobSource(session.userId, workspaceId, jobId, refresh);
    const safeAscii = file.filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'output.bin';
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
    res.setHeader('X-MaxSocial-Cache', file.fromCache ? 'HIT' : 'MISS');
    return new StreamableFile(file.buffer);
  }

  @Delete('jobs/:jobId')
  async deleteJob(
    @Req() req: Request,
    @Param('workspaceId') workspaceId: string,
    @Param('jobId') jobId: string
  ) {
    const session = await this.auth.requireSession(req);
    return this.characterSwap.deleteJob(session.userId, workspaceId, jobId);
  }
}
