import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { motionSkillCandidate, motionSkillCapability, skillPackageManifestSchema, skillPackageRepository, skillPackageCapability, skillPackageAssetPreview, usableSkillPackageAssets } from '@maxsocial/shared';
import { canonicalDigest } from '../creator-projects/creator-contract.js';
import { runtimeCanClaimPreferredProvider } from './local-runtime.service.js';
import { readDefaultCli, readCliModels } from './default-cli.js';

export async function resolveSkillPackage(url: string) {
  const source = skillPackageRepository(url);
  if (!source) throw new BadRequestException('请提供公开 GitHub Skill 仓库地址。');
  const response = await fetch(`https://api.github.com/repos/${source.repository}/commits/HEAD`, {
    headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000), redirect: 'error'
  });
  if (!response.ok) throw new BadRequestException('无法读取公开仓库版本，请稍后重试。');
  const body = await response.json() as { sha?: string };
  if (!body.sha || !/^[a-f0-9]{40}$/.test(body.sha)) throw new BadRequestException('仓库版本无效。');
  return { ...source, commit: body.sha };
}
export async function finishSkillPackage(tx: Prisma.TransactionClient, task: { id: string; workspaceId: string; runtimeId: string | null; input: Prisma.JsonValue }, result: unknown) {
  const request = (task.input as { skillPackage?: { action: string; source: unknown; actorUserId: string } }).skillPackage;
  if (!request) return;
  if (request.action !== 'install') return;
  const manifest = skillPackageManifestSchema.parse((result as { manifest?: unknown }).manifest);
  if (canonicalDigest(manifest.source) !== canonicalDigest(request.source)) throw new BadRequestException('Skill 安装版本与任务不一致。');
  await tx.workspace.update({where:{id:task.workspaceId},data:{updatedAt:new Date()}});
  const slug = 'package-' + manifest.source.id;
  const existing = await tx.skill.findUnique({ where: { workspaceId_slug: { workspaceId: task.workspaceId, slug } } });
  if (existing && existing.source !== 'package_registry') throw new ConflictException('Skill 安装标识已占用。');
  const skill = await tx.skill.upsert({ where: { workspaceId_slug: { workspaceId: task.workspaceId, slug } },
    create: { workspaceId: task.workspaceId, slug, source: 'package_registry', name: manifest.analysis.name,
      description: manifest.analysis.description, content: 'Versioned installed Skill package', tags: manifest.analysis.capabilities.map(item => item.id),
      metadata: { active: true, runtimeId: task.runtimeId, installTaskId: task.id } },
    update: { name: manifest.analysis.name, description: manifest.analysis.description,
      metadata: { active: true, runtimeId: task.runtimeId, installTaskId: task.id } } });
  const version = await tx.skillVersion.upsert({ where: { skillId_version: { skillId: skill.id, version: manifest.source.commit } },
    create: { workspaceId: task.workspaceId, skillId: skill.id, version: manifest.source.commit,
      manifest: manifest as unknown as Prisma.InputJsonObject, manifestDigest: canonicalDigest(manifest), trust: 'installed_package' }, update: {} });
  if (version.manifestDigest !== canonicalDigest(manifest)) throw new ConflictException('同一 Skill 版本的安装清单发生变化。');
  await tx.skill.update({where:{id:skill.id},data:{metadata:{active:true,runtimeId:task.runtimeId,installTaskId:task.id,activeVersionId:version.id}}});
  for (const asset of usableSkillPackageAssets(manifest).filter(item => item.kind !== 'motion')) {
    const template = await tx.template.upsert({ where: { workspaceId_key: { workspaceId: task.workspaceId, key: `package:${manifest.source.id}:${asset.id}` } },
      create: { workspaceId: task.workspaceId, skillId: skill.id, key: `package:${manifest.source.id}:${asset.id}`, name: asset.name }, update: {} });
    await tx.templateVersion.upsert({ where: { templateId_version: { templateId: template.id, version: manifest.source.commit } },
      create: { workspaceId: task.workspaceId, templateId: template.id, skillVersionId: version.id, version: manifest.source.commit,
        configuration: { ...asset, source: manifest.source }, digest: canonicalDigest(asset) }, update: {} });
  }
  await tx.auditEvent.create({ data: { workspaceId: task.workspaceId, actorUserId: request.actorUserId, action: 'skill_package.installed',
    entityType: 'SkillVersion', entityId: version.id, metadata: { taskId: task.id, runtimeId: task.runtimeId, commit: manifest.source.commit,
      bindings: { capabilities: manifest.analysis.capabilities.map(item => item.id), assets: usableSkillPackageAssets(manifest).map(item => ({ id: item.id, kind: item.kind })) } } } });
}
export async function queueSkillPackage(tx: Prisma.TransactionClient, userId: string, workspaceId: string, source: Awaited<ReturnType<typeof resolveSkillPackage>>) {
  await tx.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
  const current = await tx.agentTask.findFirst({ where: { workspaceId, status: { in: ['pending','running','claimed','cancel_requested'] },
    input: { path: ['skillPackage','source','id'], equals: source.id } } });
  if (current) return current;
  const runtimes = await tx.agentRuntime.findMany({ where: { workspaceId, disabledAt: null, status: 'online', lastHeartbeatAt: { gt: new Date(Date.now()-90000) } }, orderBy: { lastHeartbeatAt: 'desc' } });
  const provider = await readDefaultCli(tx,workspaceId);
  const runtime = runtimes.find(item => Array.isArray(item.capabilities) && item.capabilities.includes(skillPackageCapability) && runtimeCanClaimPreferredProvider(item,provider));
  if (!runtime || !provider) throw new ConflictException('请连接支持 Skill 安装分析的执行服务，并选择默认 CLI。');
  const task = await tx.agentTask.create({ data: { workspaceId, kind: 'local_cli_agent', input: {
    targetRuntimeId: runtime.id, preferredProviderId: provider, cliModels: await readCliModels(tx,workspaceId),
    skillPackage: { action: 'install', source, actorUserId: userId }
  } } });
  await tx.auditEvent.create({ data: { workspaceId, actorUserId:userId, action:'skill_package.install_requested',entityType:'AgentTask',entityId:task.id,
    metadata:{source} } });
  return task;
}

export async function creativeSkillCandidates(tx:Pick<Prisma.TransactionClient,'skill'>,workspaceId:string,runtimeId:string) {
  const skills=await tx.skill.findMany({where:{workspaceId,source:'package_registry'},include:{versions:{orderBy:{createdAt:'desc'},take:20}}});
  return skills.flatMap(skill=>{
    const metadata=skill.metadata as {active?:boolean;runtimeId?:string;activeVersionId?:string}|null;
    const version=skill.versions.find(v=>v.id===metadata?.activeVersionId)??skill.versions[0];
    const parsed=skillPackageManifestSchema.safeParse(version?.manifest);
    if(!metadata?.active||metadata.runtimeId!==runtimeId||!version||!parsed.success||!['shotcraft','lemo'].includes(parsed.data.adapter)||parsed.data.dependencies.some(dep=>!dep.available))return [];
    const manifest=parsed.data;
    return [{id:manifest.source.id,skillVersionId:version.id,commit:manifest.source.commit,entrySha256:manifest.entrySha256,
      name:manifest.analysis.name,description:manifest.analysis.description,adapter:manifest.adapter,capabilities:manifest.analysis.capabilities,
      styles:usableSkillPackageAssets(manifest).filter(asset=>asset.kind!=='motion').map(asset=>({id:asset.id,name:asset.name,description:asset.description.slice(0,160),previewUrl:skillPackageAssetPreview(manifest.source,asset)})),
      source:manifest.source}];
  });
}

/** Built-in maxsocial-motion production Skill is enabled by default whenever an online Runtime supports it. */
export async function motionSkillEnabled(_tx:Pick<Prisma.TransactionClient,'systemSetting'>,_workspaceId:string,runtime:{capabilities?:unknown}|null|undefined) {
  return Boolean(runtime && Array.isArray(runtime.capabilities) && runtime.capabilities.includes(motionSkillCapability));
}
export async function motionSkillCandidates(tx:Pick<Prisma.TransactionClient,'systemSetting'>,workspaceId:string,runtime:{capabilities?:unknown}|null|undefined) {
  return await motionSkillEnabled(tx,workspaceId,runtime) ? [motionSkillCandidate()] : [];
}

