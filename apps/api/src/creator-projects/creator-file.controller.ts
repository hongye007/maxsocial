import { z } from 'zod';
import { FileInterceptor } from '@nestjs/platform-express';
import { Injectable, UploadedFile, UseGuards, UseInterceptors, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ProjectLibraryService, libraryAction, maxLibraryUploadBytes, renameReusableAssetSchema, uploadFields } from './project-library.service.js';
import {Body,Controller,Delete,Get,Headers,Inject,Param,Patch,Post,Query,Req,Res,StreamableFile} from '@nestjs/common';
import type {Request,Response} from 'express';
import {creatorReviewSchema} from '@maxsocial/shared';
import {AuthService} from '../auth/auth.service.js';
import {parseBody} from '../http/parse-body.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import {CreatorReviewService} from './creator-review.service.js';
@Injectable()
export class ProjectUploadGuard implements CanActivate {
 constructor(@Inject(AuthService)private readonly auth:AuthService,@Inject(WorkspaceAccessService)private readonly access:WorkspaceAccessService){}
 async canActivate(context:ExecutionContext){
  const req=context.switchToHttp().getRequest<Request>();
  const session=await this.auth.requireSession(req);
  await this.access.requireRole(session.userId,String(req.params.workspaceId),['owner','admin','editor','operator']);
  return true;
 }
}
@Controller('workspaces/:workspaceId')
export class CreatorFileController {
 constructor(@Inject(AuthService)private readonly auth:AuthService,@Inject(CreatorReviewService)private readonly reviews:CreatorReviewService,@Inject(ProjectLibraryService)private readonly library:ProjectLibraryService){}
 @Get('reusable-media')
 async assets(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
  return this.library.assets((await this.auth.requireSession(req)).userId, workspaceId);
 }
 @Get('reusable-media/:versionId/usage')
 async assetUsage(@Req() req:Request,@Param('workspaceId') w:string,@Param('versionId') v:string){
  return this.library.assetUsage((await this.auth.requireSession(req)).userId,w,v);
 }
 @Patch('reusable-media/:versionId')
 async renameAsset(@Req() req:Request,@Param('workspaceId') w:string,@Param('versionId') v:string,@Body() body:unknown){
  const { filename } = parseBody(renameReusableAssetSchema, body);
  return this.library.renameAsset((await this.auth.requireSession(req)).userId, w, v, filename);
 }
 @Delete('reusable-media/:versionId')
 async deleteAsset(@Req() req:Request,@Param('workspaceId') w:string,@Param('versionId') v:string){
  return this.library.deleteAsset((await this.auth.requireSession(req)).userId, w, v);
 }
 @Get('content-projects/:projectId/library')
 async list(@Req()req:Request,@Param('workspaceId')w:string,@Param('projectId')p:string){
  return this.library.list((await this.auth.requireSession(req)).userId,w,p);
 }
 @Post('content-projects/:projectId/library/uploads')
 @UseGuards(ProjectUploadGuard)
 @UseInterceptors(FileInterceptor('file',{limits:{fileSize:maxLibraryUploadBytes,files:1,fields:4,fieldSize:1024}}))
 async upload(@Req()req:Request,@Param('workspaceId')w:string,@Param('projectId')p:string,@Headers('idempotency-key')key:string,
  @Body()body:unknown,@UploadedFile()file:{originalname:string;buffer:Buffer}|undefined){
  return this.library.upload((await this.auth.requireSession(req)).userId,w,p,key,parseBody(uploadFields,body),file);
 }
 @Post('content-projects/:projectId/library/generate-image')
 async generateImage(@Req() req: Request, @Param('workspaceId') w: string, @Param('projectId') p: string,
  @Headers('idempotency-key') key: string, @Body() body: unknown) {
  const { prompt, aspectRatio, referenceImageVersionId } = parseBody(
    z.object({
      prompt: z.string().trim().min(1).max(3000),
      aspectRatio: z.enum(['4:5', '9:16', '16:9', '1:1']).optional(),
      referenceImageVersionId: z.string().trim().min(1).max(120).optional()
    }).strict(),
    body
  );
  return this.library.generateImage((await this.auth.requireSession(req)).userId, w, p, key, prompt, aspectRatio, referenceImageVersionId);
 }
 @Post('content-projects/:projectId/library/actions')
 async change(@Req()req:Request,@Param('workspaceId')w:string,@Param('projectId')p:string,@Headers('idempotency-key')key:string,@Body()body:unknown){
  return this.library.change((await this.auth.requireSession(req)).userId,w,p,key,parseBody(libraryAction,body));
 }
 @Get('files/:fileId/versions/:versionId/thumbnail')
 async thumbnail(@Req() req:Request,@Res({passthrough:true}) res:Response,@Param('workspaceId') w:string,
  @Param('fileId') f:string,@Param('versionId') v:string,@Query('scopeReferenceId') ref:string){
  const image=await this.reviews.thumbnail((await this.auth.requireSession(req)).userId,w,f,v,ref);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  return new StreamableFile(image,{type:'image/jpeg',length:image.length});
 }
 @Get('files/:fileId/versions/:versionId/content')
 async content(@Req()req:Request,@Res({passthrough:true})res:Response,@Param('workspaceId')w:string,@Param('fileId')f:string,@Param('versionId')v:string,@Query('scopeReferenceId')ref:string,@Headers('range')range?:string){
  const data=await this.reviews.content((await this.auth.requireSession(req)).userId,w,f,v,ref,range);
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");res.setHeader('ETag',`"${data.version.sha256}"`);res.setHeader('Accept-Ranges','bytes');res.setHeader('Cache-Control','private, no-store');if(data.partial){res.status(206);res.setHeader('Content-Range',`bytes ${data.start}-${data.end}/${data.version.byteSize}`);}
  return new StreamableFile(data.stream,{type:data.version.contentType,length:data.end-data.start+1,disposition:`inline; filename*=UTF-8''${encodeURIComponent(data.version.filename)}`});
 }
 @Post('content-projects/:projectId/review-decisions')
 async review(@Req()req:Request,@Param('workspaceId')w:string,@Param('projectId')p:string,@Headers('idempotency-key')key:string,@Body()body:unknown){return this.reviews.review((await this.auth.requireSession(req)).userId,w,p,key,parseBody(creatorReviewSchema,body));}
}
