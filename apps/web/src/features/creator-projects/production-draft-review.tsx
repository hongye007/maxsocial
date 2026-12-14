'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Badge, Button } from '../../ui/primitives';
import { MarkdownMessage } from '../../ui/patterns/markdown-message';
import { materialSearchPrefix, ProductionMaterialSearch, type Candidate } from './production-material-search';
import { MaterialPreparation, parseMaterialPlan, type MaterialChoice, type MaterialResult } from './material-preparation';

export const revisionPrefix = '[production-draft-item] ';
export const scriptDraftPrefix = '[production-script-segment] ';
export const fullScriptDraftPrefix = '[production-full-script] ';
export const shotRedesignPrefix = '[production-shot-redesign] ';

type ReviewStage = 'narration' | 'shots' | 'materials';

type DraftItem = {
  id: string;
  title: string;
  body: string;
  purpose?: string;
  shot?: { title: string; body: string };
};
type Message = { id: string; role: string; taskId: string | null; content: string };
type Task = { id: string; status: string; messageId: string };
type Decision = { status: 'approved' | 'changes' | 'pending'; revision: string; note?: string; restoredFrom?: string };
export type ChecklistSnapshot = { version: string; items: Array<{ id?: string; title: string; body: string }>; requestedMaterials?: string; batchApprovedCount?: number };
export type MaterialSearchSnapshot = { requestId: string; query: string; candidates: Candidate[]; items?: MaterialResult[] };

function readScriptSections(content: string) {
  return new Map([...content.matchAll(
    /^#### script-(opening|main(?:-[1-8])?|ending)[ \t]*\r?\n([\s\S]*?)(?=^#{1,4} |^\*\*[^\n]+\*\*[ \t]*$|(?![\s\S]))/gm
  )].map(([, id, text]) => [id, text.trim()] as const).filter(([, text]) => Boolean(text)));
}

function shotPurpose(title: string, fallback: string) {
  return title.replace(/^(?:镜头|Shot)\s*\d+\s*[:：-]?\s*/i, '').trim() || fallback;
}

function draftItems(content: string, zh: boolean): DraftItem[] {
  const draft = content.match(/^### (?:先做的草稿|Drafts to review)\s*\n([\s\S]*?)(?=^### |$(?![\s\S]))/im)?.[1] ?? content;
  const opening = draft.match(/^\*\*[^\n]*(?:开场口播|Opening narration)[^\n]*\*\*\s*\n([\s\S]*?)(?=^\*\*[^\n]+\*\*\s*$|(?![\s\S]))/im)?.[1]?.trim();
  const shotDraft = content.match(/^### (?:分镜草稿|Shot drafts)[ \t]*\r?\n([\s\S]*?)(?=^### |$(?![\s\S]))/im)?.[1] ?? draft;
  const shots = [...shotDraft.matchAll(/^\s*\d+\.\s+\*\*((?:镜头|Shot)\s*\d+[^\n]*)\*\*[^\S\n]*$/gim)];
  const items: DraftItem[] = opening ? [{ id: 'opening', title: zh ? '开场口播' : 'Opening narration', body: opening }] : [];
  if (shots.length) {
    shots.forEach((shot, index) => {
      const body = shotDraft.slice(shot.index + shot[0].length, shots[index + 1]?.index).split(/^\*\*[^\n]+\*\*\s*$/m)[0].trim();
      items.push({ id: 'shot-' + (index + 1), title: shot[1], body });
    });
  }
  if ((!opening && !shots.length) || (opening && !shots.length && /镜头草稿|shot draft/i.test(draft))) {
    items.push({ id: 'draft', title: zh ? '草稿内容' : 'Draft content', body: draft.trim() });
  }
  return items;
}

export function ProductionDraftReview({ workspaceId, projectId, draft, messages, tasks, zh, requiresNarration, disabled, onRegenerate, onChecklistApproved, onBatchApproved, confirmedVersions, searchResults, materialChoices, githubSourceUrls, onSearchResult, onMaterialChoice, onUploadMaterial, onReviewed }: {
  workspaceId: string;
  projectId: string;
  draft: Message;
  messages: Message[];
  tasks: Task[];
  zh: boolean;
  requiresNarration: boolean;
  disabled: boolean;
  onRegenerate: (prompt: string) => Promise<unknown>;
  onChecklistApproved: (snapshot: ChecklistSnapshot) => Promise<void>;
  onBatchApproved: (version: string, count: number) => void;
  confirmedVersions: string[];
  searchResults: MaterialSearchSnapshot[];
  materialChoices: MaterialChoice[];
  githubSourceUrls: string[];
  onSearchResult: (snapshot: MaterialSearchSnapshot) => Promise<void>;
  onMaterialChoice: (choice: MaterialChoice) => Promise<void>;
  onUploadMaterial: (file: File, githubSourceUrl?: string) => Promise<{ versionId: string }>;
  onReviewed?: () => void;
}) {
  const key = 'maxsocial.production-review.' + draft.id;
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [redesignOpen, setRedesignOpen] = useState(false);
  const [redesignNote, setRedesignNote] = useState('');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  const [selectedStage, setSelectedStage] = useState<ReviewStage>();
  const tabId = useId();
  useEffect(() => {
    try {
      setDecisions(JSON.parse(localStorage.getItem(key) ?? '{}') ?? {});
    } catch { setDecisions({}); }
  }, [key]);

  const requests = messages.flatMap((message) => {
    if (message.role !== 'user') return [];
    const prefix = [revisionPrefix, scriptDraftPrefix].find((value) => message.content.startsWith(value));
    if (!prefix) return [];
    try {
      const { draftId, itemId } = JSON.parse(message.content.slice(prefix.length).split('\n')[0]);
      return draftId === draft.id && typeof itemId === 'string' ? [{ id: message.id, itemId }] : [];
    } catch { return []; }
  });
  const originalItems = draftItems(draft.content, zh);
  const originalShots = originalItems.filter(({ id }) => id.startsWith('shot-'));
  const redesignRequests = messages.filter((message) => message.role === 'user'
    && message.content.startsWith(shotRedesignPrefix + draft.id + '\n'));
  const redesignResults = redesignRequests.map((request) => {
    const task = tasks.find((candidate) => candidate.messageId === request.id);
    const reply = task?.status === 'completed'
      ? messages.find((message) => message.role === 'assistant' && message.taskId === task.id)
      : undefined;
    const shots = reply ? draftItems(reply.content, zh).filter(({ id }) => id.startsWith('shot-')) : [];
    return { request, task, reply, shots, valid: originalShots.length > 0
      && shots.length === originalShots.length && shots.every(({ body }) => body.trim()) };
  });
  const latestRedesign = redesignResults.at(-1);
  const completedRedesign = redesignResults.filter(({ valid }) => valid).at(-1);
  const redesignPending = Boolean(latestRedesign?.task
    && ['pending', 'claimed', 'running', 'cancel_requested'].includes(latestRedesign.task.status));
  const initialScript = readScriptSections(draft.content);
  const fullScriptRequests = messages.filter((message) => message.role === 'user'
    && message.content.startsWith(fullScriptDraftPrefix + draft.id + '\n'));
  const fullScriptTask = tasks.find((task) => task.messageId === fullScriptRequests.at(-1)?.id);
  const completedScript = new Map<string, { body: string; revision: string }>();
  for (const request of fullScriptRequests) {
    const task = tasks.find((candidate) => candidate.messageId === request.id && candidate.status === 'completed');
    const reply = task && messages.find((message) => message.role === 'assistant' && message.taskId === task.id);
    if (!reply) continue;
    for (const [id, body] of readScriptSections(reply.content)) {
      if (!completedScript.has(id)) completedScript.set(id, { body, revision: reply.id });
    }
  }
  const fullScriptPending = Boolean(fullScriptTask && ['pending', 'claimed', 'running', 'cancel_requested'].includes(fullScriptTask.status));
  const shots = completedRedesign?.shots ?? originalShots;
  const bodyShots = shots.length >= 3 ? shots.slice(1, 5) : shots;
  const hasLegacyMain = requests.some((item) => item.itemId === 'main');
  const generatedMainCount = Math.max(0, ...[...initialScript.keys(), ...completedScript.keys()].map((id) => {
    const match = id.match(/^main-(\d+)$/);
    return match ? Number(match[1]) : 0;
  }));
  const bodySegmentCount = Math.min(8, Math.max(2, bodyShots.length, generatedMainCount));
  const bodySegments: DraftItem[] = hasLegacyMain
    ? [{ id: 'main', title: zh ? '正文' : 'Main section', body: '', purpose: zh ? '展开核心内容' : 'Develop the core idea' }]
    : Array.from({ length: bodySegmentCount }, (_, index) => ({
      id: 'main-' + (index + 1),
      title: zh ? `正文 ${index + 1}` : `Main ${index + 1}`,
      body: '',
      purpose: bodyShots[index]
        ? shotPurpose(bodyShots[index].title, zh ? `推进第 ${index + 1} 个内容点` : `Develop point ${index + 1}`)
        : (zh ? `推进第 ${index + 1} 个内容点` : `Develop point ${index + 1}`),
      shot: bodyShots[index]
    }));
  const scriptItems: DraftItem[] = requiresNarration ? [
    { ...(originalItems.find((item) => item.id === 'opening') ?? { id: 'opening', title: zh ? '开场口播' : 'Opening narration', body: '' }),
      purpose: zh ? '提出问题并建立观看理由' : 'Frame the problem and earn attention' },
    ...bodySegments,
    { id: 'ending', title: zh ? '结尾' : 'Closing', body: '', purpose: zh ? '收束观点并给出下一步' : 'Close the idea and give the next step' }
  ] : [];
  const scriptWithInitialText = scriptItems.map((item) => ({ ...item, body: item.body || initialScript.get(item.id) || '' }));
  const visualRows = completedRedesign ? shots : originalItems.filter(({ id }) => id !== 'opening');
  const draftRows = requiresNarration ? [...scriptWithInitialText, ...visualRows]
    : completedRedesign ? [...originalItems.filter(({ id }) => id === 'opening'), ...visualRows] : originalItems;
  const items = draftRows.map((item) => {
    const shotRedesign = item.id.startsWith('shot-') ? completedRedesign : undefined;
    const itemRequests = requests.filter(({ id, itemId }) => itemId === item.id
      && (!shotRedesign || messages.findIndex((message) => message.id === id) > messages.indexOf(shotRedesign.request)));
    const latestTask = tasks.find((task) => task.messageId === itemRequests.at(-1)?.id);
    const reply = itemRequests.map((request) => {
      const task = tasks.find((candidate) => candidate.messageId === request.id && candidate.status === 'completed');
      return task && messages.find((message) => message.role === 'assistant' && message.taskId === task.id
        && message.content.trim() && !/^## (?:制作清单|Production checklist)/mi.test(message.content));
    }).filter(Boolean).at(-1);
    const batch = !item.body && scriptItems.some((segment) => segment.id === item.id) ? completedScript.get(item.id) : undefined;
    const batchBody = batch?.body;
    const originalRevision = shotRedesign?.reply?.id ?? batch?.revision ?? draft.id;
    const restoredFrom = decisions[item.id]?.restoredFrom;
    const revised = reply && reply.id !== restoredFrom ? reply : undefined;
    const revision = revised?.id ?? originalRevision;
    const decision = decisions[item.id]?.revision === revision ? decisions[item.id] : undefined;
    return { ...item, body: revised?.content ?? (batchBody || item.body), hasOriginal: Boolean(batchBody || item.body),
      originalRevision, revision, decision, latestTask };
  });
  const isApproved = (item: typeof items[number]) => Boolean(item.body.trim()) && item.decision?.status === 'approved';
  const approved = items.filter(isApproved).length;
  const narration = requiresNarration ? items.slice(0, scriptItems.length) : [];
  const currentSegment = narration.find((item) => !isApproved(item));
  const selectedSegment = narration.find((item) => item.id === selectedSegmentId) ?? currentSegment ?? narration.at(-1);
  const shotRows = items.slice(narration.length);
  const batchShots = shotRows.filter(({ id }) => id.startsWith('shot-'));
  const narrationApproved = narration.length === 0 || narration.every(isApproved);
  const shotsApproved = shotRows.length === 0 || shotRows.every(isApproved);
  const allApproved = !redesignPending && items.length > 0 && approved === items.length;
  const requestedMaterials = draft.content
    .match(/^### (?:需要你提供|Needed from you)[ \t]*\r?\n([\s\S]*?)(?=^#{1,3} |$(?![\s\S]))/im)?.[1]?.trim();
  const noRequestedMaterials = /^(?:[-*]\s*)?(?:暂无必需输入|无必需输入|无|none(?: required)?|no essential inputs)[。.!！]?$/i
    .test(requestedMaterials ?? '');

  const searchScope = materialSearchPrefix + JSON.stringify({ draftId: draft.id, revisions: items.map(({ revision }) => revision) }) + '\n';
  const version = searchScope.trimEnd();
  const confirmed = confirmedVersions.includes(version);
  const [savingConfirmation, setSavingConfirmation] = useState(false);
  const [confirmationError, setConfirmationError] = useState(false);
  const searchRequest = messages.filter((message) => message.role === 'user'
    && message.content.startsWith(searchScope)).at(-1);
  const searchTask = tasks.find((task) => task.messageId === searchRequest?.id);
  const searchReply = searchTask?.status === 'completed'
    ? messages.find((message) => message.role === 'assistant' && message.taskId === searchTask.id)
    : undefined;
  const savedSearch = searchResults.filter(({ requestId }) => requestId === searchRequest?.id).at(-1);
  const materialPlan = useMemo(() => savedSearch?.items?.map(({ need }) => need)
    ?? (searchReply ? parseMaterialPlan(searchReply.content) : null), [savedSearch?.items, searchReply?.content]);
  const searchQuery = savedSearch?.query ?? searchReply?.content.match(/^(?:关键词|Keywords)[:：] *([a-z0-9][a-z0-9 -]{1,99})$/mi)?.[1]?.trim();
  const searchPending = searchTask && ['pending', 'claimed', 'running', 'cancel_requested'].includes(searchTask.status);

  function draftFullScript() {
    const outline = narration.map(({ id, title, shot, body }) => [
      `#### script-${id}`,
      title,
      shot ? (zh ? '关联分镜：' : 'Related shot: ') + shot.title + '\n' + shot.body.slice(0, 650) : '',
      body ? (zh ? '现有口播（保留，不要输出此段）：' : 'Existing narration (keep and omit this section): ') + body.slice(0, 1000) : ''
    ].filter(Boolean).join('\n')).join('\n\n');
    const instruction = zh
      ? '把下面的段落作为一篇连续口播一次性写完。已有口播保持原文，只输出缺少的段落，并使用指定的 #### script-… 标题逐段标记。每段写可直接录制的自然口语，段落之间要衔接，避免重复开场与总结，不虚构演示结果。使用 discussion，reply 仅返回按标题分段的口播。'
      : 'Write the missing sections as one continuous recordable narration. Keep existing text intact and omit those sections. Use the exact #### script-… headings for the missing sections. Keep transitions smooth and do not invent demo results. Use discussion and return only the labelled narration in reply.';
    void onRegenerate(fullScriptDraftPrefix + draft.id + '\n' + instruction + '\n\n' + outline + '\n\n' + draft.content.slice(0, 6500)).catch(() => undefined);
  }

  function searchMaterials() {
    if (!confirmed) return;
    const context = (shotRows.length ? shotRows : items).map(({ id, title, body }) => `${id} | ${title}\n${body.slice(0, 1500)}`).join('\n\n');
    const instruction = zh
      ? '根据以下已通过分镜，逐镜头拆出具体素材需求。reply 只返回 JSON 对象 {"items":[{"id":"shot-1-image","shot":"镜头 1","type":"photo","description":"具体画面及用途","method":"search","queries":["english search phrase","alternative phrase"],"draft":""}]}。每镜头至少一项，最多 24 项。type 只能是 photo/illustration/screenshot/screen_recording/motion/music/sound/voice/other。method 只能是 search/create/user。公开照片和插图用 search，最多 3 个英文通用搜索词，去掉私人名称、账号、内部链接；概念插图等你能设计但尚不能实际生成媒体文件的用 create，在 draft 写可审阅的制作说明；需要访问私人账号、私有资料或必须由用户本人提供的画面用 user。公开产品演示默认由制作方准备，用 create 写演示取材和替代方案，优先使用已有来源里的官方演示或官方示例，其次使用可抓取的真实页面截图；按 motion 或 other 编写演示画面的制作说明，注明取材依据和待制作状态。不要要求用户自行录制公开操作，或者编造尚未核验的演示链接。音乐音效没有可用检索接口时用 create 或 user，不要假称已生成。不要执行搜索，不要声称素材已经完成。'
      : 'Break the approved shots into concrete material needs. Reply with only JSON {"items":[{"id":"shot-1-image","shot":"Shot 1","type":"photo","description":"Visual and purpose","method":"search","queries":["generic english phrase","alternative phrase"],"draft":""}]}. At least one item per shot, at most 24. type: photo/illustration/screenshot/screen_recording/motion/music/sound/voice/other. method: search/create/user. Use search for public photos and illustrations with up to 3 generic English phrases, excluding private names, accounts and internal links. Use create for a design draft without claiming a media file exists. Use user when private accounts, private material, or footage only the operator can supply is required. For public product demonstrations, use create and describe the footage plan as motion or other, prioritizing official demos or examples from existing sources, then capturable real screenshots. State the source and pending production status. Do not ask the operator to record public workflows or invent unverified demo links. Do not claim to have searched or generated assets.';
    const githubCaptureInstruction = zh
      ? '公开 GitHub 仓库首页、README 或 Releases 截图使用 type screenshot、method user，并在 description 明确写 GitHub，MaxSocial 会负责抓取。如上下文已有已选定的公开仓库链接，在 draft 列出这些链接。禁止猜测未确定的仓库。'
      : 'Use type screenshot and method user for public GitHub repository, README or Releases captures. Name GitHub in description so MaxSocial can capture it. List existing selected repository URLs in draft when available. Do not guess unselected repositories.';
    void onRegenerate(searchScope + instruction + '\n' + githubCaptureInstruction + '\n\n' + context.slice(0, 12000)
      + (requestedMaterials ? '\n\n' + (zh ? '先前的素材备注，按上述规则重新判断由谁准备' : 'Prior material notes. Reassess responsibility using the rules above.') + '\n' + requestedMaterials.slice(0, 2000) : '')).catch(() => undefined);
  }

  async function confirmChecklist(batchApprovedCount?: number) {
    if (confirmed || savingConfirmation) return;
    setSavingConfirmation(true);
    setConfirmationError(false);
    try {
      await onChecklistApproved({ version, items: items.map(({ id, title, body }) => ({ id, title, body })), requestedMaterials, batchApprovedCount });
    } catch { setConfirmationError(true); }
    finally { setSavingConfirmation(false); }
  }

  function saveDecisions(changes: Record<string, Decision>, batchApprovedCount?: number) {
    const updated = { ...decisions };
    for (const [id, decision] of Object.entries(changes)) {
      updated[id] = { restoredFrom: decisions[id]?.restoredFrom, ...decision };
    }
    setDecisions(updated);
    if (currentSegment && changes[currentSegment.id]?.status === 'approved') setSelectedSegmentId(null);
    try { localStorage.setItem(key, JSON.stringify(updated)); } catch { /* Browser storage is optional. */ }
    if (!allApproved && !redesignPending && items.length && items.every(({ id, body, revision }) =>
      body.trim() && updated[id]?.status === 'approved' && updated[id].revision === revision)) {
      void confirmChecklist(batchApprovedCount);
    } else if (batchApprovedCount) {
      onBatchApproved(version, batchApprovedCount);
    }
  }

  function decide(id: string, decision: Decision) {
    saveDecisions({ [id]: decision });
  }

  async function redesignShots() {
    if (disabled || redesignPending) return;
    const instruction = zh
      ? '整体重新设计分镜。保持口播文字、镜头数量和必需素材约束。为每个镜头写清画面、用途与所需素材。使用 discussion，reply 只返回 ### 分镜草稿 及镜头列表，每条以独立一行 1. **镜头 1：标题** 开始，依次编号，正文另起一行。'
      : 'Redesign all shots as a sequence. Preserve narration, shot count, and required input constraints. Give each shot a visual, purpose and materials. Use discussion and return only ### Shot drafts followed by numbered entries, each starting on its own line as 1. **Shot 1: Title**, with its body on the next line.';
    const context = [...narration, ...batchShots].map(({ title, body }) => title + '\n' + body.slice(0, 850)).join('\n\n');
    try {
      await onRegenerate(shotRedesignPrefix + draft.id + '\n' + instruction + '\n\n'
        + (zh ? '整体修改方向：' : 'Redesign direction: ') + redesignNote.trim() + '\n\n'
        + (zh ? '必需素材约束：' : 'Required inputs: ') + (requestedMaterials ?? '').slice(0, 1200) + '\n\n'
        + context.slice(0, 12000));
      setRedesignOpen(false);
      setEditingId(null);
    } catch { /* The conversation displays the request error. */ }
  }

  function renderReviewItem(item: typeof items[number], scriptSegment = false) {
    return <article key={item.id} role={scriptSegment ? 'tabpanel' : undefined}
      id={scriptSegment ? `${tabId}-panel` : undefined}
      aria-labelledby={scriptSegment ? `${tabId}-tab-${item.id}` : undefined}>
      {scriptSegment ? <dl className="cw-script-segment-context">
        <div><dt>{zh ? '本段作用' : 'Purpose'}</dt><dd>{item.purpose}</dd></div>
        <div><dt>{zh ? '审核对象' : 'Reviewing'}</dt><dd>{zh ? '口播文字' : 'Narration text'}</dd></div>
        <div><dt>{zh ? '关联画面' : 'Related visual'}</dt><dd>{item.shot?.title ?? (zh ? '分镜阶段确认' : 'Confirmed in shot review')}</dd></div>
        <div><dt>{zh ? '所需素材' : 'Materials'}</dt><dd>{zh ? '随关联分镜确认' : 'Confirmed with the related shot'}</dd></div>
      </dl> : null}
      <div className="cw-draft-review-item-header">
        <h3>{item.title}</h3>
        <Badge tone={item.decision?.status === 'approved' ? 'success' : item.decision?.status === 'changes' ? 'warning' : 'neutral'}>
          {item.decision?.status === 'approved' ? (zh ? '已通过' : 'Approved')
            : item.decision?.status === 'changes' ? (zh ? '待修改' : 'Changes requested') : (zh ? '待审阅' : 'To review')}
        </Badge>
      </div>
      {item.body ? <MarkdownMessage compact>{item.body}</MarkdownMessage> : (
        <p>{fullScriptPending ? (zh ? 'AI 正在连贯起草整篇口播…' : 'AI is drafting the full narration…')
          : (zh ? '这一段还没有草稿。' : 'This segment has no draft yet.')}</p>
      )}
      {item.decision?.note && <p className="cw-draft-review-note">{zh ? '修改意见' : 'Feedback'} · {item.decision.note}</p>}
      {item.latestTask && ['pending','running','claimed','cancel_requested'].includes(item.latestTask.status) && (
        <p role="status">{zh ? '正在重新生成这一项…' : 'Regenerating this item…'}</p>
      )}
      {!item.body ? (
        <div className="ms-row-actions">
          <Button variant="primary" size="sm" disabled={disabled || fullScriptPending} onClick={draftFullScript}>
            {zh ? '生成完整口播初稿' : 'Draft the full narration'}
          </Button>
        </div>
      ) : editingId === item.id ? (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!note.trim()) return;
          decide(item.id, { status: 'changes', revision: item.revision, note: note.trim() });
          setEditingId(null);
        }}>
          <label className="ms-field">
            <span>{zh ? '修改意见' : 'Feedback'}</span>
            <textarea autoFocus className="ms-textarea" value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} required />
          </label>
          <div className="ms-row-actions">
            <Button size="sm" onClick={() => setEditingId(null)}>{zh ? '取消' : 'Cancel'}</Button>
            <Button size="sm" type="submit" variant="primary" disabled={!note.trim()}>{zh ? '保存修改意见' : 'Save feedback'}</Button>
          </div>
        </form>
      ) : (
        <div className="ms-row-actions">
          <Button size="sm" variant="secondary" disabled={isApproved(item)}
            className={isApproved(item) ? 'cw-review-approved' : undefined}
            onClick={() => decide(item.id, { status: 'approved', revision: item.revision })}>
            {isApproved(item) ? (zh ? '已通过' : 'Approved') : (zh ? '通过' : 'Approve')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => { setNote(item.decision?.note ?? ''); setEditingId(item.id); }}>
            {zh ? '退回修改' : 'Request changes'}
          </Button>
          {item.hasOriginal && item.revision !== item.originalRevision && (
            <Button size="sm" variant="ghost" disabled={disabled}
              onClick={() => decide(item.id, { status: 'pending', revision: item.originalRevision, restoredFrom: item.revision })}>
              {zh ? '恢复原版' : 'Restore original'}
            </Button>
          )}
          {item.decision?.status === 'changes' && (
            <Button size="sm" variant="primary" disabled={disabled} onClick={() => void onRegenerate(
              revisionPrefix + JSON.stringify({ draftId: draft.id, itemId: item.id }) + '\n'
              + (zh ? '只重写以下一个条目。使用 discussion 阶段，reply 只返回此条目的新版正文。不要返回整份制作清单，不要改动其他条目或简报。' : 'Rewrite only this item. Use discussion and return only the revised item body in reply. Do not change other items or the Brief.')
              + '\n' + item.title + '\n' + item.body.slice(0, 12000) + '\n' + (item.decision?.note ?? '')
            ).catch(() => undefined)}>{zh ? '重新生成此项' : 'Regenerate this item'}</Button>
          )}
        </div>
      )}
    </article>;
  }

  const currentStage = selectedStage ?? (allApproved ? 'materials' : narrationApproved ? 'shots' : 'narration');
  const stages = [
    { id: 'narration', title: zh ? '口播' : 'Narration', complete: narrationApproved,
      status: !narration.length ? (zh ? '无需口播' : 'No narration required')
        : narrationApproved ? (zh ? '已通过' : 'Approved')
        : `${narration.filter(isApproved).length} / ${narration.length}` },
    { id: 'shots', title: zh ? '分镜' : 'Shots', complete: shotsApproved,
      status: shotsApproved ? (zh ? '已通过' : 'Approved') : `${shotRows.filter(isApproved).length} / ${shotRows.length}` },
    { id: 'materials', title: zh ? '素材' : 'Materials', complete: false,
      status: !allApproved ? (zh ? '待审核' : 'Waiting for review')
        : searchPending ? (zh ? '拆解中' : 'Planning')
        : materialPlan || searchQuery ? (zh ? '逐项准备' : 'Preparing items') : (zh ? '待拆解' : 'Ready to plan') }
  ] as const;
  const stageTabId = (stage: ReviewStage) => `${tabId}-stage-${stage}`;
  const stagePanelId = (stage: ReviewStage) => `${stageTabId(stage)}-panel`;

  return (
    <section className="cw-draft-review" aria-label={zh ? '逐项审核' : 'Review each item'}>
      <header>
        <strong>{zh ? '制作审阅' : 'Production review'}</strong>
        <Badge tone={approved === items.length ? 'success' : 'neutral'}>
          {zh ? `${approved} / ${items.length} 项通过` : `${approved} / ${items.length} approved`}
        </Badge>
      </header>
      <div className="cw-review-stage-rail" role="tablist" aria-label={zh ? '制作分类' : 'Production stages'}>
        {stages.map((stage, index) => (
          <button key={stage.id} type="button" role="tab" id={stageTabId(stage.id)}
            aria-selected={currentStage === stage.id} aria-controls={stagePanelId(stage.id)}
            data-state={stage.complete ? 'complete' : undefined} tabIndex={currentStage === stage.id ? 0 : -1}
            onClick={() => setSelectedStage(stage.id)}
            onKeyDown={(event) => {
              const next = event.key === 'ArrowRight' ? (index + 1) % stages.length
                : event.key === 'ArrowLeft' ? (index + stages.length - 1) % stages.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? stages.length - 1 : -1;
              if (next < 0) return;
              event.preventDefault();
              setSelectedStage(stages[next].id);
              document.getElementById(stageTabId(stages[next].id))?.focus();
            }}>
            <span aria-hidden="true">{index + 1}</span>
            <span><strong>{stage.title}</strong><small>{stage.status}</small></span>
          </button>
        ))}
      </div>
      <div className="cw-review-stage-content" role="tabpanel" id={stagePanelId('narration')}
        aria-labelledby={stageTabId('narration')} hidden={currentStage !== 'narration'}>
      {narration.length > 0 && (
        <section className="cw-project-next-step" aria-label={zh ? '口播脚本进度' : 'Narration progress'}>
          <header><div>
            <h2>{zh ? '口播脚本' : 'Narration script'}</h2>
            <p>{zh ? '先生成一篇完整口播，再按叙事段落审核；段落不是单个镜头。' : 'Generate one complete narration first, then review it by narrative section. A section is not a single shot.'}</p>
          </div></header>
          <div className="cw-narration-progress" role="tablist" aria-label={zh ? '脚本段落' : 'Script segments'}>
            {narration.map((item, index) => (
              <button key={item.id} type="button" role="tab" id={`${tabId}-tab-${item.id}`}
                aria-selected={selectedSegment?.id === item.id}
                aria-controls={selectedSegment?.id === item.id ? `${tabId}-panel` : undefined}
                aria-current={currentSegment?.id === item.id ? 'step' : undefined}
                tabIndex={selectedSegment?.id === item.id ? 0 : -1}
                onClick={() => setSelectedSegmentId(item.id)}
                onKeyDown={(event) => {
                  const next = event.key === 'ArrowRight' ? (index + 1) % narration.length
                    : event.key === 'ArrowLeft' ? (index + narration.length - 1) % narration.length
                      : event.key === 'Home' ? 0 : event.key === 'End' ? narration.length - 1 : -1;
                  if (next < 0) return;
                  event.preventDefault();
                  setSelectedSegmentId(narration[next].id);
                  document.getElementById(`${tabId}-tab-${narration[next].id}`)?.focus();
                }}>
                <strong>{item.id === 'opening' ? (zh ? '开场' : 'Opening') : item.title}</strong>
                {item.purpose ? <span>{item.purpose}</span> : null}
                <small>{isApproved(item) ? (zh ? '已通过' : 'Approved')
                  : currentSegment?.id === item.id ? (zh ? '当前' : 'Current')
                    : item.body ? (zh ? '待审阅' : 'To review') : (zh ? '未开始' : 'Not started')}</small>
              </button>
            ))}
          </div>
          <p>{currentSegment
            ? (zh ? `当前处理「${currentSegment.title}」。${currentSegment.body ? '审阅这一段后再继续。' : '先生成完整口播初稿，再逐段审阅。'}` : `Current: ${currentSegment.title}. Review this segment before moving on.`)
            : (zh ? '口播各段已通过。核对分镜后，按镜头准备素材。' : 'Narration is approved. Review the shots, then prepare materials by shot.')}</p>
        </section>
      )}
      {selectedSegment ? renderReviewItem(selectedSegment, true) : null}
      {!narration.length && <p>{zh ? '当前作品无需口播。' : 'This project does not require narration.'}</p>}
      </div>
      <div className="cw-review-stage-content" role="tabpanel" id={stagePanelId('shots')}
        aria-labelledby={stageTabId('shots')} hidden={currentStage !== 'shots'}>
      {shotRows.length > 0 && <section className="cw-review-phase" aria-labelledby={`${tabId}-shots-title`}>
        <header>
          <div><h2 id={`${tabId}-shots-title`}>{zh ? '分镜审核' : 'Shot review'}</h2>
            <p>{zh ? '分镜描述口播对应的画面做法；素材是实现分镜所需的文件，下一阶段再统一搜索和补齐。'
              : 'Shots describe how the narration appears on screen. Materials are the files needed to realize them and are collected next.'}</p></div>
          <Badge tone={shotsApproved ? 'success' : 'neutral'}>{shotRows.filter(isApproved).length} / {shotRows.length}</Badge>
        </header>
        {batchShots.length > 0 && <div className="ms-row-actions">
          <Button size="sm" variant="secondary" className={shotsApproved && !redesignPending ? 'cw-review-approved' : undefined}
            disabled={redesignPending || batchShots.every(isApproved)
            || batchShots.some(({ body }) => !body.trim())} onClick={() => {
            saveDecisions(Object.fromEntries(batchShots.map(({ id, revision }) => [id, { status: 'approved', revision }])),
              batchShots.filter((item) => !isApproved(item)).length);
            if (batchShots.some(({ id }) => id === editingId)) setEditingId(null);
          }}>{shotsApproved && !redesignPending ? (zh ? '已通过' : 'Approved') : (zh ? '批量通过' : 'Approve all shots')}</Button>
          <Button size="sm" variant="ghost" disabled={disabled || redesignPending} aria-expanded={redesignOpen}
            onClick={() => setRedesignOpen((open) => !open)}>
            {zh ? '重新设计全部分镜' : 'Redesign all shots'}
          </Button>
        </div>}
        {redesignOpen && <form onSubmit={(event) => { event.preventDefault(); void redesignShots(); }}>
          <label className="ms-field">
            <span>{zh ? '整体修改方向（可选）' : 'Redesign direction (optional)'}</span>
            <textarea className="ms-textarea" rows={2} maxLength={2000} value={redesignNote}
              onChange={(event) => setRedesignNote(event.target.value)} />
          </label>
          <p className="cw-draft-review-note">{zh ? '新版分镜生成后，全部镜头需要重新审核。'
            : 'Review all shots again after the new version is ready.'}</p>
          <div className="ms-row-actions">
            <Button type="button" size="sm" variant="ghost" onClick={() => setRedesignOpen(false)}>{zh ? '取消' : 'Cancel'}</Button>
            <Button type="submit" size="sm" variant="primary" disabled={disabled || redesignPending}>
              {zh ? '开始重新设计' : 'Start redesign'}
            </Button>
          </div>
        </form>}
        {redesignPending ? <p role="status">{zh ? 'AI 正在重新设计全部分镜…' : 'AI is redesigning all shots…'}</p>
          : latestRedesign && !latestRedesign.valid && <p role="status">
            {zh ? '没有收到完整的新分镜，当前版本已保留。可以重试。' : 'The new shot list was incomplete. The current version is still available. Try again.'}
          </p>}
        <div className="cw-review-phase-list">{shotRows.map((item) => renderReviewItem(item))}</div>
      </section>}
      {!shotRows.length && <p>{zh ? '当前制作清单没有分镜。' : 'This checklist has no shots.'}</p>}
      </div>
      <div className="cw-review-stage-content" role="tabpanel" id={stagePanelId('materials')}
        aria-labelledby={stageTabId('materials')} hidden={currentStage !== 'materials'}>
      {allApproved ? (
        <section className="cw-project-next-step" aria-label={zh ? '审核后的下一步' : 'Next after review'}>
          <header>
            <div>
              <h2>{zh ? '素材清单' : 'Materials checklist'}</h2>
              {!searchRequest && <p>{zh ? '按分镜整理要确认的制作说明、网页截图和待补素材。'
                : 'Organize production instructions, page screenshots, and materials to supply by shot.'}</p>}
            </div>
          </header>
          {!searchRequest && requestedMaterials && !noRequestedMaterials && <MarkdownMessage compact>{requestedMaterials}</MarkdownMessage>}
          {searchPending ? <p role="status">{zh ? 'AI 正在拆解逐镜头素材需求…' : 'AI is breaking down material needs by shot…'}</p> : null}
          {searchTask && !searchPending && !searchQuery && !materialPlan ? <p role="status">{zh ? '没有生成可用的逐项素材清单，可以重试。' : 'No usable material plan was generated. Try again.'}</p> : null}
          {materialPlan && searchRequest && !searchPending ? <MaterialPreparation key={searchRequest.id} requestId={searchRequest.id} workspaceId={workspaceId} projectId={projectId}
            plan={materialPlan} saved={savedSearch?.items ? { ...savedSearch, items: savedSearch.items } : undefined}
            choices={materialChoices} githubSourceUrls={githubSourceUrls} zh={zh} disabled={disabled}
            onResults={onSearchResult} onChoice={onMaterialChoice} onUpload={onUploadMaterial}
            onContinue={confirmed ? onReviewed : undefined} />
            : searchQuery && searchRequest && !searchPending ? <ProductionMaterialSearch key={searchRequest.id} query={searchQuery} zh={zh}
            savedResults={savedSearch?.candidates}
            onResults={(candidates) => onSearchResult({ requestId: searchRequest.id, query: searchQuery, candidates })}
            onContinue={confirmed ? onReviewed : undefined} disabled={disabled} /> : null}
          {confirmationError && !confirmed && <p role="alert">{zh ? '清单确认未保存，请重试。' : 'Confirmation could not be saved. Try again.'}</p>}
          <div className="ms-row-actions">
            {!confirmed && <Button size="sm" variant="primary" disabled={savingConfirmation} isLoading={savingConfirmation}
              onClick={() => void confirmChecklist()}>{zh ? '保存清单确认' : 'Save checklist confirmation'}</Button>}
            <Button size="sm" variant={materialPlan || searchQuery ? 'secondary' : 'primary'} disabled={!confirmed || disabled || Boolean(searchPending)}
              onClick={searchMaterials}>{searchRequest ? (zh ? '重新生成清单' : 'Regenerate checklist') : (zh ? '逐镜头准备素材' : 'Prepare materials by shot')}</Button>
          </div>
          {!onReviewed && <p>{zh ? '确认制作方案后可进入制作配置。' : 'Confirm the production plan to open production setup.'}</p>}
        </section>
      ) : <p>{zh ? '口播和分镜通过审核后，可在这里准备素材。' : 'Approve the narration and shots to prepare materials here.'}</p>}
      </div>
    </section>
  );
}
