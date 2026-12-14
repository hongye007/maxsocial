import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import type { ChannelPlatform } from '@maxsocial/shared';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import {
  buildPlatformCopyStyles,
  createManagedPlatformDraft,
  type ManagedCreatorBrief,
  type ReleaseVideoContext
} from '../projects/creator-release-compat.js';
import { canonicalDigest } from './creator-contract.js';
import { checkReleaseMaterials, checkReleaseVideo } from './release-video-check.js';
import { fileDependencyDigest } from './creator-files.js';
import { isPackageFrozen } from '../publishing/release-freeze.js';
import { finalizeWork } from '../projects/work-finalization.js';

export const conversationReleaseHold = 'project_release_hold';
type ReleasePin = { packageId: string; videoVersionId: string; revisionId: string; conversationId: string;
  variants: Array<{ id: string; versionId: string }>; sourceDigest: string };
type Metadata = { primaryConversationId?: string; conversationVideoVersionId?: string;
  conversationVideoReview?: { versionId: string; decision: string; reviewedAt?: string };
  conversationRelease?: ReleasePin };
export function isConversationReleasePackage(checklist: unknown) {
  return Array.isArray(checklist) && checklist.some(item => item?.key === 'external_delivery_held');
}

function extractReleaseVideoContext(taskInput: unknown): ReleaseVideoContext | undefined {
  const input = taskInput && typeof taskInput === 'object' ? taskInput as {
    remotionProduction?: { title?: unknown; narration?: unknown; sources?: unknown };
  } : undefined;
  const prod = input?.remotionProduction;
  if (!prod || typeof prod !== 'object') return undefined;
  const title = typeof prod.title === 'string' ? prod.title.trim() : undefined;
  const narration = Array.isArray(prod.narration)
    ? prod.narration.filter((line): line is string => typeof line === 'string' && line.trim().length > 0)
    : undefined;
  const sources = Array.isArray(prod.sources)
    ? prod.sources.filter((url): url is string => typeof url === 'string' && url.trim().length > 0)
    : undefined;
  if (!title && !narration?.length) return undefined;
  return { title, narration, sources };
}

function isPlaceholderReleaseCopy(title: string, body: string) {
  return body.includes('这是一份基于已确认创作简报生成的平台初稿')
    || body.includes('适合 。')
    || /^帮我制作/u.test(title.trim());
}

export async function readConversationRelease(db: Prisma.TransactionClient, workspaceId: string, project: {
  id: string; headRevisionId: string | null; confirmedRevisionId: string | null; status: string; stageMetadata: Prisma.JsonValue;
}) {
  const meta = project.stageMetadata as Metadata;
  const pin = meta.conversationRelease;
  if (!pin) return null;
  const pkg = await db.publishPackage.findFirst({ where: { id: pin.packageId, workspaceId, projectId: project.id },
    include: { jobs: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, platform: true, status: true, provider: true, channelId: true } } } });
  if (!pkg) return null;
  const variants = await db.contentVariant.findMany({ where: { workspaceId, projectId: project.id, id: { in: pin.variants.map(v => v.id) } }, select: { id: true, currentVersionId: true } });
  const final = await db.fileVersion.findFirst({ where: { id: pin.videoVersionId, workspaceId, file: { originProjectId: project.id, headVersionId: pin.videoVersionId, state: 'active' }, storageObject: { state: 'committed' } },
    include: { reviewDecisions: { where: { projectId: project.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } } });
  const task = await db.agentTask.findFirst({ where: { workspaceId, projectId: project.id, kind: { in: ['render', 'voiceover', 'media_pipeline'] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, status: true, input: true } });
  const revision = project.headRevisionId ? await db.projectRevision.findUnique({ where: { id: project.headRevisionId }, select: { brief: true } }) : null;
  const brief = revision?.brief as unknown as ManagedCreatorBrief | undefined;
  const videoContext = extractReleaseVideoContext(task?.input);
  const isToolLibraryFinal = (final?.provenance as { origin?: string } | null)?.origin === 'tool_library';
  const taskMatched = isToolLibraryFinal
    ? final?.projectRevisionId === project.headRevisionId
    : task?.id === (final?.taskId ?? (final?.provenance as { operatorImportTaskId?: string })?.operatorImportTaskId) && task?.status === 'completed';
  const current = pkg.status !== 'archived' && project.status !== 'archived' && pin.revisionId === project.headRevisionId
    && project.headRevisionId === project.confirmedRevisionId && pin.videoVersionId === meta.conversationVideoVersionId
    && pin.conversationId === meta.primaryConversationId && meta.conversationVideoReview?.versionId === pin.videoVersionId
    && meta.conversationVideoReview.decision === 'approved'
    && final?.reviewDecisions[0]?.action === 'approve' && taskMatched
    && pin.variants.every(pin => variants.some(v => v.id === pin.id && v.currentVersionId === pin.versionId));
  const rawItems = Array.isArray(pkg.packageItems) ? pkg.packageItems as Array<Record<string, unknown>> : [];
  const items = rawItems.map((item) => {
    const platform = String(item.platform ?? '') as ChannelPlatform;
    const styleOptions = brief && platform ? buildPlatformCopyStyles(brief, platform, videoContext) : [];
    const storedTitle = String(item.title ?? '');
    const storedBody = String(item.body ?? '');
    const useRefreshed = styleOptions.length > 0 && videoContext && isPlaceholderReleaseCopy(storedTitle, storedBody);
    const chosen = useRefreshed ? (styleOptions[1] ?? styleOptions[0]) : null;
    return {
      ...item,
      title: chosen ? chosen.title : storedTitle,
      body: chosen ? chosen.body : storedBody,
      styleOptions
    };
  });
  return { packageId: pkg.id, status: pkg.status, videoVersionId: pin.videoVersionId, current, createdAt: pkg.createdAt.toISOString(), jobs: pkg.jobs,
    checklist: pkg.checklist, items };
}

export async function prepareConversationRelease(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  projectId: string,
  versionId: string,
  testOnly = false,
  requestedPlatforms?: ChannelPlatform[]
) {
  const locked = await tx.contentProject.updateMany({ where: { id: projectId, workspaceId, status: { not: 'archived' } }, data: { updatedAt: new Date() } });
  if (!locked.count) throw new NotFoundException('当前项目不可用。');
  const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId }, include: { headRevision: true } });
  const meta = project.stageMetadata as Prisma.InputJsonObject & Metadata;
  if (!project.headRevision || project.headRevisionId !== project.confirmedRevisionId) throw new ConflictException('请先确认当前创作简报。');
  if (meta.conversationVideoVersionId !== versionId || meta.conversationVideoReview?.versionId !== versionId
    || meta.conversationVideoReview.decision !== 'approved') throw new ConflictException('请先审阅通过当前视频。');
  const conversation = await tx.agentConversation.findFirst({ where: { id: meta.primaryConversationId, workspaceId, projectId } });
  if (!conversation) throw new ConflictException('当前项目对话已变化。');
  const ref = await tx.fileReference.findFirst({ where: { workspaceId, projectId, versionId, role: 'final_video',
    file: { originProjectId: projectId, headVersionId: versionId, state: 'active' },
    version: { projectRevisionId: project.headRevision.id, contentType: 'video/mp4', storageObject: { state: 'committed' } } },
    include: { version: { include: { storageObject: true, reviewDecisions: { where: { projectId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] } } } } });
  const latest = await tx.agentTask.findFirst({ where: { workspaceId, projectId, kind: { in: ['render', 'voiceover', 'media_pipeline'] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  const provenance = ref?.version.provenance as { operatorImportTaskId?: string; origin?: string } | null;
  const operatorTaskId = provenance?.operatorImportTaskId;
  const isToolLibraryFinal = provenance?.origin === 'tool_library';
  const taskRevisionId = latest?.projectRevisionId ?? (latest?.input as { projectRevisionId?: string } | null)?.projectRevisionId;
  const validProductionSource = isToolLibraryFinal
    ? Boolean(ref) && ref!.version.productionDigest === project.headRevision.productionDigest
    : Boolean(ref) && (Boolean(ref!.version.agentArtifactId) || Boolean(operatorTaskId)) && Boolean(latest)
      && latest!.id === (ref!.version.taskId ?? operatorTaskId)
      && latest!.status === 'completed'
      && taskRevisionId === project.headRevisionId
      && ref!.version.productionDigest === project.headRevision.productionDigest;
  if (!validProductionSource || !ref) {
    throw new ConflictException('只能从当前已完成制作的正式视频生成发布包。');
  }
  const asset = isToolLibraryFinal
    ? (await tx.asset.findFirst({ where: { workspaceId, projectId, role: 'final_video', metadata: { path: ['fileVersionId'], equals: versionId } } }))
      ?? (await tx.asset.findFirst({ where: { workspaceId, projectId, role: 'final_video' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }))
    : await tx.asset.findFirst({ where: { workspaceId, projectId, agentTaskId: latest!.id, role: 'final_video',
        ...(ref.version.agentArtifactId ? { agentArtifactId: ref.version.agentArtifactId } : { metadata: { path: ['fileVersionId'], equals: versionId } }) } });
  if (!asset) throw new ConflictException('正式视频资产不可用。');
  const hash = createHash('sha256'); let size = 0;
  try { for await (const chunk of createReadStream(managedArtifactPath(workspaceId, ref.version.storageObject.key))) { hash.update(chunk); size += chunk.length; } }
  catch { throw new ConflictException('正式视频文件不可读取。'); }
  if (size !== ref.version.byteSize || hash.digest('hex') !== ref.version.sha256) throw new ConflictException('正式视频完整性检查失败。');
  const brief = project.headRevision.brief as unknown as ManagedCreatorBrief;
  const blockers = await checkReleaseVideo(managedArtifactPath(workspaceId, ref.version.storageObject.key), brief);
  blockers.push(...await checkReleaseMaterials(tx, workspaceId, projectId, project.headRevision.id, conversation.id));
  if (blockers.length && !testOnly) throw new ConflictException(`成片校验未通过：${blockers.join('；')}。修正后重试，或明确生成仅供本地检查的测试包。`);
  const decision = ref.version.reviewDecisions[0];
  if (decision && decision.action !== 'approve' && (!meta.conversationVideoReview.reviewedAt
    || decision.createdAt.getTime() >= Date.parse(meta.conversationVideoReview.reviewedAt))) throw new ConflictException('正式视频审批已撤回，请重新审阅。');
  const dependencyDigest = fileDependencyDigest(ref.version, 'final_video');
  if (decision?.action !== 'approve' || decision.contentDigest !== ref.version.sha256 || decision.dependencyDigest !== dependencyDigest) {
    const review = await tx.reviewDecision.create({ data: { workspaceId, projectId, subjectType: 'file_version', fileVersionId: versionId,
      action: 'approve', contentDigest: ref.version.sha256, dependencyDigest, purpose: 'production_review', actorUserId: userId,
      reason: '用户通过当前对话视频并准备发布包；平台文案与外发尚未批准。' } });
    await tx.auditEvent.create({ data: { workspaceId, actorUserId: userId, action: 'creator_project.file_reviewed', entityType: 'ReviewDecision', entityId: review.id,
      metadata: { projectId, fileVersionId: versionId, action: 'approve', sha256: ref.version.sha256, dependencyDigest } } });
  }
  await tx.asset.update({ where: { id: asset.id }, data: { reviewStatus: 'approved', reviewedById: userId, reviewedAt: new Date(), reviewNote: '用户通过对话中的当前视频。' } });
  // 通过当前视频并准备发布 = 确认成片 (定稿). Local test packages never finalize.
  if (!testOnly) await finalizeWork(tx, { workspaceId, projectId, userId, videoVersionId: versionId, source: 'conversation_release' });
  const videoContext = latest ? extractReleaseVideoContext(latest.input) : undefined;
  const platforms = [...new Set(requestedPlatforms?.length ? requestedPlatforms : brief.platforms)];
  if (!platforms.length) throw new ConflictException('请先选择至少一个目标发布平台。');
  const variants = [];
  for (const platform of platforms) {
    const generated = createManagedPlatformDraft(brief, platform, videoContext);
    const styleOptions = buildPlatformCopyStyles(brief, platform, videoContext);
    let variant = await tx.contentVariant.findFirst({ where: { workspaceId, projectId, platform }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
    if (!variant) {
      variant = await tx.contentVariant.create({ data: { workspaceId, projectId, ...generated } });
    } else if (videoContext && isPlaceholderReleaseCopy(variant.title, variant.body)) {
      variant = await tx.contentVariant.update({ where: { id: variant.id }, data: { title: generated.title, body: generated.body } });
    }
    let version = variant.currentVersionId ? await tx.contentVersion.findFirst({ where: { id: variant.currentVersionId, variantId: variant.id } }) : null;
    if (!version || (videoContext && isPlaceholderReleaseCopy(version.title, version.body))) {
      version = await tx.contentVersion.create({ data: { variantId: variant.id, title: variant.title, body: variant.body,
        editorNote: '基于成片口播与创作简报自动生成的平台发布文案，支持多风格切换与编辑。' } });
      variant = await tx.contentVariant.update({ where: { id: variant.id }, data: { currentVersionId: version.id } });
    }
    variants.push({ ...variant, versionId: version.id, title: version.title, body: version.body, styleOptions });
  }
  const pins = variants.map(v => ({ id: v.id, versionId: v.versionId }));
  const sourceDigest = canonicalDigest({ versionId, revisionId: project.headRevisionId, conversationId: conversation.id, variants: pins, ...(testOnly ? { testOnly } : {}) });
  const previous = await tx.auditEvent.findFirst({ where: { workspaceId, action: 'creator_project.release_prepared',
    metadata: { path: ['sourceDigest'], equals: sourceDigest } }, orderBy: { createdAt: 'desc' } });
  const previousPackage = previous?.entityId ? await tx.publishPackage.findFirst({ where: { id: previous.entityId, workspaceId, projectId, status: { not: 'archived' } } }) : null;
  if (previousPackage) {
    await tx.contentProject.update({ where: { id: projectId }, data: { stageMetadata: { ...meta, conversationRelease: {
      packageId: previousPackage.id, videoVersionId: versionId, revisionId: project.headRevision.id, conversationId: conversation.id, variants: pins, sourceDigest
    } } } });
    return { packageId: previousPackage.id, replayed: true };
  }
  const checklist = [
    ...(testOnly ? [{ key: 'local_test_only', label: '仅供本地测试' + (blockers.length ? ' · ' + blockers.join('；') : ''), checked: false }] : []),
    { key: 'video_approved', label: '当前视频已审阅通过', checked: true },
    { key: 'copy_review', label: '逐平台审阅标题和正文', checked: false },
    { key: 'account_selection', label: '选择并核对各平台发布账号', checked: false },
    { key: 'platform_settings', label: '核对画幅、封面、可见范围和平台声明', checked: false },
    { key: 'external_delivery_held', label: '仅准备发布包和任务，等待另行确认发布', checked: false }
  ];
  const media = [{ assetId: asset.id, fileId: ref.fileId, fileVersionId: versionId, referenceId: ref.id, filename: ref.version.filename,
    contentType: ref.version.contentType, byteSize: ref.version.byteSize, sha256: ref.version.sha256, kind: 'video',
    storageMode: asset.storageMode, storageUrl: asset.storageUrl, deliveryMode: 'manual_upload', metadata: asset.metadata }];
  const items = variants.map(v => ({ variantId: v.id, variantVersionId: v.versionId, platform: v.platform, title: v.title, body: v.body,
    styleOptions: v.styleOptions,
    reviewStatus: 'draft', validationStatus: 'not_validated', mediaStatus: 'manual_upload', media,
    productionTaskId: latest?.id ?? null, contentRevisionId: project.headRevisionId,
    manualChecklist: checklist.filter(c => !c.checked).map(c => c.label) }));
  const pkg = await tx.publishPackage.create({ data: { workspaceId, projectId, title: project.title, status: 'draft',
    summary: testOnly ? '本地测试包。' + blockers.join('；') : '视频已通过；平台文案、账号及发布设置待确认。任务暂停外发。', packageItems: items as unknown as Prisma.InputJsonArray, checklist,
    jobs: { create: variants.map(v => ({ workspaceId, platform: v.platform, provider: conversationReleaseHold, status: 'scheduled', scheduledFor: new Date(),
      manualNote: '仅准备，尚未排期或授权外发。', manualChecklist: checklist })) } }, include: { jobs: true } });
  const pin: ReleasePin = { packageId: pkg.id, videoVersionId: versionId, revisionId: project.headRevisionId!, conversationId: conversation.id, variants: pins, sourceDigest };
  // Never downgrade a finalized (approved) work when preparing its release.
  await tx.contentProject.update({ where: { id: projectId }, data: { ...(project.status === 'approved' || !testOnly ? {} : { status: 'reviewing' as const }), generation: { increment: 1 },
    stageMetadata: { ...meta, conversationRelease: pin as unknown as Prisma.InputJsonObject } } });
  await tx.auditEvent.createMany({ data: [
    { workspaceId, actorUserId: userId, action: 'publish_package.created', entityType: 'PublishPackage', entityId: pkg.id,
      metadata: { projectId, contentRevisionId: project.headRevisionId, productionTaskId: latest?.id ?? null,
        resolvedFileVersionIdsByVariant: Object.fromEntries(variants.map(v => [v.id, [versionId]])),
        variantVersions: pins, externalSend: false, held: true } },
    { workspaceId, actorUserId: userId, action: 'creator_project.release_prepared', entityType: 'PublishPackage', entityId: pkg.id,
      metadata: { projectId, sourceDigest, fileVersionId: versionId, contentRevisionId: project.headRevisionId,
        resolvedFileVersionIdsByVariant: Object.fromEntries(variants.map(v => [v.id, [versionId]])), externalSend: false } },
    ...pkg.jobs.map(job => ({ workspaceId, actorUserId: userId, action: 'publish_job.prepared', entityType: 'PublishJob', entityId: job.id,
      metadata: { projectId, publishPackageId: pkg.id, platform: job.platform, held: true, externalSend: false } }))
  ] });
  await tx.agentConversationMessage.create({ data: { workspaceId, conversationId: conversation.id, role: 'assistant',
    content: `${testOnly ? '本地测试：' : ''}已为 ${platforms.join('、')} 生成发布包和 ${pkg.jobs.length} 个待确认任务。视频版本已锁定，平台文案、账号和发布设置待审阅，尚未对外发布。`,
    metadata: { automated: true, releasePrepared: { packageId: pkg.id, videoVersionId: versionId, externalSend: false } } } });
  return { packageId: pkg.id, replayed: false };
}

export async function updateConversationReleaseItem(
  tx: Prisma.TransactionClient,
  userId: string,
  workspaceId: string,
  projectId: string,
  packageId: string,
  input: { platform: ChannelPlatform; title: string; body: string }
) {
  const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, status: { not: 'archived' } } });
  if (!project) throw new NotFoundException('当前项目不可用。');
  const pkg = await tx.publishPackage.findFirst({ where: { id: packageId, workspaceId, projectId, status: { not: 'archived' } }, include: { jobs: { select: { status: true, provider: true } } } });
  if (!pkg) throw new NotFoundException('发布包不存在。');
  if (isPackageFrozen(pkg)) throw new ConflictException({ code: 'PACKAGE_FROZEN', message: '发布包已确认或已开始发布，不能再修改。请在发布中心为该平台新建发布包。' });
  const title = input.title.trim();
  const body = input.body.trim();

  let variant = await tx.contentVariant.findFirst({
    where: { workspaceId, projectId, platform: input.platform },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
  });
  if (!variant) {
    variant = await tx.contentVariant.create({ data: { workspaceId, projectId, platform: input.platform, title, body } });
  }
  const version = await tx.contentVersion.create({
    data: { variantId: variant.id, title, body, editorNote: '用户在发布套件中更新了平台标题与正文。' }
  });
  await tx.contentVariant.update({ where: { id: variant.id }, data: { title, body, currentVersionId: version.id } });

  const rawItems = Array.isArray(pkg.packageItems) ? pkg.packageItems as Array<Record<string, unknown>> : [];
  const nextItems = rawItems.map((item) =>
    item.platform === input.platform
      ? { ...item, variantId: variant.id, variantVersionId: version.id, title, body }
      : item
  );
  await tx.publishPackage.update({
    where: { id: pkg.id },
    data: { packageItems: nextItems as unknown as Prisma.InputJsonArray }
  });

  const meta = project.stageMetadata as Prisma.InputJsonObject & Metadata;
  if (meta.conversationRelease?.packageId === pkg.id) {
    const nextPins = meta.conversationRelease.variants.map((pin) =>
      pin.id === variant.id ? { id: variant.id, versionId: version.id } : pin
    );
    await tx.contentProject.update({
      where: { id: projectId },
      data: {
        stageMetadata: {
          ...meta,
          conversationRelease: { ...meta.conversationRelease, variants: nextPins } as unknown as Prisma.InputJsonObject
        }
      }
    });
  }
  await tx.auditEvent.create({
    data: {
      workspaceId,
      actorUserId: userId,
      action: 'publish_package.item_updated',
      entityType: 'PublishPackage',
      entityId: pkg.id,
      metadata: { projectId, platform: input.platform, variantId: variant.id, versionId: version.id }
    }
  });
  return { packageId: pkg.id, platform: input.platform, title, body, versionId: version.id };
}
