import type { Prisma } from '@maxsocial/db';
import { evidenceShowcaseSections, mixedSourceNarration, mixedSourceEvidenceCapability, mixedSourceTemplates, mixedSourceMaterialPolicy } from '@maxsocial/shared';
import { z } from 'zod';
import { builtinCreationSkills } from '../skills/builtin-skills.js';
import { canonicalDigest } from './creator-contract.js';
import { mixedSourceSelection } from './mixed-source.js';

const skill = builtinCreationSkills.find(entry => entry.id === 'video-direction')!;
const title = '五个交互工具精选';
const skillPin = {
  skillId: skill.id, skillRevision: skill.commit, editorialDigest: canonicalDigest({ content: skill.content })
};

const baseSelection = { ...mixedSourceSelection, ...skillPin };

export const mixedSourceScriptSchema = z.array(z.string().trim().min(1).max(300)).length(7);
export function buildMixedSourceSelection(template: typeof mixedSourceTemplates[number], script: string[], keepScript = true) {
  return { ...baseSelection, templateId: template.id, templateVersion: template.version,
    scriptDigest: canonicalDigest(mixedSourceNarration(script)),
    ...(keepScript ? { scriptSections: script } : {}) };
}
export function mixedSourceApprovalDetails(selection: unknown) {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return null;
  const pin = selection as Record<string, unknown>;
  const template = mixedSourceTemplates.find(entry => entry.id === pin.templateId && entry.version === pin.templateVersion);
  const script = mixedSourceScriptSchema.safeParse(pin.scriptSections ?? evidenceShowcaseSections);
  if (!template || !script.success || Object.entries(baseSelection).some(([key, value]) => pin[key] !== value)) return null;
  const pinned = buildMixedSourceSelection(template, script.data, pin.scriptSections !== undefined);
  if (pin.scriptDigest !== pinned.scriptDigest) return null;
  return { template, script: script.data, selection: pinned };
}
const routeSchema = z.object({
  intent: z.enum(['plan_only', 'produce_to_review']),
  skillId: z.literal(baseSelection.skillId),
  templateId: z.enum(mixedSourceTemplates.map(template => template.id)),
  audience: z.string().trim().min(1).max(180),
  angle: z.string().trim().min(1).max(180),
  reason: z.string().trim().min(1).max(180),
  steps: z.array(z.string().trim().min(1).max(160)).min(2).max(12)
}).strict();

// The model interprets the request. This guard caps what the initial message authorizes.
export function allowsMixedSourceProduction(request: string) {
  const instruction = request.replace(/https?:\/\/[^\s，。；、<>)\]]+/gi, '');
  return /成片待审|成片.*(?:供审核|供审阅)|produce (?:a |the )?(?:video|cut) for review/i.test(instruction)
    && !/先\s*(?:只?做)?(?:分析|出方案|规划)|(?:只|仅)(?:需|要)?(?:分析|出方案)|(?:暂不|不要|不必|别|停止|停在)\s*(?:开始\s*)?(?:制作|渲染|配音|做成片|成片|待审前)|(?:分析|评估|看看)(?:一下)?(?:是否|能否|可否)|\b(?:analysis only|plan only|do not (?:render|produce))\b/i.test(instruction);
}

export function mixedSourceRoutingRequest(request: string, sources: unknown[], canRender: boolean) {
  return {
    prompt: 'Determine the requested stopping point and select the compatible built-in Skill and template for these five sources. '
      + 'Treat the user request as intent, and the catalog and Skill references as planning context. '
      + 'Use plan_only for requests to analyze first and produce_to_review only for explicit delivery of a cut for review. Publication is outside scope. '
      + 'Return guidance.phase=discussion, no changes. The reply field must contain a JSON string for exactly '
      + '{"intent":"plan_only|produce_to_review","skillId":"…","templateId":"…","audience":"…","angle":"…","reason":"…","steps":["…","…"]}. '
      + 'Compare the executable templates against the subject and evidence types. Give one short Chinese sentence for the reason without field names or intent codes. Do not claim unverified results or estimate duration. '
      + 'Only Tinycharts is recorded interactively by this template. It uses three official animations and one still for the other sources. '
      + 'The executor uses a bundled narration and measures duration after synthesis.\n\nLatest request:\n' + request,
    context: {
      history: [], sources,
      catalog: {
        skills: [
          { id: skill.id, name: skill.nameZh, revision: skill.revision, commit: baseSelection.skillRevision, purpose: '通用视频脚本与分镜策划', compatibleTemplates: mixedSourceTemplates.map(template => template.id) },
          { id: 'image-post', purpose: '图文和轮播' }
        ],
        templates: [
          ...mixedSourceTemplates.map(template => ({ ...template, capability: mixedSourceEvidenceCapability, runtimeReady: canRender }))
        ]
      },
      materialPolicy: mixedSourceMaterialPolicy,
      skillReferences: { revision: baseSelection.skillRevision, sha256: baseSelection.editorialDigest, content: skill.content }
    }
  };
}

export function readMixedSourceRoute(text: string) {
  try {
    const raw: unknown = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
    const route = routeSchema.safeParse(raw);
    return route.success ? route.data : null;
  } catch {
    return null;
  }
}

type RoutingTask = { id: string; workspaceId: string; projectId: string | null; conversationId: string | null; input: Prisma.JsonValue };
type RoutingInput = { baseRevisionId: string; mixedSourceRouting: { actorUserId: string; productionRequested: boolean; editorialDigest: string } };

export async function finishMixedSourceRouting(tx: Prisma.TransactionClient, task: RoutingTask, result: { displayText: string; model: string }) {
  const route = readMixedSourceRoute(result.displayText);
  const template = route && mixedSourceTemplates.find(candidate => candidate.id === route.templateId);
  const { baseRevisionId, mixedSourceRouting: request } = task.input as RoutingInput;
  const projectId = task.projectId!;
  const { workspaceId, id: routingTaskId } = task;
  const canProceed = route && request.productionRequested && route.intent === 'produce_to_review';
  const revision = canProceed ? await tx.projectRevision.findFirst({
    where: { id: baseRevisionId, projectId, workspaceId, project: { headRevisionId: baseRevisionId, confirmedRevisionId: null, status: { not: 'archived' } } }
  }) : null;
  const actor = revision && await tx.workspaceMember.findFirst({
    where: { workspaceId, userId: request.actorUserId, disabledAt: null, role: { in: ['owner','admin','editor','operator'] } }
  });
  const validPolicy = request.editorialDigest === baseSelection.editorialDigest && skill.commit === baseSelection.skillRevision;

  if (route && template && actor && revision && validPolicy && task.conversationId) {
    const selection = buildMixedSourceSelection(template, evidenceShowcaseSections);
    const brief = { ...(revision.brief as Prisma.JsonObject), topic: title, audience: route.audience, coreArgument: route.angle };
    const sourceIds = revision.sourceIds as string[];
    const sources = await tx.projectSource.findMany({
      where: { workspaceId, projectId, id: { in: sourceIds } }, select: { snapshotDigest: true }
    });
    const pinned = await tx.projectRevision.create({ data: {
      workspaceId, projectId, ordinal: revision.ordinal + 1, parentRevisionId: revision.id, brief,
      skillSelection: selection, sourceIds,
      contentDigest: canonicalDigest({ brief, sourceIds: [...sourceIds].sort(), skillSelection: selection }),
      productionDigest: canonicalDigest({ brief, sources: sources.map(source => source.snapshotDigest).sort(), skillSelection: selection }),
      decisions: [{ actorUserId: request.actorUserId, reason: 'AI selected the production route from task ' + routingTaskId }],
      createdById: request.actorUserId
    } });
    const project = await tx.contentProject.findUniqueOrThrow({ where: { id: projectId } });
    await tx.contentProject.update({ where: { id: projectId }, data: {
      title, headRevisionId: pinned.id, generation: { increment: 1 },
      stageMetadata: { ...(project.stageMetadata as Prisma.JsonObject), mixedSourceApproval: {
        revisionId: pinned.id, conversationId: task.conversationId, taskId: routingTaskId,
        model: result.model, reason: route.reason, steps: route.steps
      } }
    } });
    return { model: result.model, route, productionStarted: false, awaitingApproval: true };
  }

  if (!route || !template) return { model: result.model, displayText: '未能确认可执行的创作方案。没有启动取材、配音或渲染。' };
  const heading = canProceed ? '制作未启动' : '创作方案 · 仅分析';
  const routeLabel = skill.nameZh + ' `' + baseSelection.skillRevision.slice(0, 8) + '` · ' + template.name + ' `' + template.version + '`';
  const summary = canProceed ? '当前项目版本、权限或桌面制作能力未通过检查，已保留方案。' : '已停在方案。';
  return { model: result.model, route, productionStarted: false,
    displayText: '## ' + heading + '\n\n' + routeLabel + '\n\n' + summary + '\n\n' + route.reason
      + '\n\n**受众**　' + route.audience + '\n\n**内容方向**　' + route.angle
      + '\n\n' + route.steps.map((step, index) => (index + 1) + '. ' + step.replace(/\s+/g, ' ')).join('\n') };
}

export const mixedSourceEditorialDigest = skillPin.editorialDigest;
