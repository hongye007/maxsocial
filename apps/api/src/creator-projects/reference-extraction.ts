import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extractionProposalSchema, extractionTaskSchema, extractionQaSchema, referenceExtractionCapability,
  extractionApprovalSchema, skillPackageManifestSchema, reusableVisualPinSchema, reusableVisualSelectionSchema, type ExtractionTask } from '@maxsocial/shared';
import { canonicalDigest } from './creator-contract.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { readDefaultCli, readCliModels } from '../local-runtime/default-cli.js';
import { runtimeCanClaimPreferredProvider } from '../local-runtime/local-runtime.service.js';

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function extractionRuntime(tx: Prisma.TransactionClient, w: string, skillVersionId?: string) {
  const skills = await tx.skill.findMany({where: {workspaceId: w, source: 'package_registry'}, include: {versions: true}});
  const installed = skills.flatMap(skill => {
    const meta = skill.metadata as {active?: boolean; runtimeId?: string; activeVersionId?: string} | null;
    const version = skill.versions.find(v => v.id === (skillVersionId ?? meta?.activeVersionId));
    const manifest = skillPackageManifestSchema.safeParse(version?.manifest);
    return meta?.active && version && manifest.success && manifest.data.source.repository.toLowerCase() === 'juneyaooo/rea-video'
      ? [{version, manifest: manifest.data, runtimeId: meta.runtimeId}] : [];
  })[0];
  if (!installed) throw new ConflictException('请先通过全局助手安装 JuneYaooo/rea-video。');
  const provider = await readDefaultCli(tx, w);
  if(provider && !['codex_cli','claude_cli'].includes(provider))throw new ConflictException('参考视频的看图复核目前支持 Codex 或 Claude，请在 CLI 设置中选择可用提供方。');
  const runtime = await tx.agentRuntime.findFirst({where: {id: installed.runtimeId ?? '', workspaceId: w, status: 'online',
    disabledAt: null, lastHeartbeatAt: {gt: new Date(Date.now() - 90000)}}});
  if (!provider || !runtime || !Array.isArray(runtime.capabilities) || !runtime.capabilities.includes(referenceExtractionCapability)
    || !runtimeCanClaimPreferredProvider(runtime, provider)) throw new ConflictException('请连接支持参考视频提取的 Runtime 和可用 CLI。');
  return {...installed, runtime, provider};
}
export async function queueExtraction(tx: Prisma.TransactionClient, w: string, id: string, action: ExtractionTask['action'],
  userId: string, instructions = '') {
  // Serialize confirmation/refinement so a stale click cannot authorize a newer proposal.
  const rows = await tx.$queryRaw<Array<{id: string}>>`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('提取记录不存在。');
  const row = await tx.referenceExtraction.findUniqueOrThrow({where: {id}, include: {sourceVersion: true, project: true}});
  if (row.project.status === 'archived') throw new ConflictException('项目已归档。');
  if (row.taskId && await tx.agentTask.count({where: {id: row.taskId, status: {in: ['pending','claimed','running','cancel_requested']}}}))
    throw new ConflictException('上一步仍在执行，请等待结果。');
  const installed = await extractionRuntime(tx, w, row.skillVersionId);
  const generation = row.generation + 1;
  const request = {id, generation, action,
    source: {versionId: row.sourceVersionId, sha256: row.sourceSha256, byteSize: row.sourceVersion.byteSize,
      contentType: row.sourceVersion.contentType, filename: row.sourceVersion.filename},
    skill: {versionId: installed.version.id, source: installed.manifest.source, entrySha256: installed.manifest.entrySha256}, instructions,
    ...(action !== 'analyze' ? {proposal: row.proposal} : {}),
    ...(action === 'produce' ? {proposalDigest: row.approvedDigest, selectedIds: row.selectedIds} : {})} as ExtractionTask;
  if (action === 'produce') {
    if (!row.approvedBy || row.approvedDigest !== row.proposalDigest || canonicalDigest(row.proposal) !== row.approvedDigest)
      throw new ConflictException('提取方案尚未确认或已变更。');
    const renderers = await tx.skill.findMany({where: {workspaceId: w, source: 'package_registry'}, include: {versions: true}});
    for (const renderer of renderers) {
      const meta = renderer.metadata as {active?: boolean; runtimeId?: string; activeVersionId?: string}|null;
      const version = renderer.versions.find(v => v.id === meta?.activeVersionId);
      const manifest = skillPackageManifestSchema.safeParse(version?.manifest);
      if (meta?.active && meta.runtimeId === installed.runtime.id && manifest.success && manifest.data.adapter === 'shotcraft') {
        request.renderer = manifest.data.source; break;
      }
    }
    if (!request.renderer) throw new ConflictException('样片需要同一 Runtime 已安装的 Shotcraft Remotion 执行环境。');
  }
  extractionTaskSchema.parse(request);
  const digest = canonicalDigest(request);
  const grant = await tx.capabilityGrant.create({data: {workspaceId: w, projectId: row.projectId,
    subjectUserId: userId, runtimeId: installed.runtime.id, planDigest: digest, expiresAt: new Date(Date.now()+86400000),
    resources: json({referenceExtraction: request, purpose: action === 'produce' ? 'internal_asset_samples' : 'read_reference_analysis', publish: false})}});
  const task = await tx.agentTask.create({data: {workspaceId: w, projectId: row.projectId, conversationId:row.conversationId,
    projectRevisionId: row.project.headRevisionId, kind: 'local_cli_agent', capabilityGrantId: grant?.id, inputDigest: digest,
    input: json({targetRuntimeId: installed.runtime.id, preferredProviderId: installed.provider, cliModels: await readCliModels(tx,w),
      referenceExtraction: request})}});
  await tx.referenceExtraction.update({where: {id}, data: {generation, taskId: task.id, failureReason: null,
    status: action === 'produce' ? 'producing' : 'analyzing', ...(action !== 'produce' ? {approvedBy: null, approvedDigest: null} : {})}});
  await tx.contentProject.update({where:{id:row.projectId},data:{status:'generating',currentStage:action==='produce'?'reference_samples':'reference_analysis'}});
  await tx.auditEvent.create({data: {workspaceId: w, actorUserId: userId, action: 'reference_extraction.'+action+'_requested',
    entityType: 'ReferenceExtraction', entityId: id, metadata: {taskId: task.id, generation, inputDigest: digest,
      sourceSha256: row.sourceSha256, skillVersionId: row.skillVersionId}}});
  return {id, taskId: task.id};
}

type Artifact = {id: string; runId: string|null; storageUrl: string|null; filename: string; contentType: string; byteSize: number;
  kind: string; metadata: Prisma.JsonValue|null};
export async function finishReferenceExtraction(tx: Prisma.TransactionClient,
  task: {id: string; workspaceId: string; projectId: string|null; projectRevisionId: string|null; input: Prisma.JsonValue; activeRunId: string|null;
    inputDigest: string|null; capabilityGrantId: string|null}, status: string, result: unknown, artifacts: Artifact[], failureReason?: string|null) {
  const raw = (task.input as {referenceExtraction?: unknown}).referenceExtraction;
  if (!raw) return;
  const request = extractionTaskSchema.parse(raw);
  await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${request.id} AND "workspaceId"=${task.workspaceId} FOR UPDATE`;
  const row = await tx.referenceExtraction.findFirst({where: {id: request.id, workspaceId: task.workspaceId, projectId: task.projectId!,
    taskId: task.id, generation: request.generation}, include: {project: true}});
  if (!row || row.project.status === 'archived' || row.sourceVersionId !== request.source.versionId || row.skillVersionId !== request.skill.versionId ||
    row.sourceSha256 !== request.source.sha256 || task.inputDigest !== canonicalDigest(request))
    throw new ConflictException('提取任务已过期或输入版本不符。');
  if (status !== 'completed') {
    await tx.referenceExtraction.update({where: {id: row.id}, data: {status: 'failed', failureReason: failureReason ?? '执行未完成。'}});
    await tx.contentProject.update({where:{id:row.projectId},data:{status:'failed',currentStage:'reference_error'}}); return;
  }
  const output = result as {proposal?: unknown; qa?: unknown; proposalDigest?: string};
  const proposal = request.action === 'produce' ? request.proposal! : extractionProposalSchema.parse(output.proposal);
  const qa = request.action === 'produce' ? extractionQaSchema.parse(output.qa) : null;
  const grant = await tx.capabilityGrant.findFirst({where: {id: task.capabilityGrantId ?? '', workspaceId: task.workspaceId,
    projectId: task.projectId!, runtimeId: (task.input as {targetRuntimeId:string}).targetRuntimeId, status: 'active', expiresAt: {gt: new Date()}, planDigest: task.inputDigest!}});
  if(!grant || canonicalDigest((grant.resources as {referenceExtraction:unknown}).referenceExtraction)!==task.inputDigest)
    throw new BadRequestException('提取交付与执行授权不符。');
  if (request.action === 'produce') {
    if (row.approvedDigest !== request.proposalDigest || output.proposalDigest !== row.approvedDigest ||
      !qa?.passed || qa.checks.length !== request.selectedIds!.length || request.selectedIds!.some(id => !qa.checks.some(c => c.assetId === id && c.passed && !c.findings.length)))
      throw new BadRequestException('确认范围、样片或对照验收不完整，不能入库。');
  }
  const refs: Record<string, {fileId:string;versionId:string;referenceId:string;sha256:string}> = {};
  const expected = request.action === 'produce' ? ['bundle','qa',...request.selectedIds!.flatMap(id=>['sample:'+id,'comparison:'+id,'variation:'+id])]
    : ['breakdown','storyboard','proposal','review'];
  if (artifacts.length !== expected.length) throw new BadRequestException('提取产物数量不符。');
  for (const artifact of artifacts) {
    const meta = (artifact.metadata as {referenceExtraction?: {id:string; role:string; sha256:string; media?:Prisma.InputJsonValue}}|null)?.referenceExtraction;
    if (!meta || meta.id !== row.id || !expected.includes(meta.role) || refs[meta.role] ||
      artifact.runId !== task.activeRunId || artifact.storageUrl !== `maxsocial-artifact://${artifact.id}`)
      throw new BadRequestException('提取产物不属于当前任务。');
    const bytes = await readFile(managedArtifactPath(task.workspaceId,artifact.id));
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== artifact.byteSize || digest !== meta.sha256) throw new BadRequestException('提取产物校验失败。');
    const videoRole=/^(sample|comparison|variation):/.test(meta.role);
    if ((videoRole && (artifact.kind!=='video' || artifact.contentType!=='video/mp4' || bytes.subarray(4,8).toString()!=='ftyp')) ||
      (meta.role==='bundle' && (artifact.contentType!=='application/gzip' || bytes[0]!==0x1f || bytes[1]!==0x8b)) ||
      (['qa','proposal','breakdown','review'].includes(meta.role) && artifact.contentType!=='application/json') ||
      (meta.role==='storyboard' && (artifact.contentType!=='image/jpeg' || bytes[0]!==0xff || bytes[1]!==0xd8)))
      throw new BadRequestException('提取产物媒体类型不符。');
    if (meta.role === 'proposal' && canonicalDigest(JSON.parse(bytes.toString())) !== canonicalDigest(proposal)) throw new BadRequestException('方案文件不符。');
    if (meta.role === 'qa' && canonicalDigest(JSON.parse(bytes.toString())) !== canonicalDigest(qa)) throw new BadRequestException('验收文件不符。');
    const file = await tx.file.create({data: {workspaceId: task.workspaceId, originProjectId: task.projectId!,
      outputRole: 'reference:'+row.id+':'+request.generation+':'+meta.role, defaultName: artifact.filename, kind: artifact.kind}});
    const object = await tx.storageObject.create({data: {workspaceId: task.workspaceId, backend: 'managed_artifact', key: artifact.id,
      sha256: digest, byteSize: bytes.length}});
    const version = await tx.fileVersion.create({data: {workspaceId: task.workspaceId, fileId: file.id, ordinal: 1,
      storageObjectId: object.id, agentArtifactId: artifact.id, taskId: task.id, runId: artifact.runId,
      projectRevisionId: task.projectRevisionId!, filename: artifact.filename, sha256: digest, byteSize: bytes.length,
      contentType: artifact.contentType, media: meta.media ?? {}, productionDigest: task.inputDigest!,
      provenance: json({extractionId: row.id, sourceVersionId: row.sourceVersionId, sourceSha256: row.sourceSha256,
        skillVersionId: row.skillVersionId, role: meta.role, rights: 'internal_reference_learning'})}});
    await tx.file.update({where: {id: file.id}, data: {headVersionId: version.id}});
    const ref = await tx.fileReference.create({data: {workspaceId: task.workspaceId, projectId: task.projectId!, fileId: file.id,
      versionId: version.id, ownerKind: 'project', ownerKey: 'project:'+task.projectId, role: 'reference_'+row.id+':'+meta.role, mode: 'pinned'}});
    refs[meta.role] = {fileId: file.id, versionId: version.id, referenceId: ref.id, sha256: digest};
  }
  if (request.action === 'produce') for (const item of proposal.items.filter(i=>request.selectedIds!.includes(i.id))) {
    const configuration = {item, engine: 'remotion', entry: 'src/ReusableScene.tsx', export: 'ReusableScene',
      props: {assetId: item.id}, compatibility: ['shotcraft'], source: {versionId: row.sourceVersionId, sha256: row.sourceSha256,
        segment: item.source}, extractionSkillVersionId: row.skillVersionId, proposalDigest: row.approvedDigest};
    const asset = await tx.visualAsset.create({data: {workspaceId: task.workspaceId, kind: item.kind, name: item.name}});
    await tx.visualAssetVersion.create({data: {workspaceId: task.workspaceId, assetId: asset.id, extractionId: row.id,
      itemId: item.id, version: '1.0.0', digest: canonicalDigest({configuration, bundle: refs.bundle!.sha256}), configuration: json(configuration),
      files: json({preview: refs['sample:'+item.id], comparison: refs['comparison:'+item.id], variation: refs['variation:'+item.id], bundle: refs.bundle, qa: refs.qa}), qa: json(qa)}});
  }
  await tx.referenceExtraction.update({where: {id: row.id}, data: {status: request.action === 'produce' ? 'ready' : 'awaiting_confirmation',
    proposal: json(proposal), proposalDigest: canonicalDigest(proposal), result: json({files: refs, qa}), failureReason: null}});
  await tx.contentProject.update({where:{id:row.projectId},data:{status:request.action==='produce'?'reviewing':'editing',currentStage:request.action==='produce'?'reference_assets':'reference_proposal'}});
  if(row.conversationId&&!await tx.agentConversationMessage.findFirst({where:{workspaceId:task.workspaceId,conversationId:row.conversationId,taskId:task.id,role:'assistant'}})){
    await tx.agentConversationMessage.create({data:{workspaceId:task.workspaceId,conversationId:row.conversationId,taskId:task.id,role:'assistant',
      content:qa?.summary??proposal.summary,metadata:json({source:'reference_extraction',referenceExtraction:{id:row.id,proposalDigest:canonicalDigest(proposal),proposal},...(qa?{qa}:{})})}});
  }

  await tx.auditEvent.create({data: {workspaceId: task.workspaceId, actorUserId: row.approvedBy,
    action: request.action === 'produce' ? 'reference_extraction.assets_registered' : 'reference_extraction.proposal_ready',
    entityType: 'ReferenceExtraction', entityId: row.id, metadata: {taskId: task.id, generation: row.generation,
      proposalDigest: canonicalDigest(proposal), assets: request.selectedIds ?? []}}});
}

export async function reusableVisualCatalog(tx: Pick<Prisma.TransactionClient,'visualAsset'>, w: string) {
  const assets = await tx.visualAsset.findMany({where: {workspaceId:w,active:true},include:{versions:{orderBy:{createdAt:'desc'},take:1,
    include:{extraction:{select:{sourceVersion:{select:{filename:true}}}}}}}});
  return assets.flatMap(asset => asset.versions.map(version => ({id:asset.id,kind:asset.kind,name:asset.name,versionId:version.id,
    version:version.version,digest:version.digest,configuration:version.configuration,files:version.files,qa:version.qa,
    sourceName:version.extraction.sourceVersion.filename,source:'reference_extraction'})));
}

export async function pinReusableVisualAssets(tx: Prisma.TransactionClient,w:string,projectId:string,selections:unknown,adapter?:string) {
  const chosen=reusableVisualSelectionSchema.parse(selections??[]);
  if(!chosen.length)return [];
  if(adapter!=='shotcraft'&&adapter!=='maxsocial-html')throw new ConflictException('参考视频提取资产需要兼容的 HTML / Shotcraft 制作 Skill。');
  if(new Set(chosen.map(c=>c.versionId)).size!==chosen.length)throw new BadRequestException('重复的视觉资产版本。');
  const pins=[];
  for(const choice of chosen){
    const version=await tx.visualAssetVersion.findFirst({where:{id:choice.versionId,workspaceId:w,asset:{workspaceId:w,active:true}},include:{asset:true}});
    const files=version?.files as {bundle:{fileId:string;versionId:string;referenceId:string;sha256:string}}|null;
    if(!version || !files?.bundle || !(version.qa as {passed?:boolean}).passed ||
      version.digest!==canonicalDigest({configuration:version.configuration,bundle:files.bundle.sha256}))
      throw new ConflictException('所选视觉资产未通过验收、已停用或版本不符。');
    const bundle=await tx.fileVersion.findFirst({where:{id:files.bundle.versionId,workspaceId:w,sha256:files.bundle.sha256,
      byteSize:{lte:32*1024*1024},file:{state:'active'},storageObject:{state:'committed'},
      references:{some:{id:files.bundle.referenceId,workspaceId:w,ownerKind:'project',role:'reference_'+version.extractionId+':bundle'}}}});
    if(!bundle)throw new ConflictException('视觉资产工程文件不可用。');
    const ref=await tx.fileReference.upsert({where:{projectId_versionId_role:{projectId,versionId:bundle.id,role:'reusable_visual_bundle'}},
      create:{workspaceId:w,projectId,fileId:bundle.fileId,versionId:bundle.id,role:'reusable_visual_bundle',ownerKind:'project',ownerKey:'project:'+projectId},update:{}});
    pins.push(reusableVisualPinSchema.parse({versionId:version.id,digest:version.digest,kind:version.asset.kind,name:version.asset.name,reason:choice.reason,
      configuration:version.configuration,bundle:{...files.bundle,referenceId:ref.id,byteSize:bundle.byteSize}}));
  }
  return pins;
}

export async function approveReferenceExtraction(tx:Prisma.TransactionClient,w:string,id:string,user:string,value:unknown){
  const input=extractionApprovalSchema.parse(value);
  await tx.$queryRaw`SELECT id FROM "ReferenceExtraction" WHERE id=${id} AND "workspaceId"=${w} FOR UPDATE`;
  const row=await tx.referenceExtraction.findFirst({where:{id,workspaceId:w}});
  const plan=row?.proposal as {items?:Array<{id:string}>}|null;
  if(!row||!['awaiting_confirmation','failed'].includes(row.status)||input.proposalDigest!==row.proposalDigest||
    new Set(input.selectedIds).size!==input.selectedIds.length||input.selectedIds.some(id=>!plan?.items?.some(i=>i.id===id)))
    throw new ConflictException('请确认当前版本的提取项。');
  await tx.referenceExtraction.update({where:{id},data:{approvedDigest:row.proposalDigest,approvedBy:user,selectedIds:input.selectedIds}});
  return queueExtraction(tx,w,id,'produce',user);
}
