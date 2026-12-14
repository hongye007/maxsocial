import type { Prisma } from '@maxsocial/db';
import { interactiveShowcase, mixedSourceNarrationCues, mixedSourceSupplements } from '@maxsocial/shared';
import { z } from 'zod';
import { mixedSourceApprovalDetails } from './mixed-source-routing.js';
import { findMixedSourceRuntime, queueMixedSource } from './mixed-source.js';
import { listReusableMedia } from './workspace-media.js';

function isMixedSourceMaterialFeedback(text: string) {
  return /素材|画面|镜头|动画/.test(text) && /太少|不够|不足|缺少|多补|补一下|补充|丰富|卡住|停住|停滞/.test(text)
    && !/只分析|先分析|先看看|不要(?:做|搜|补|渲染)|(?<!不|别|要)(?:改|重写|换).{0,4}(?:口播|风格|样式|模板)/.test(text);
}

const shotSchema = z.object({
  sourceIndex: z.number().int().min(0).max(4),
  cue: z.number().int().nonnegative().max(20),
  gap: z.string().trim().min(1).max(100)
}).strict();
const shotPlan = z.array(shotSchema).length(5).refine(shots => new Set(shots.map(shot => shot.sourceIndex)).size === 5);

export async function prepareMixedMaterialRevision(tx: Prisma.TransactionClient, args: {
  workspaceId: string; projectId: string; revisionId: string; videoVersionId: string | undefined;
  selection: Prisma.JsonValue; request: string; actorUserId: string | undefined;
}) {
  const { workspaceId, projectId, revisionId, videoVersionId, selection, request, actorUserId } = args;
  const approved = mixedSourceApprovalDetails(selection);
  if (!actorUserId || !approved || !videoVersionId || !isMixedSourceMaterialFeedback(request)) return null;
  const baselineVideo = await tx.fileVersion.findFirst({
    where: { id: videoVersionId, workspaceId, projectRevisionId: revisionId, file: { originProjectId: projectId, outputRole: 'final_video', headVersionId: videoVersionId } },
    select: { task: { select: { id: true, kind: true, status: true, runtimeId: true, result: true } } }
  });
  const baseline = baselineVideo?.task;
  const gate = (baseline?.result as { materialGate?: { evidenceSha256?: string[]; supplementalCount?: number } } | null)?.materialGate;
  if (!baseline || baseline.kind !== 'render' || baseline.status !== 'completed' || gate?.evidenceSha256?.length !== 5) return null;
  const library = await listReusableMedia(tx, workspaceId);
  const pins = mixedSourceSupplements.flatMap((source, sourceIndex) => {
    if (source.kind === 'capture_still') return [];
    const type = source.kind === 'official_animation' ? 'image/gif' : 'image/jpeg';
    const match = library.find(({ version }) => {
      const provenance = version.provenance as { sourceUrl?: string; url?: string } | null;
      return source.url === (provenance?.sourceUrl ?? provenance?.url)
        && version.contentType === type && version.byteSize <= 20_000_000
        && version.storageObject.backend === 'managed_artifact' && !gate.evidenceSha256!.includes(version.sha256);
    });
    return match ? [{ sourceIndex, versionId: match.versionId, sha256: match.version.sha256, byteSize: match.version.byteSize }] : [];
  });
  return {
    state: { actorUserId, videoVersionId, baselineTaskId: baseline.id, baselineRuntimeId: baseline.runtimeId,
      baselineHashes: gate.evidenceSha256, libraryChecked: library.length, libraryMatches: pins.length, libraryPins: pins },
    context: { history: [], currentVideo: { onePrimaryPerProject: true, previousSupplementCount: gate.supplementalCount ?? 0, sourceHashes: gate.evidenceSha256 },
      library: { checked: library.length, matchedOfficialSources: pins.length }, projects: interactiveShowcase.map((source, sourceIndex) => ({
        sourceIndex, name: source.name, narrationCues: mixedSourceNarrationCues(approved.script)[sourceIndex + 1],
        supplement: mixedSourceSupplements[sourceIndex]
      })) },
    prompt: 'Review the current video evidence against the pinned narration and plan one additional shot per project. '
      + 'Choose one narration cue index (0-based within that project) for each supplement. Keep the primary clip when narration mentions a specific example or action shown only there. Use the supplemental shot after that explanation. Name the concrete missing visual evidence in gap, in short Chinese. '
      + 'Keep the approved narration and template. The supplements are official and the renderer captions each source truthfully. '
      + 'Return guidance.phase=discussion with no changes. In reply return only a JSON string encoding an array of exactly five '
      + 'objects, each with keys sourceIndex (0 to 4), cue, gap.\n\nUser feedback: ' + request
  };
}

type RevisionTask = { id: string; workspaceId: string; projectId: string | null; conversationId: string | null; input: Prisma.JsonValue };

export async function finishMixedMaterialRevision(tx: Prisma.TransactionClient, task: RevisionTask, result: { displayText: string; model: string }) {
  const projectId = task.projectId!;
  const { workspaceId, conversationId } = task;
  const { baseRevisionId, mixedMaterialRevision: state } = task.input as {
    baseRevisionId: string; mixedMaterialRevision: NonNullable<Awaited<ReturnType<typeof prepareMixedMaterialRevision>>>['state']
  };
  const project = await tx.contentProject.findFirst({ where: { id: projectId, workspaceId, headRevisionId: baseRevisionId,
    confirmedRevisionId: baseRevisionId, status: { not: 'archived' } }, include: { headRevision: true } });
  const approved = mixedSourceApprovalDetails(project?.headRevision?.skillSelection);
  const metadata = project?.stageMetadata as Prisma.JsonObject | null;
  let raw: unknown;
  try { raw = JSON.parse(result.displayText.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { /* Invalid structured output. */ }
  const plan = shotPlan.safeParse(raw);
  const cues = approved && mixedSourceNarrationCues(approved.script);
  const actor = await tx.workspaceMember.findFirst({
    where: { workspaceId, userId: state.actorUserId, disabledAt: null, role: { in: ['owner','admin','editor','operator'] } }
  });
  const runtime = await findMixedSourceRuntime(tx, workspaceId, true, true);
  if (!actor || !runtime || !conversationId || !approved || !cues || metadata?.conversationVideoVersionId !== state.videoVersionId
    || metadata.primaryConversationId !== conversationId || !plan.success || plan.data.some(shot => shot.cue >= cues[shot.sourceIndex + 1].length)) {
    return { model: result.model, displayText: '补素材未启动。方案、当前成片或桌面执行能力未通过检查。' };
  }
  const running = await tx.agentTask.findFirst({ where: { workspaceId, projectId, kind: 'render',
    status: { in: ['pending','claimed','running','cancel_requested'] } } });
  if (running) return { model: result.model, displayText: '已有制作任务在运行，未重复创建补素材任务。' };
  const revision = { baselineTaskId: runtime.id === state.baselineRuntimeId ? state.baselineTaskId : '',
    baselineHashes: state.baselineHashes, libraryChecked: state.libraryChecked, libraryMatches: state.libraryMatches, libraryPins: state.libraryPins, shots: plan.data };
  const render = await queueMixedSource(tx, workspaceId, projectId, state.actorUserId, baseRevisionId, conversationId,
    runtime.id, approved.selection, { taskId: task.id, model: result.model, reason: '按已确认口播给五个项目补画面证据',
      steps: plan.data.map(shot => interactiveShowcase[shot.sourceIndex].name + ' · ' + shot.gap) }, revision);
  return { model: result.model, productionStarted: true, taskId: render.id, shots: plan.data };
}
