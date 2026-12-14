import { remotionOutputRoles } from '@maxsocial/shared';
import { generateAtomflowMaterial, type MaterialImageAspectRatio } from './atomflow-material.js';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import type { Prisma } from '@maxsocial/db';
import { productionImageMaxBytes, publicGitHubPage } from '@maxsocial/shared';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { CreatorProjectService } from './creator-project.service.js';
import { listReusableMedia, reusableMediaScope, reusableRole } from './workspace-media.js';
import { canonicalDigest } from './creator-contract.js';

const unsafeName = (name: string) => name.includes('/') || name.includes('\\') ||
  [...name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const folder = z.string().max(200).refine(value => !value || value.split('/').every(part =>
  part.length > 0 && part === part.trim() && part !== '.' && part !== '..' && !unsafeName(part)));
export const libraryAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reuse_asset'), versionId: z.string().min(1) }).strict(),
  z.object({ action: z.literal('save_asset'), versionId: z.string().min(1) }).strict(),
  z.object({ action: z.literal('folder'), path: folder.min(1) }).strict(),
  z.object({ action: z.literal('move'), fileId: z.string().min(1), folder }).strict(),
  z.object({ action: z.enum(['archive','restore']), fileId: z.string().min(1) }).strict(),
  z.object({ action: z.literal('delete'), fileId: z.string().min(1), confirmation: z.literal('DELETE_ARCHIVED_FILE') }).strict(),
  z.object({ action: z.literal('share'), versionId: z.string().min(1), destinationId: z.string().min(1) }).strict(),
  z.object({ action: z.literal('unlink'), referenceId: z.string().min(1) }).strict(),
  z.object({ action: z.literal('conversation_video'), versionId: z.string().min(1), visible: z.boolean() }).strict(),
  z.object({ action: z.literal('review_conversation_video'), versionId: z.string().min(1),
    decision: z.enum(['approved','changes_requested']), note: z.string().trim().max(2000) }).strict(),
  z.object({ action: z.literal('promote_final'), versionId: z.string().min(1), showInConversation: z.boolean().optional() }).strict()
]);
export const uploadFields = z.object({filename:z.string().min(1).max(160).optional(),fileId:z.string().min(1).optional(),expectedHeadId:z.string().min(1).optional(),folder:folder.optional(),
  kind:z.enum(['cover']).optional(),
  githubSourceUrl:z.string().max(250).refine(url=>publicGitHubPage(url)===url).optional()}).strict()
  .refine(input=>!!input.fileId===!!input.expectedHeadId);
type Tx = Prisma.TransactionClient;
type LibraryMetadata = { libraryFolders?:string[]; libraryLocations?:Record<string,string>; conversationVideoVersionId?:string | null;
  conversationVideoAddedAt?:string | null;
  conversationVideoReview?:{versionId:string;decision:'approved'|'changes_requested';note:string} };
type VideoMetadata = { width:number; height:number; duration:number };
export type ProjectVideoProbe = (path:string)=>Promise<VideoMetadata>;
const projectVideoProbeToken = 'PROJECT_VIDEO_PROBE';
export const maxLibraryUploadBytes = 32 * 1024 * 1024;

export const renameReusableAssetSchema = z.object({
  filename: z.string().trim().min(1).max(160).refine(
    value => value !== '.' && value !== '..' && !unsafeName(value),
    '文件名不能包含斜杠或非法控制字符。'
  )
}).strict();

export function decodeUploadFilename(raw: string): string {
  const isLatin1Bytes = [...raw].every((ch) => ch.charCodeAt(0) <= 0xff);
  if (/[\u0080-\u00ff]/.test(raw) && isLatin1Bytes) {
    try {
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(raw, 'latin1'));
      if (decoded) return decoded.normalize('NFC').trim();
    } catch {
      // Keep original if not UTF-8 bytes decoded as latin1.
    }
  }
  return raw.normalize('NFC').trim();
}

export function normalizeRenamedFilename(requested: string, previousFilename: string): string {
  const trimmed = requested.trim();
  const prevExtMatch = /(\.[a-zA-Z0-9]{1,8})$/u.exec(previousFilename);
  const nextExtMatch = /(\.[a-zA-Z0-9]{1,8})$/u.exec(trimmed);
  if (prevExtMatch && !nextExtMatch) {
    const ext = prevExtMatch[1]!;
    return trimmed.length + ext.length <= 160 ? `${trimmed}${ext}` : trimmed;
  }
  return trimmed;
}

export function mediaOrientation({width,height}:Pick<VideoMetadata,'width'|'height'>) {
  return height > width ? 'vertical' : 'non_vertical';
}

export const probeVideo=async (path: string, displayDimensions = false): Promise<VideoMetadata>=>{
  const result=await promisify(execFile)('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path],{timeout:30_000,maxBuffer:1024*1024})
    .catch(()=>{throw new BadRequestException('The stored MP4 could not be inspected.');});
  const parsed=JSON.parse(result.stdout) as {streams?:Array<{codec_type?:string;width?:number;height?:number;side_data_list?:Array<{rotation?:number}>}>;format?:{duration?:string}};
  const video=parsed.streams?.find(stream=>stream.codec_type==='video');
  const rotation = video?.side_data_list?.find((entry) => typeof entry.rotation === 'number')?.rotation ?? 0;
  const swap = displayDimensions && Math.abs(rotation % 180) === 90;
  const metadata={width:Number(swap ? video?.height : video?.width),height:Number(swap ? video?.width : video?.height),duration:Number(parsed.format?.duration)};
  if(!Number.isInteger(metadata.width)||!Number.isInteger(metadata.height)||metadata.width<240||metadata.height<240||metadata.width>7680||metadata.height>7680||
    !Number.isFinite(metadata.duration)||metadata.duration<=0||metadata.duration>60*60)throw new BadRequestException('The stored MP4 has invalid media metadata.');
  return metadata;
};

function fileType(bytes: Buffer, filename: string) {
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return ['image','image/png'];
  if (bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) return ['image','image/jpeg'];
  if (bytes.subarray(4,8).toString() === 'ftyp') return /\.m4a$/i.test(filename) ? ['audio','audio/mp4'] : ['video','video/mp4'];
  if (bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WAVE') return ['audio','audio/wav'];
  if (bytes.subarray(0,3).toString() === 'ID3' || (/\.mp3$/i.test(filename)&&bytes[0]===255&&(bytes[1]&224)===224)) return ['audio','audio/mpeg'];
  if (bytes.subarray(0,5).toString() === '%PDF-') return ['document','application/pdf'];
  if (/\.(txt|md|srt|vtt|json)$/i.test(filename) && !bytes.includes(0)) {
    try { new TextDecoder('utf-8',{fatal:true}).decode(bytes); return ['document','text/plain; charset=utf-8']; } catch { /* reject invalid text */ }
  }
  throw new BadRequestException('Unsupported file. Use PNG, JPEG, MP4, M4A, WAV, MP3, PDF or UTF-8 text.');
}

@Injectable()
export class ProjectLibraryService {
  constructor(@Inject(PrismaService) private readonly db:PrismaService,
    @Inject(WorkspaceAccessService) private readonly access:WorkspaceAccessService,
    @Inject(CreatorProjectService) private readonly creator:CreatorProjectService,
    @Optional() @Inject(projectVideoProbeToken) private readonly injectedVideoProbe?:ProjectVideoProbe) {}

  async assets(user: string, workspaceId: string) {
    await this.access.requireMembership(user, workspaceId);
    return listReusableMedia(this.db, workspaceId);
  }

  async assetUsage(user: string, workspaceId: string, versionId: string) {
    await this.access.requireMembership(user, workspaceId);
    const asset = await this.db.fileReference.findFirst({
      where: { ...reusableMediaScope(workspaceId), versionId }, select: { id: true }
    });
    if (!asset) throw new NotFoundException('Reusable asset not found.');
    return this.db.fileReference.findMany({
      where: { workspaceId, versionId, role: { in: ['library_shared', 'library_production_pin'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, role: true, createdAt: true, project: { select: { id: true, title: true } } }
    });
  }

  async renameAsset(user: string, workspaceId: string, versionId: string, rawFilename: string) {
    await this.access.requireRole(user, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const asset = await this.db.fileReference.findFirst({
      where: { ...reusableMediaScope(workspaceId), versionId },
      select: {
        fileId: true,
        file: { select: { id: true, defaultName: true } },
        version: { select: { id: true, filename: true } }
      }
    });
    if (!asset) throw new NotFoundException('Reusable asset not found.');
    const previousName = asset.file.defaultName || asset.version.filename;
    const filename = normalizeRenamedFilename(rawFilename, previousName);
    await this.db.$transaction(async (tx) => {
      await tx.file.update({
        where: { id: asset.file.id },
        data: { defaultName: filename, revision: { increment: 1 } }
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: user,
          action: 'workspace_asset.rename',
          entityType: 'FileVersion',
          entityId: asset.version.id,
          metadata: { fileId: asset.fileId, previousFilename: previousName, filename }
        }
      });
    });
    return { fileId: asset.fileId, versionId: asset.version.id, filename };
  }

  async deleteAsset(user: string, workspaceId: string, versionId: string) {
    await this.access.requireRole(user, workspaceId, ['owner', 'admin', 'editor', 'operator']);
    const refs = await this.db.fileReference.findMany({
      where: { ...reusableMediaScope(workspaceId), versionId },
      select: {
        id: true,
        fileId: true,
        file: { select: { id: true, defaultName: true } },
        version: { select: { id: true, filename: true } }
      }
    });
    const first = refs[0];
    if (!first) throw new NotFoundException('Reusable asset not found.');
    const filename = first.file.defaultName || first.version.filename;
    await this.db.$transaction(async (tx) => {
      for (const ref of refs) {
        await tx.fileReference.update({
          where: { id: ref.id },
          data: { role: 'library_detached:' + ref.id }
        });
      }
      const remainingRef = await tx.fileReference.findFirst({
        where: {
          workspaceId,
          fileId: first.fileId,
          NOT: { role: { startsWith: 'library_detached:' } }
        },
        select: { id: true }
      });
      const hasReview = remainingRef
        ? true
        : Boolean(await tx.reviewDecision.findFirst({
            where: { workspaceId, fileVersion: { fileId: first.fileId } },
            select: { id: true }
          }));
      const fileDeleted = !remainingRef && !hasReview;
      if (fileDeleted) {
        await tx.file.update({
          where: { id: first.fileId },
          data: { state: 'deleted', revision: { increment: 1 } }
        });
      }
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: user,
          action: 'workspace_asset.delete',
          entityType: 'FileVersion',
          entityId: versionId,
          metadata: { fileId: first.fileId, filename, removedReferences: refs.length, fileDeleted }
        }
      });
    });
    return { ok: true, fileId: first.fileId, versionId };
  }

  async list(user:string,w:string,p:string) {
    await this.access.requireMembership(user,w);
    const project=await this.db.contentProject.findFirst({where:{id:p,workspaceId:w,headRevisionId:{not:null}}});
    if(!project)throw new NotFoundException('Project not found.');
    const meta=(project.stageMetadata??{}) as LibraryMetadata;
    const refs=await this.db.fileReference.findMany({
      where:{workspaceId:w,projectId:p,OR:[{role:{in:['library_upload','library_shared','github_material','image_1','image_2','image_3','image_4','image_5','image_6','editable_project', ...remotionOutputRoles]}},
        {role:{startsWith:'reference_'}},{role:'reusable_visual_bundle'}],file:{state:{not:'deleted'}}},
      orderBy:[{createdAt:'desc'},{id:'desc'}],
      include:{file:{select:{id:true,headVersionId:true,defaultName:true,state:true,originProjectId:true,outputRole:true}},
        version:{select:{id:true,ordinal:true,filename:true,sha256:true,contentType:true,byteSize:true,createdAt:true}}}
    });
    return {folders:meta.libraryFolders??[],conversationVideoVersionId:meta.conversationVideoVersionId??null,
      refs:refs.map(ref=>({id:ref.id,role:ref.role,file:ref.file,version:ref.version,folder:meta.libraryLocations?.[ref.fileId]??''}))};
  }

  private async lockProject(tx:Tx,w:string,p:string) {
    const lock=await tx.contentProject.updateMany({where:{id:p,workspaceId:w,status:{not:'archived'},headRevisionId:{not:null}},data:{updatedAt:new Date()}});
    if(!lock.count)throw new NotFoundException('Active project not found.');
    return tx.contentProject.findUniqueOrThrow({where:{id:p},include:{headRevision:true}});
  }

  async generateImage(
    user: string,
    w: string,
    p: string,
    key: string,
    prompt: string,
    aspectRatio?: MaterialImageAspectRatio,
    referenceImageVersionId?: string
  ) {
    const attemptId = randomUUID();
    const reservation = await this.creator.command(
      user,
      w,
      'library.generate:' + p,
      key,
      { prompt, ...(aspectRatio ? { aspectRatio } : {}), ...(referenceImageVersionId ? { referenceImageVersionId } : {}) },
      async (tx) => {
        await this.lockProject(tx, w, p);
        return { attemptId };
      }
    ) as { attemptId: string };
    if (reservation.attemptId !== attemptId) throw new ConflictException('此生成请求已提交。请检查项目文件。');
    let referenceImage: { bytes: Buffer; contentType: string } | undefined;
    if (referenceImageVersionId) {
      const refVer = await this.db.fileVersion.findFirst({
        where: { id: referenceImageVersionId, file: { workspaceId: w, state: 'active' }, storageObject: { state: 'committed' } },
        select: { contentType: true, storageObject: { select: { key: true } } }
      });
      if (refVer) {
        const refBytes = await readFile(managedArtifactPath(w, refVer.storageObject.key)).catch(() => null);
        if (refBytes && refBytes.byteLength > 0) {
          referenceImage = { bytes: refBytes, contentType: refVer.contentType || 'image/jpeg' };
        }
      }
    }
    const rawBytes = await generateAtomflowMaterial(this.db, w, prompt, aspectRatio, referenceImage);
    const suffix = aspectRatio && aspectRatio !== '1:1' ? `-${aspectRatio.replace(':', 'x')}` : '';
    const filename = `atomflow-${attemptId}${suffix}`;
    if (rawBytes.length <= productionImageMaxBytes) {
      return this.upload(user,w,p,key,{}, {originalname:filename+'.png',buffer:rawBytes}, {prompt});
    }
    const directory = await mkdtemp(join(tmpdir(), 'maxsocial-atomflow-'));
    try {
      const source = join(directory, 'image.png');
      const output = join(directory, 'image.jpg');
      await writeFile(source, rawBytes);
      await promisify(execFile)('ffmpeg', ['-nostdin','-loglevel','error','-i',source,'-frames:v','1','-q:v','3',output], {timeout:30_000});
      const buffer = await readFile(output);
      if (buffer.length > productionImageMaxBytes) throw new BadRequestException('生成图片超过制作素材大小限制。');
      return await this.upload(user,w,p,key,{}, {originalname:filename+'.jpg',buffer}, {prompt});
    } finally {
      await rm(directory,{recursive:true,force:true});
    }
  }

  async upload(user:string,w:string,p:string,key:string,input:z.infer<typeof uploadFields>,upload:{originalname:string;buffer:Buffer}|undefined, generated?: {prompt:string}) {
    if(!upload?.buffer.length||upload.buffer.length>maxLibraryUploadBytes)throw new BadRequestException('Select a nonempty file up to 32 MiB.');
    const filename = (input.filename ? input.filename.normalize('NFC').trim() : decodeUploadFilename(upload.originalname));
    if(!filename||filename.length>160||unsafeName(filename))throw new BadRequestException('Invalid filename.');
    const bytes=upload.buffer;
    const [kind,contentType]=fileType(bytes,filename);
    if(input.githubSourceUrl && contentType!=='image/png')throw new BadRequestException('GitHub screenshots must be PNG files.');
    const sha256=createHash('sha256').update(bytes).digest('hex');
    return this.creator.command(user,w,'library.upload:'+p,key,{...input,filename,sha256},async tx=>{
      const project=await this.lockProject(tx,w,p), revision=project.headRevision!;
      const metadata=(project.stageMetadata??{}) as Prisma.InputJsonObject & LibraryMetadata;
      if(input.folder&& !metadata.libraryFolders?.includes(input.folder))throw new NotFoundException('Folder not found.');
      const storageKey=randomUUID();
      const file=input.fileId
        ? await tx.file.findFirst({where:{id:input.fileId,workspaceId:w,originProjectId:p,state:'active',outputRole:{startsWith:'library_'}},include:{headVersion:true}})
        : null;
      if(input.fileId&&(!file||file.headVersionId!==input.expectedHeadId||file.kind!==kind))throw new ConflictException('The file head or media type differs.');
      const current=file??await tx.file.create({data:{workspaceId:w,originProjectId:p,outputRole:'library_'+storageKey,kind,defaultName:filename}});
      const path=managedArtifactPath(w,storageKey);
      await mkdir(dirname(path),{recursive:true,mode:0o700});
      await writeFile(path,bytes,{flag:'wx',mode:0o600,flush:true});
      const object=await tx.storageObject.create({data:{workspaceId:w,backend:'creator_upload',key:storageKey,sha256,byteSize:bytes.length}});
      const version=await tx.fileVersion.create({data:{workspaceId:w,fileId:current.id,ordinal:(file?.headVersion?.ordinal??0)+1,
        parentVersionId:file?.headVersionId,storageObjectId:object.id,projectRevisionId:revision.id,filename,contentType,byteSize:bytes.length,sha256,
        media:{},provenance:generated ? {kind:'generated',provider:'atomflow',model:'gpt-image-2',prompt:generated.prompt,actorUserId:user} : input.githubSourceUrl
          ? {kind:'github_capture',sourceUrl:input.githubSourceUrl,actorUserId:user}
          : {kind:'user_upload',actorUserId:user},productionDigest:revision.productionDigest}});
      await tx.file.update({where:{id:current.id},data:{headVersionId:version.id,revision:{increment:1}}});
      const reference = await tx.fileReference.create({data:{workspaceId:w,projectId:p,fileId:current.id,versionId:version.id,role:'library_upload',ownerKey:'project:'+p}});
      if(input.kind==='cover'&&kind==='image'){
        await tx.asset.create({data:{workspaceId:w,projectId:p,source:'cover_upload',kind:'cover',filename,contentType,byteSize:bytes.length,
          storageMode:'creator_upload',storageUrl:`maxsocial-file-version://${version.id}`,role:'cover',reviewStatus:'approved',
          metadata:{fileId:current.id,fileVersionId:version.id,referenceId:reference.id}}});
      }
      if(input.folder!==undefined)await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,libraryLocations:{...metadata.libraryLocations,[current.id]:input.folder}}}});
      await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'project_library.upload',entityType:'FileVersion',entityId:version.id,metadata:{projectId:p,fileId:current.id,sha256}}});
      return {fileId:current.id,versionId:version.id,referenceId:reference.id,sha256};
    });
  }

  async change(user:string,w:string,p:string,key:string,input:z.infer<typeof libraryAction>) {
    return this.creator.command(user,w,'library.change:'+p,key,input,async tx=>{
      // Lock both projects in a stable order before inspecting references.
      const ids=input.action==='share'?[...new Set([p,input.destinationId])].sort():[p];
      let metadata:Prisma.InputJsonObject & LibraryMetadata={};
      for(const id of ids){
        const project=await this.lockProject(tx,w,id);
        if(id===p)metadata=(project.stageMetadata??{}) as typeof metadata;
      }
      if (input.action === 'reuse_asset') {
        const ref = await tx.fileReference.findFirst({where:{...reusableMediaScope(w),versionId:input.versionId}});
        if (!ref) throw new NotFoundException('Reusable asset version is unavailable.');
        await tx.fileReference.upsert({
          where:{projectId_versionId_role:{projectId:p,versionId:ref.versionId,role:'library_shared'}},
          create:{workspaceId:w,projectId:p,fileId:ref.fileId,versionId:ref.versionId,role:'library_shared',ownerKey:'project:'+p},
          update:{}
        });
      } else if (input.action === 'save_asset') {
        const ref = await tx.fileReference.findFirst({
          where: { workspaceId: w, projectId: p, versionId: input.versionId, file: { state: 'active' },
            role: { not: { startsWith: 'library_detached:' } }, version: { storageObject: { state: 'committed' } } }
        });
        if (!ref) throw new NotFoundException('An active project file version is required.');
        await tx.fileReference.upsert({
          where: { projectId_versionId_role: { projectId: p, versionId: ref.versionId, role: reusableRole } },
          create: { workspaceId: w, projectId: p, fileId: ref.fileId, versionId: ref.versionId, role: reusableRole, ownerKey: 'project:'+p },
          update: {}
        });
      } else if(input.action==='folder'){
        const parent=input.path.split('/').slice(0,-1).join('/');
        const folders=metadata.libraryFolders??[];
        if(parent&&!folders.includes(parent))throw new NotFoundException('Parent folder not found.');
        if(!folders.includes(input.path)&&folders.length>=250)throw new ConflictException('Folder limit reached.');
        await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,libraryFolders:[...new Set([...folders,input.path])].sort()}}});
      }else if(input.action==='conversation_video'){
        if(input.visible){
          const ref=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.versionId,
            role:'library_upload',file:{originProjectId:p,state:'active'},
            version:{contentType:'video/mp4',storageObject:{state:'committed'}}},select:{id:true}});
          if(!ref)throw new NotFoundException('An active project MP4 version is required.');
        }
        if(input.visible||metadata.conversationVideoVersionId===input.versionId){
          await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,
            conversationVideoVersionId:input.visible?input.versionId:null,
            conversationVideoAddedAt:input.visible
              ? (metadata.conversationVideoVersionId===input.versionId&&metadata.conversationVideoAddedAt)||new Date().toISOString()
              : null}}});
        }
      }else if(input.action==='review_conversation_video'){
        if(metadata.conversationVideoVersionId!==input.versionId)throw new ConflictException('The conversation video has changed. Reopen the project to review the current version.');
        if(input.decision==='changes_requested'&&!input.note)throw new BadRequestException('Describe the changes to make.');
        const ref=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.versionId,
          role:'library_upload',file:{originProjectId:p,state:'active'},
          version:{contentType:'video/mp4',storageObject:{state:'committed'}}},select:{id:true}});
        if(!ref)throw new NotFoundException('The conversation video is no longer available.');
        await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,
          conversationVideoReview:{versionId:input.versionId,decision:input.decision,note:input.note,reviewedAt:new Date().toISOString(),reviewedById:user}}}});
        const conversationId = (metadata as { primaryConversationId?: string }).primaryConversationId;
        if (conversationId && await tx.agentConversation.findFirst({ where: { id: conversationId, workspaceId: w, projectId: p }, select: { id: true } })) {
          await tx.agentConversationMessage.create({ data: { workspaceId: w, conversationId, role: 'user',
            content: input.decision === 'approved' ? '通过视频审核' : input.note,
            metadata: { interaction: true, actorUserId: user, videoVersionId: input.versionId } } });
        }
      }else if(input.action==='promote_final'){
        const project=await tx.contentProject.findUniqueOrThrow({where:{id:p},include:{headRevision:true}});
        if(!project.headRevision||project.confirmedRevisionId!==project.headRevisionId)throw new ConflictException('Confirm the current Brief before importing a final candidate.');
        const source=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.versionId,role:'library_upload',file:{originProjectId:p,state:'active'}},
          include:{file:true,version:{include:{storageObject:true}}}});
        if(!source||source.version.contentType!=='video/mp4'||source.version.storageObject.state!=='committed')throw new NotFoundException('An active uploaded MP4 version is required.');
        const media=await (this.injectedVideoProbe??probeVideo)(managedArtifactPath(w,source.version.storageObject.key));
        if(mediaOrientation(media)!=='vertical')throw new BadRequestException('The current short-video workflow requires a vertical final video.');
        if(input.showInConversation&&metadata.conversationVideoVersionId!==source.version.id)throw new ConflictException('当前对话样片已变化。');
        const showFinal = async (version: {id:string;fileId:string}) => {
          if (!input.showInConversation) return;
          await tx.fileReference.upsert({where:{projectId_versionId_role:{projectId:p,versionId:version.id,role:'library_upload'}},
            create:{workspaceId:w,projectId:p,fileId:version.fileId,versionId:version.id,role:'library_upload',ownerKey:'project:'+p,mode:'pinned'},update:{}});
          await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,conversationVideoVersionId:version.id,
            conversationVideoAddedAt:new Date().toISOString(),conversationVideoReview:null}}});
        };
        const requestKey=`operator-final:${p}:${source.version.id}:${project.headRevision.id}`;
        const previous=await tx.agentTask.findFirst({where:{workspaceId:w,requestKey:{in:[requestKey,`operator-final:${p}:${source.version.id}`]},
          input:{path:['projectRevisionId'],equals:project.headRevision.id}}});
        if(previous){
          const version=await tx.fileVersion.findFirst({where:{workspaceId:w,provenance:{path:['operatorImportTaskId'],equals:previous.id},file:{originProjectId:p,outputRole:'final_video'}}});
          if(!version)throw new ConflictException('The previous final import is incomplete.');
          if(!await tx.asset.findFirst({where:{workspaceId:w,projectId:p,agentTaskId:previous.id,metadata:{path:['fileVersionId'],equals:version.id}}}))
            await tx.asset.create({data:{workspaceId:w,projectId:p,agentTaskId:previous.id,source:'creator_file_version',kind:'video',filename:version.filename,
              contentType:version.contentType,byteSize:version.byteSize,storageMode:'creator_upload',storageUrl:`maxsocial-file-version://${version.id}`,
              role:'final_video',reviewStatus:'pending',metadata:{fileVersionId:version.id,projectRevisionId:project.headRevision.id,sourceFileVersionId:source.version.id}}});
          if(input.showInConversation&&(await tx.file.findUniqueOrThrow({where:{id:version.fileId}})).headVersionId!==version.id)throw new ConflictException('此成片候选已有新版，请在项目文件中选择当前版本。');
          await showFinal(version);
          return {ok:true,replayed:true,taskId:previous.id,fileVersionId:version.id};
        }
        const taskInput={source:'operator_final_import',sourceFileVersionId:source.version.id,projectRevisionId:project.headRevision.id,media};
        const inputDigest=canonicalDigest(taskInput), now=new Date();
        const task=await tx.agentTask.create({data:{workspaceId:w,projectId:p,kind:'media_pipeline',status:'completed',
          inputDigest,input:taskInput,result:{source:'operator_final_import',verifiedStorage:true},requestKey,startedAt:now,completedAt:now}});
        await tx.agentEvent.create({data:{workspaceId:w,taskId:task.id,level:'info',message:'Imported an operator-produced final candidate from an exact project FileVersion.',metadata:{sourceFileVersionId:source.version.id}}});
        const output=await tx.file.upsert({where:{workspaceId_originProjectId_outputRole:{workspaceId:w,originProjectId:p,outputRole:'final_video'}},
          create:{workspaceId:w,originProjectId:p,outputRole:'final_video',defaultName:source.version.filename,kind:'video'},update:{}});
        const parent=output.headVersionId?await tx.fileVersion.findUniqueOrThrow({where:{id:output.headVersionId}}):null;
        const version=await tx.fileVersion.create({data:{workspaceId:w,fileId:output.id,ordinal:(parent?.ordinal??0)+1,parentVersionId:parent?.id,
          storageObjectId:source.version.storageObjectId,projectRevisionId:project.headRevision.id,filename:source.version.filename,
          sha256:source.version.sha256,byteSize:source.version.byteSize,contentType:source.version.contentType,media,
          provenance:{kind:'user_upload',importKind:'operator_final_import',operatorImportTaskId:task.id,sourceFileId:source.fileId,sourceFileVersionId:source.version.id,actorUserId:user,rights:'internal_acceptance_only'},productionDigest:project.headRevision.productionDigest}});
        await tx.file.update({where:{id:output.id},data:{headVersionId:version.id,revision:{increment:1}}});
        await tx.fileReference.create({data:{workspaceId:w,projectId:p,fileId:output.id,versionId:version.id,role:'final_video',ownerKey:'project:'+p}});
        await tx.asset.create({data:{workspaceId:w,projectId:p,agentTaskId:task.id,source:'creator_file_version',kind:'video',
          filename:version.filename,contentType:version.contentType,byteSize:version.byteSize,storageMode:'creator_upload',
          storageUrl:`maxsocial-file-version://${version.id}`,role:'final_video',reviewStatus:'pending',
          metadata:{fileVersionId:version.id,projectRevisionId:project.headRevision.id,sourceFileVersionId:source.version.id}}});
        await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'creator_project.final_import',entityType:'FileVersion',entityId:version.id,
          metadata:{projectId:p,taskId:task.id,sourceFileVersionId:source.version.id,sha256:source.version.sha256}}});
        await showFinal(version);
        return {ok:true,taskId:task.id,fileVersionId:version.id};
      }else if(input.action==='share'){
        if(input.destinationId===p)throw new BadRequestException('Choose another project.');
        const source=await tx.fileReference.findFirst({where:{workspaceId:w,projectId:p,versionId:input.versionId,
          file:{originProjectId:p,state:'active'}},include:{file:true,version:{include:{storageObject:true}}}});
        if(!source||source.version.storageObject.state!=='committed')throw new NotFoundException('Shareable version not found.');
        await tx.file.update({where:{id:source.fileId},data:{revision:{increment:0}}});
        await tx.fileReference.upsert({where:{projectId_versionId_role:{projectId:input.destinationId,versionId:input.versionId,role:'library_shared'}},
          create:{workspaceId:w,projectId:input.destinationId,fileId:source.fileId,versionId:input.versionId,ownerKey:'project:'+input.destinationId,role:'library_shared'},update:{}});
      }else if(input.action==='unlink'){
        const ref=await tx.fileReference.findFirst({where:{id:input.referenceId,workspaceId:w,projectId:p,role:'library_shared'}});
        if(!ref)throw new NotFoundException('Shared reference not found.');
        await tx.file.update({where:{id:ref.fileId},data:{revision:{increment:0}}});
        await tx.fileReference.update({where:{id:ref.id},data:{role:'library_detached:'+ref.id}});
      }else{
        const file=await tx.file.findFirst({where:{id:input.fileId,workspaceId:w,originProjectId:p,outputRole:{startsWith:'library_'},state:{not:'deleted'}}});
        if(!file)throw new NotFoundException('Editable upload not found.');
        await tx.file.update({where:{id:file.id},data:{revision:{increment:0}}});
        if(input.action==='move'){
          if(input.folder&&!metadata.libraryFolders?.includes(input.folder))throw new NotFoundException('Folder not found.');
          await tx.contentProject.update({where:{id:p},data:{stageMetadata:{...metadata,libraryLocations:{...metadata.libraryLocations,[file.id]:input.folder}}}});
        }else{
          if(input.action==='delete'){
            if(file.state!=='archived')throw new ConflictException('Archive the file before deleting.');
            const retained=await tx.fileReference.findFirst({where:{fileId:file.id,AND:[{NOT:{projectId:p,role:'library_upload'}},{NOT:{role:{startsWith:'library_detached:'}}}]}});
            if(retained||await tx.reviewDecision.findFirst({where:{fileVersion:{fileId:file.id}}}))throw new ConflictException('A shared reference, production input or review protects this file.');
          }
          await tx.file.update({where:{id:file.id},data:{state:input.action==='restore'?'active':input.action==='archive'?'archived':'deleted',revision:{increment:1}}});
        }
      }
      await tx.auditEvent.create({data:{workspaceId:w,actorUserId:user,action:'project_library.'+input.action,entityType:'ContentProject',entityId:p,metadata:input}});
      return {ok:true};
    });
  }
}
