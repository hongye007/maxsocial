import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Prisma } from '@maxsocial/db';
import { productionImageMaxBytes } from '@maxsocial/shared';
import { managedArtifactPath } from '../projects/managed-artifacts.js';

const eligibleRoles = ['library_upload', 'library_shared', 'github_material', ...Array.from({length:6}, (_, i) => 'image_' + (i + 1))];
const imageTypes = ['image/png', 'image/jpeg'];
type Tx = Prisma.TransactionClient;
export type MaterialPin = { fileId:string; fileVersionId:string; referenceId:string; sha256:string };

function eligible(workspaceId:string, projectId:string): Prisma.FileReferenceWhereInput {
  return { workspaceId, projectId, role:{in:eligibleRoles}, file:{state:'active'}, version:{
    contentType:{in:imageTypes}, byteSize:{lte:productionImageMaxBytes},
    storageObject:{state:'committed',backend:{in:['creator_upload','managed_artifact']}}
  }};
}

export async function listProductionMaterials(db:Pick<Tx,'fileReference'>, w:string, p:string) {
  const refs=await db.fileReference.findMany({where:eligible(w,p),orderBy:[{createdAt:'desc'},{id:'desc'}],
    include:{version:{select:{id:true,filename:true,ordinal:true,byteSize:true,contentType:true,provenance:true}}}});
  return [...new Map(refs.map(ref=>{
    const {provenance,...version}=ref.version;
    const githubSourceUrl=ref.role==='github_material' ? (provenance as {githubSourceUrl?:unknown}|null)?.githubSourceUrl : undefined;
    const githubCaptureName=ref.role==='github_material' && !githubSourceUrl && version.filename.startsWith('github-') ? version.filename : undefined;
    return [ref.versionId,{...version,shared:ref.role==='library_shared',
      ...(typeof githubSourceUrl==='string'?{githubSourceUrl}:{}),...(githubCaptureName?{githubCaptureName}:{})}] as const;
  })).values()];
}

export async function loadProductionImages(tx:Tx,w:string,p:string,ids:string[]) {
  const refs=await tx.fileReference.findMany({where:{...eligible(w,p),versionId:{in:ids}},orderBy:{id:'asc'},
    include:{version:{include:{storageObject:true}}}});
  return Promise.all(ids.map(async id=>{
    const ref=refs.find(row=>row.versionId===id);
    if(!ref)throw new ConflictException('An image version is unavailable in this project. Refresh and select materials again.');
    const {version}=ref;
    const bytes=await readFile(managedArtifactPath(w,version.storageObject.key)).catch(()=>null);
    if(!bytes||bytes.length!==version.byteSize||createHash('sha256').update(bytes).digest('hex')!==version.sha256) {
      throw new ConflictException('The selected image failed its integrity check.');
    }
    const pin:MaterialPin={fileId:ref.fileId,fileVersionId:id,referenceId:ref.id,sha256:version.sha256};
    return {pin,encoded:bytes.toString('base64'),contentType:version.contentType};
  }));
}

// Caller locks the consuming project first, matching library unlink/share lock order.
export async function retainProductionImages(tx:Tx,w:string,p:string,pins:MaterialPin[]) {
  for(const fileId of [...new Set(pins.map(pin=>pin.fileId))].sort()){
    const lock=await tx.file.updateMany({where:{id:fileId,workspaceId:w,state:'active'},data:{revision:{increment:0}}});
    if(!lock.count)throw new ConflictException('A selected image was archived. Prepare a new production plan.');
  }
  for(const pin of new Map(pins.map(pin=>[pin.fileVersionId,pin])).values()){
    const ref=await tx.fileReference.findFirst({where:{...eligible(w,p),id:pin.referenceId,fileId:pin.fileId,versionId:pin.fileVersionId,
      AND:{version:{sha256:pin.sha256}}}});
    if(!ref)throw new ConflictException('A selected image reference changed. Prepare a new production plan.');
    await tx.fileReference.upsert({where:{projectId_versionId_role:{projectId:p,versionId:pin.fileVersionId,role:'library_production_pin'}},
      create:{workspaceId:w,projectId:p,fileId:pin.fileId,versionId:pin.fileVersionId,role:'library_production_pin',ownerKey:'project:'+p},update:{}});
  }
}
