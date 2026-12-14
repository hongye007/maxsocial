'use client';
import { useWorkspaceAssistant } from '../workspace-assistant/workspace-assistant';
import { Check, ClipboardList, Copy, FolderOpen, Layers, Lightbulb, X } from 'lucide-react';
import { SeriesPlanDrawer } from './series-plan-drawer';
import {creationPresets,creationPresetSchema,requiresGitHubRoundupSources,type ProjectWorkspaceV1} from '@maxsocial/shared';
import { isInteractiveShowcase, readRemotionProjectSelection, readRemotionTemplate, readRuntimeSkillMention, type RemotionTemplate } from '@maxsocial/shared';
import {useCallback,useEffect,useRef,useState,type CSSProperties,type FormEvent} from 'react';
import {apiRequest,archiveContentProject,createAgentFileAttachment,createAgentTextAttachment,createAgentVideoAttachment,getCurrentUser,getStoredWorkspaceId,listContentProjects,listInspirationItems,renameContentProject,restoreContentProject} from '../../lib/api/client';
import type {InspirationItemRecord,ContentProjectRecord} from '../../lib/api/client';
import {useI18n} from '../../lib/i18n/i18n-provider';
import {Button,Input,Badge,Drawer} from '../../ui/primitives';
import {ProjectLibrary} from './project-library';
import {MarkdownMessage} from '../../ui/patterns/markdown-message';
import {NewProjectConversation,ProjectConversation,projectConversationInputId} from './project-conversation';
import {CreationContextDrawer} from './creation-context-drawer';
import {ProjectBriefDrawer} from './project-brief-drawer';
import {GitHubProjectSources} from './github-project-sources';
import {ProjectSourceList} from './project-source-list';
import {CreatorFilesPanel} from './creator-files-panel';
import {CreatorProduction} from './creator-production';
import {creatorBase,creatorContext,creatorCommand,type Brief,type CreatorContext} from './creator-api';
import {buildInspirationBrief,buildInspirationProjectName} from './inspiration-intake';
import {formatProjectListTime,projectListTimestamp,sortProjectListRows} from './project-list-model';
import {getProjectWorkspaceV1} from './project-workspace-api';
import {deriveCreatorWorkflow,selectWorkspaceContent} from './creator-workflow-model';
import type {WorkLifecycle,WorkReleaseSummary,WorkReleaseTargetState} from '@maxsocial/shared';
import {describeWorkspaceLoadFailure,WorkspaceLoadFeedback,type WorkspaceLoadFailure} from '../creator-ui/workspace-load-feedback';
const projectGroups = [
 ['ongoing', '创作中', 'Creating'],
 ['ready', '待发布', 'Ready to publish'],
 ['publishing', '发布中', 'Publishing'],
 ['published', '已发布', 'Published'],
 ['archived', '已归档', 'Archived']
] as const;
type ProjectGroup = typeof projectGroups[number][0];
function releaseTargetLabel(state: WorkReleaseTargetState, tr: (cn: string, en: string) => string) {
 if (state === 'published') return tr('已发布', 'Published');
 if (state === 'in_progress') return tr('发布中', 'Publishing');
 if (state === 'failed') return tr('失败', 'Failed');
 if (state === 'cancelled') return tr('已取消', 'Cancelled');
 return tr('待发布', 'Pending');
}
type ProjectListItem = {id:string;title:string;status:string;currentStage:string|null;updatedAt:string;archivedAt?:string|null;finalizedAt?:string|null;finalizedVersion?:number;revisionRequestedAt?:string|null;revisionRequestNote?:string|null;release?:WorkReleaseSummary;lifecycle?:WorkLifecycle};
const publishingStages = ['package', 'release'];
const readyPhases = ['reviewing', 'release_preparation'];
const empty:Brief={successSignal:'',resourceNeeds:[],topic:'',objective:'',audience:'',coreArgument:'',angle:'',outline:[],platforms:['youtube','tiktok'],format:'video',language:'zh-CN',constraints:[],openQuestions:[]};
function projectNameFromPrompt(prompt:string,zh:boolean){
 const cleanPrompt=readRuntimeSkillMention(prompt)?.prompt||prompt;
 const firstLine=cleanPrompt.split(/\r?\n/).map(line=>line.trim()).find(Boolean)??(zh?'新作品':'New creation');
 if(zh){
  const withoutFillers=firstLine
   .replace(/[.。…·,，、\s]*(?:呃+|嗯+|啊+|哦+|那个|就是说?|然后呢?)[.。…·,，、\s]*/gu,' ')
   .replace(/[.…·]{2,}/g,' ')
   .trim();
  const clauses=(withoutFillers||firstLine).split(/[，,。！？]/u).map(part=>part.trim()).filter(Boolean);
  const stripLead=(text:string)=>{
   let s=text;
   for(let i=0;i<6;i++){
    const next=s
     .replace(/^(?:请|帮我|我想|我要|给我|竖屏|横屏|用\s*\d+\s*秒(?:左右)?(?:讲清楚|看懂|说清)?|\d+\s*秒(?:左右)?(?:科普|快评|解读)?|制作|做|拍|写|生成|讲清楚|聊聊|解析|介绍|一期|一个|一条|一段|一篇|关于|为什么|为何|新发布的|刚发布的|最近发布的)[：:\s]*/u,'')
     .trim();
    if(next===s)break;
    s=next;
   }
   return s;
  };
  const meaningfulClauses=clauses.map(stripLead).filter(part=>part.length>=2);
  let stripped=meaningfulClauses.slice(0,3).join('')||stripLead(clauses[0]??firstLine);
  stripped=stripped
   .replace(/(?:的)?(?:科普|知识|商业|技术|文化)?(?:一个)?(?:热点)?(?:的)?(?:短)?视频$/u,'')
   .replace(/[，。！？、：:；;“”‘’·….\s]+/g,'')
   .trim();
  const base=stripped||(withoutFillers||firstLine).replace(/[，。！？、：:；;“”‘’·….\s]+/g,'');
  const beforePivot=base.split(/(?:如何|怎么|怎样|为什么|为何|能把)/u)[0]??'';
  const source=Array.from(base).length>14&&Array.from(beforePivot).length>=4?beforePivot:base;
  const chars=Array.from(source);
  if(chars.length<=14)return source||'新作品';
  let cut=14;
  while(cut>4&&/[A-Za-z0-9]/.test(chars[cut-1]??'')&&/[A-Za-z0-9]/.test(chars[cut]??''))cut-=1;
  return chars.slice(0,cut).join('')||'新作品';
 }
 return firstLine.split(/\s+/).filter(Boolean).slice(0,8).join(' ');
}
export function CreatorWorkspace(){
 const{locale}=useI18n(),zh=locale==='zh-CN',tr=(cn:string,en:string)=>zh?cn:en;
 const [mode, setMode] = useState<'activity' | 'review' | 'sources'>('activity');
 const [creationPanel,setCreationPanel]=useState<'inspiration'|'brief'|null>(null);
 const creationTrigger=useRef<HTMLButtonElement>(null);
 function openCreationPanel(panel:'inspiration'|'brief',trigger:HTMLButtonElement){
  creationTrigger.current=trigger;
  setCreationPanel(panel);
 }
 function closeCreationPanel(){
  setCreationPanel(null);
  requestAnimationFrame(()=>creationTrigger.current?.focus());
 }
 const [listOpen, setListOpen] = useState(true);
 const [reviewListOpen, setReviewListOpen] = useState(false);
 const [inspector, setInspector] = useState(true);
 const [productionOpen, setProductionOpen] = useState(false);
 const [planProjectId, setPlanProjectId] = useState<string | null>(null);
 const [filesProjectId, setFilesProjectId] = useState<string | null>(null);
 const [checklistProjectId, setChecklistProjectId] = useState<string | null>(null);
 const [briefDrawer, setBriefDrawer] = useState<{projectId:string;revisionId?:string}|null>(null);
 const [projectDetails, setProjectDetails] = useState<{projectId:string;revisionId?:string}|null>(null);
 const [outputRecord, setOutputRecord] = useState<{projectId:string;id:string}|null>(null);
 const [checklistOutput, setChecklistOutput] = useState<{projectId:string;id:string|null}|null>(null);
 const updateChecklistOutput = useCallback((projectId:string,id:string|null) => {
  setChecklistOutput(previous => previous?.projectId===projectId && previous.id===id ? previous : {projectId,id});
 }, []);
 const [search, setSearch] = useState('');
 const [renamingProject, setRenamingProject] = useState<ProjectListItem | null>(null);
 const [groups, setGroups] = useState({ ongoing: true, ready: true, publishing: false, published: false, archived: false });
 const [seriesDrawerOpen, setSeriesDrawerOpen] = useState(false);
 const [pinnedProjectIds,setPinnedProjectIds]=useState<string[]>([]);
 const[w,setW]=useState(''),[sources,setSources]=useState<InspirationItemRecord[]>([]),[selected,setSelected]=useState<string[]>([]),[projects,setProjects]=useState<ProjectListItem[]>([]),[context,setContext]=useState<CreatorContext|null>(null),[workspaceView,setWorkspaceView]=useState<ProjectWorkspaceV1|null>(null),[brief,setBrief]=useState<Brief>(empty),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const detailsOpen = Boolean(context && projectDetails?.projectId === context.project.id);
 const detailRevision = detailsOpen ? context?.project.revisions.find(({id})=>id===projectDetails?.revisionId) : undefined;
 const [failure,setFailure]=useState<WorkspaceLoadFailure|null>(null);
 const [retry,setRetry]=useState(0);
 const [conversationStages, setConversationStages] = useState<{
  projectId: string;
  brief: boolean;
  draft: boolean;
  production: boolean;
  release: boolean;
  order: Array<'brief' | 'draft' | 'production' | 'release'>;
 } | null>(null);
 const updateStageSummary = useCallback((projectId: string, summary: {
  brief: boolean;
  draft: boolean;
  production: boolean;
  release: boolean;
  order: Array<'brief' | 'draft' | 'production' | 'release'>;
 }) => {
  setConversationStages((current) => {
   if (current && current.projectId === projectId && current.brief === summary.brief
    && current.draft === summary.draft && current.production === summary.production
    && current.release === summary.release && current.order.join(',') === summary.order.join(',')) return current;
   return { projectId, ...summary };
  });
 }, []);
 const stageHighlightTimer = useRef<number | null>(null);
 const [copiedProjectId, setCopiedProjectId] = useState<string | null>(null);
 const copyIdTimer = useRef<number | null>(null);
 useEffect(() => () => {
  if (stageHighlightTimer.current) window.clearTimeout(stageHighlightTimer.current);
  if (copyIdTimer.current) window.clearTimeout(copyIdTimer.current);
 }, []);
 function copyProjectId(id: string) {
  void (async () => {
   try {
    await navigator.clipboard.writeText(id);
   } catch {
    const input = document.createElement('textarea');
    input.value = id;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    document.body.removeChild(input);
   }
   setCopiedProjectId(id);
   if (copyIdTimer.current) window.clearTimeout(copyIdTimer.current);
   copyIdTimer.current = window.setTimeout(() => setCopiedProjectId(null), 1600);
  })();
 }
 const intakeIntent=useRef<string|null>(null);
 useEffect(() => {
  if (window.matchMedia('(max-width: 900px)').matches) {
   setListOpen(false);
   setInspector(false);
  }
 }, []);
 const records=useRef<ContentProjectRecord[]>([]);const[legacy,setLegacy]=useState<ContentProjectRecord|null>(null);
 const openedProject=useRef<string|null>(null);
 const [remotionTemplate,setRemotionTemplate]=useState<RemotionTemplate|null>(null);
 const [creationTemplateSlug,setCreationTemplateSlug]=useState<string|null>(null);
 const [initialPrompt,setInitialPrompt]=useState<string|null>(null);
 const [autoSendPrompt,setAutoSendPrompt]=useState(false);
 const [autoSendIntent,setAutoSendIntent]=useState<string|null>(null);
 const intents=useRef(new Map<string,string>());
 const key=(operation:string,body:unknown)=>{const signature=operation+JSON.stringify(body);if(!intents.current.has(signature))intents.current.set(signature,crypto.randomUUID());return intents.current.get(signature)!;};
 async function open(workspace:string,id:string){openedProject.current=id;try{localStorage.setItem(`maxsocial:last-project:${workspace}`,id);}catch{ /* ignore storage errors */ }const existing=records.current.find(p=>p.id===id);if(existing&&!(existing as unknown as {headRevisionId?:string}).headRevisionId){setLegacy(existing);setContext(null);setWorkspaceView(null);history.replaceState(null,'',`?projectId=${id}`);return;}setLegacy(null);const[data,aggregate]=await Promise.all([creatorContext(workspace,id),getProjectWorkspaceV1(workspace,id)]);if(openedProject.current!==id)return;setContext(data);setWorkspaceView(aggregate);setBrief(data.project.headRevision.brief);history.replaceState(null,'',`?projectId=${id}`);}
 async function load(workspace:string){const rows=await listContentProjects(workspace,{includeArchived:true});records.current=rows;setProjects(rows);return rows;}
 useEffect(()=>{let disposed=false;void(async()=>{try{
  const user=await getCurrentUser();
  const workspace=user.workspaces.find(row=>row.id===getStoredWorkspaceId())?.id??user.workspaces[0]?.id;
  if(!workspace)throw Error('请先创建工作区');
  if(disposed)return;
  setW(workspace);
  const availableSources=(await listInspirationItems(workspace)).filter(s=>!s.archivedAt);
  setSources(availableSources);
  const rows=await load(workspace);
  const params=new URL(location.href).searchParams;
  const selectedIds=(params.get('sources')??'').split(',').filter(Boolean);
  const selectedSources=selectedIds.map(id=>availableSources.find(source=>source.id===id)).filter((source):source is InspirationItemRecord=>Boolean(source));
  setSelected(selectedSources.map(source=>source.id));
  let draft=selectedSources.length?buildInspirationBrief(selectedSources,locale):empty;
  const preset=creationPresetSchema.safeParse(params.get('preset'));
  if(preset.success)draft={...draft,creationPreset:preset.data,format:creationPresets[preset.data].format};
  const remotionId=params.get('remotionTemplate');
  const remotionVersion=params.get('remotionVersion');
  const remotion=remotionId&&remotionVersion?readRemotionTemplate(remotionId,remotionVersion):undefined;
  if(remotionId&&!remotion)throw Error(tr('模板版本已不可用，请返回资产库重新选择。','This version is unavailable. Choose a template in the Asset Library.'));
  setRemotionTemplate(remotion??null);
  const templateSlug=params.get('creationTemplate')?.trim()||null;
  setCreationTemplateSlug(templateSlug);
  const promptParam=params.get('prompt')?.trim()||null;
  setInitialPrompt(promptParam);
  setAutoSendPrompt(Boolean(promptParam && params.get('send')==='1'));
  setAutoSendIntent(params.get('intent')?.trim()||null);
  if(remotion)draft={...draft,creationPreset:undefined,format:'video'};
  setBrief(draft);
  if(params.get('autoStart')==='1'){
   if(!selectedIds.length||selectedSources.length!==selectedIds.length)throw Error(tr('所选灵感已变化，请返回灵感重新选择。','The selected inspiration changed. Return to Inspiration and select it again.'));
   setBusy(true);
   const body={sources:selectedSources.map(source=>({kind:'inspiration' as const,inspirationItemId:source.id,expectedUpdatedAt:source.updatedAt})),briefDraft:draft,projectName:buildInspirationProjectName(selectedSources,locale),startConversation:true,
    ...(remotion?{remotionTemplate:{id:remotion.id,version:remotion.version}}:{})};
   const requestedKey=params.get('intent');
   intakeIntent.current ??= crypto.randomUUID();
   const result=await creatorCommand<{projectId:string}>(`/workspaces/${workspace}/content-project-intakes`,body,requestedKey&&requestedKey.length>=16?requestedKey:intakeIntent.current);
   if(disposed)return;
   await open(workspace,result.projectId);
   await load(workspace);
   setMode('activity');
   return;
  }
  let storedPinned: string[] = [];
  let lastOpenedId: string | null = null;
  try {
   const rawPinned = localStorage.getItem(`maxsocial:pinned-projects:${workspace}`);
   storedPinned = rawPinned ? JSON.parse(rawPinned) : [];
   lastOpenedId = localStorage.getItem(`maxsocial:last-project:${workspace}`);
  } catch { storedPinned = []; lastOpenedId = null; }
  const remembered = lastOpenedId ? rows.find(row => row.id === lastOpenedId && row.status !== 'archived')?.id : undefined;
  const firstOngoing = sortProjectListRows(
   rows.filter(row => row.status !== 'archived' && !publishingStages.includes(row.currentStage ?? '')),
   storedPinned,
   'ongoing'
  )[0]?.id;
  const id = params.get('projectId')
   ?? (!params.has('new') && location.pathname !== '/start'
    ? (remembered ?? firstOngoing ?? rows.find(row => row.status !== 'archived')?.id)
    : undefined);
  if(id&&!disposed)await open(workspace,id);else setMode('activity');
 }catch(e){if(!disposed)setFailure(describeWorkspaceLoadFailure(e));}finally{if(!disposed){setBusy(false);setLoading(false);}}})();return()=>{disposed=true;};},[retry]);
 useEffect(()=>{
  if(!w)return;
  try{const stored=localStorage.getItem(`maxsocial:pinned-projects:${w}`);setPinnedProjectIds(stored?JSON.parse(stored):[]);}catch{setPinnedProjectIds([]);}
 },[w]);
 useEffect(()=>{if(!context||!context.tasks.some(t=>t?.status && ['pending','running','claimed','cancel_requested'].includes(t.status)))return;const id=context.project.id;const timer=setTimeout(()=>{void creatorContext(w,id).then(data=>{if(openedProject.current===id)setContext(data);}).catch(e=>setError((e as Error).message));},3000);return()=>clearTimeout(timer);},[context,w]);
 async function act(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const refreshProject=useCallback(async(id:string)=>{
  const [data,aggregate]=await Promise.all([creatorContext(w,id),getProjectWorkspaceV1(w,id)]);
  if(openedProject.current===id){setContext(data);setWorkspaceView(aggregate);}
 },[w]);
 if(loading)return <p className="cw-workspace-loading" role="status">{tr('正在加载项目与来源…','Loading projects and sources…')}</p>;
 if(failure)return <WorkspaceLoadFeedback failure={failure} onRetry={()=>{setFailure(null);setLoading(true);setRetry(value=>value+1);}}/>;
 const refresh=async()=>{if(context)await refreshProject(context.project.id);};
 function openBriefRevision(revisionId:string){
  if(!context)return;
  setBriefDrawer({projectId:context.project.id,revisionId});
 }
 const currentId = context?.project.id ?? legacy?.id;
 const checklistOutputId = checklistOutput?.projectId === currentId ? checklistOutput?.id : null;
 const confirmedBrief = context?.project.revisions.find(revision => revision.id === context.project.confirmedRevisionId && revision.confirmedAt);
 const workspaceContent=selectWorkspaceContent(workspaceView,context?.project.id);
 const workflow=workspaceContent?deriveCreatorWorkflow(workspaceContent):null;
 const title = workspaceView?.project.name ?? context?.project.title ?? legacy?.title ?? tr('开始一件新作品','Start a new project');
 const contentTitle=workspaceContent?.name ?? context?.project.title ?? null;
 const projectSources = (context?.project.sourceSnapshots ?? [])
  .filter(source => context?.project.headRevision.sourceIds.includes(source.id))
  .sort((a,b) => (a.snapshot.githubRank ?? Infinity) - (b.snapshot.githubRank ?? Infinity));
 const rankedRepositories = projectSources.filter(source => source.snapshot.githubRank !== undefined);
 const githubSelectionPending = Boolean(context && requiresGitHubRoundupSources(context.project.headRevision.brief)
  && rankedRepositories.length !== 5);
 const sourceCount = context?.project.headRevision.sourceIds.length ?? selected.length;
 const confirmed = workflow?.briefConfirmed ?? Boolean(context && context.project.confirmedRevisionId === context.project.headRevisionId);
 const graphic = context?.project.headRevision.skillSelection?.graphic;
 const graphicTask = graphic && context?.tasks.find(task => task.kind === 'render' && task.projectRevisionId === context.project.headRevisionId);
 const graphicConfirmed = Boolean(graphic && context?.project.headRevisionId === context?.project.confirmedRevisionId);
 const graphicPendingMaterials = graphic?.pages.flatMap(page => page.visual.kind === 'user' ? [page.visual.description] : []) ?? [];
 const graphicFallback = graphicTask?.events.find(event => event.level === 'warning' && event.message.includes('使用纯排版'));
 const graphicFailure = graphicTask && ['failed', 'interrupted', 'cancelled'].includes(graphicTask.status);
 const nativeVideo = Boolean(readRemotionProjectSelection(context?.project.headRevision.skillSelection));
 const produced = nativeVideo ? Boolean(context?.files.some(file => file.role === 'final_video' && file.version.available &&
  file.version.projectRevisionId === context.project.headRevisionId)) : Boolean(workflow?.productionCompleted || (context && readyPhases.includes(context.phase)));
 const reviewed = workflow?.reviewApproved ?? context?.phase === 'release_preparation';
 const released = workflow?.releaseCompleted ?? false;
 const currentWork = projects.find(project => project.id === currentId) ?? null;
 const revising = Boolean(currentWork?.revisionRequestedAt);
 const finalized = Boolean(currentWork?.finalizedAt) && !revising;
 const releaseTargets = currentWork?.release?.targets ?? [];
 const releaseReached = reviewed || finalized || Boolean(workflow?.publishedChannelCount || workflow?.publishingChannelCount || workflow?.failedChannelCount);
 const productionReached = produced || reviewed || releaseReached || Boolean(context?.tasks.length || context?.phase === 'producing');
 const activeStages = conversationStages?.projectId === currentId ? conversationStages : null;
 const draftReached = Boolean(activeStages?.draft || productionReached || produced || reviewed);
 const productionStageReached = Boolean(activeStages?.production || productionReached);
 const releaseStageReached = Boolean(activeStages?.release || releaseReached);
 function jumpToConversationAnchor(anchorIds: string[], fallback?: () => void) {
  setMode('activity');
  setProductionOpen(false);
  setFilesProjectId(null);
  setChecklistProjectId(null);
  requestAnimationFrame(() => {
   const target = anchorIds.map((id) => document.getElementById(id)).find((element): element is HTMLElement => Boolean(element));
   if (!target) {
    fallback?.();
    return;
   }
   document.querySelectorAll<HTMLElement>('[data-stage-highlight="true"]').forEach((element) => {
    delete element.dataset.stageHighlight;
   });
   target.scrollIntoView({ block: 'center', behavior: 'smooth' });
   target.focus({ preventScroll: true });
   target.dataset.stageHighlight = 'true';
   if (stageHighlightTimer.current) window.clearTimeout(stageHighlightTimer.current);
   stageHighlightTimer.current = window.setTimeout(() => {
    delete target.dataset.stageHighlight;
   }, 1800);
  });
 }
 const stageDefinitions = {
  brief: { key: 'brief' as const, label: tr('方向与简报', 'Direction & brief'), visible: Boolean(activeStages?.brief || confirmed || draftReached || context), done: confirmed || draftReached,
    detail: confirmed ? tr('定位到确认简报处', 'Jump to confirmed brief') : tr('定位到创作计划处', 'Jump to creation plan'),
    action: () => jumpToConversationAnchor(['conversation-stage-brief'], () => { if (context) setBriefDrawer({ projectId: context.project.id }); }) },
  draft: { key: 'draft' as const, label: tr('脚本与样式', 'Script & style'), visible: draftReached, done: Boolean(activeStages?.draft && productionStageReached) || produced || reviewed,
    detail: tr('定位到脚本与样式草稿', 'Jump to script and style draft'),
    action: () => jumpToConversationAnchor(['conversation-stage-draft', 'conversation-stage-brief']) },
  production: { key: 'production' as const, label: tr('成片与审阅', 'Video & review'), visible: productionStageReached, done: reviewed || releaseStageReached,
    detail: produced ? tr('定位到当前成片卡片', 'Jump to current video card') : tr('定位到制作任务进度', 'Jump to production progress'),
    action: () => jumpToConversationAnchor(['conversation-current-video', 'conversation-stage-production'], () => setProductionOpen(true)) },
  // Creation ends at 定稿; publishing (packages, receipts) belongs to the publishing center.
  release: { key: 'release' as const, label: finalized ? tr(`定稿 v${currentWork?.finalizedVersion ?? 1}`, `Final v${currentWork?.finalizedVersion ?? 1}`) : tr('定稿', 'Finalize'), visible: releaseStageReached || productionStageReached, done: finalized,
    detail: finalized ? tr('创作已完成，前往发布中心发布', 'Creation complete — publish from the publishing center') : tr('通过当前成片即定稿', 'Approving the current video finalizes the work'),
    action: () => jumpToConversationAnchor(['conversation-current-video', 'conversation-release'], () => { if (currentId && finalized) window.location.assign(`/publishing?workId=${encodeURIComponent(currentId)}`); }) }
 };
 const orderedStageKeys: Array<'brief' | 'draft' | 'production' | 'release'> = ['brief', 'draft', 'production', 'release'];
 const workflowSteps = orderedStageKeys.map((key) => stageDefinitions[key]);
 const completedSteps = workflowSteps.filter(step => step.done).length;
 const currentStep = workflowSteps.find(step => !step.done);
 const publishedChannels = workspaceContent?.channelPosts.filter(post => post.state === 'published' && post.publication) ?? [];
 const matches = projects.filter(project => project.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 function projectGroup(project: typeof projects[number]): ProjectGroup {
  if (project.status === 'archived') return 'archived';
  // Server-derived (docs/02-domain/work-release-handoff.md §3.3): 定稿 + publish targets decide the group.
  const group = project.lifecycle?.group;
  if (group === 'creating') return 'ongoing';
  if (group) return group;
  return publishingStages.includes(project.currentStage ?? '') ? 'publishing' : 'ongoing';
 }
 function startNew() {
  openedProject.current = null;
  setLegacy(null);
  setContext(null);
  setRemotionTemplate(null);
  setCreationPanel(null);
  setWorkspaceView(null);
  setSelected([]);
  setBrief(empty);
  setError('');
  setMode('activity');
  setProductionOpen(false);
  setBriefDrawer(null);
  history.replaceState(null, '', location.pathname + '?new=1');
 }
 function updatePinnedProjects(update:(current:string[])=>string[]){
  setPinnedProjectIds(current=>{const next=update(current);try{localStorage.setItem(`maxsocial:pinned-projects:${w}`,JSON.stringify(next));}catch{return next;}return next;});
 }
 function togglePinnedProject(projectId:string){
  updatePinnedProjects(current=>current.includes(projectId)?current.filter(id=>id!==projectId):[projectId,...current]);
 }
 async function changeProjectArchive(project:ProjectListItem,archived:boolean){
  await act(async()=>{
   const updated = archived
    ? await archiveContentProject(w,project.id,'Archived from the creator project list.')
    : await restoreContentProject(w,project.id);
   const rows = records.current.map(row => row.id === updated.id ? { ...row, ...updated } : row);
   records.current = rows;
   setProjects(rows);
   if (!archived) {
    const destination = projectGroup(updated);
    setGroups(current => ({ ...current, [destination]: true }));
   }
   if (archived) updatePinnedProjects(current => current.filter(id => id !== project.id));
   if (currentId === project.id) {
    const next = archived ? rows.find(row => row.status !== 'archived') : updated;
    if (next) await open(w, next.id); else startNew();
   }
  });
 }
 async function saveProjectRename(project:ProjectListItem,nextTitle:string){
  const updated = await renameContentProject(w,project.id,nextTitle);
  const rows = records.current.map(row => row.id === updated.id ? { ...row, ...updated } : row);
  records.current = rows;
  setProjects(rows);
  setContext(current => current?.project.id === updated.id ? { ...current, project: { ...current.project, title: updated.title } } : current);
  setLegacy(current => current?.id === updated.id ? { ...current, title: updated.title } : current);
  setWorkspaceView(current => current ? {
   ...current,
   project: current.project.id === updated.id ? { ...current.project, name: updated.title } : current.project,
   contents: current.contents.map(content => content.id === updated.id ? { ...content, name: updated.title } : content)
  } : current);
  setRenamingProject(null);
 }
 const inReview = mode === 'review';
 const listVisible = inReview ? reviewListOpen : listOpen;
 return <div className="cw-project ms-creator-workspace cw-project--conversation"
   data-list={listVisible ? 'expanded' : 'collapsed'} data-inspector={inReview || Boolean(context?.referenceExtraction) || (!context&&!legacy) ? 'hidden' : inspector ? 'expanded' : 'collapsed'}>
  <header className="cw-project-toolbar">
   <div className="cw-project-list-tools">
    <Button size="icon" variant="secondary" aria-expanded={listVisible} aria-controls="cw-project-list"
      aria-label={listVisible ? tr('折叠创作列表','Collapse creation list') : tr('展开创作列表','Expand creation list')}
      title={listVisible ? tr('折叠创作列表','Collapse creation list') : tr('展开创作列表','Expand creation list')}
      onClick={() => (inReview ? setReviewListOpen : setListOpen)(value => !value)}><span className="cw-project-glyph" data-icon="list" aria-hidden="true" /></Button>
    {listVisible && <span>{tr('创作列表','Creation list')}</span>}
    <Button className="cw-project-new" size="icon" variant="ghost" disabled={busy || !w}
      aria-label={tr('多期拆解','Multi-episode split')} title={tr('多期拆解与往期查重','Multi-episode series plan & dedup')} onClick={() => setSeriesDrawerOpen(true)}>
      <Layers size={15} aria-hidden="true" />
    </Button>
    <Button className="cw-project-new" size="icon" variant="ghost" disabled={busy || !w}
      aria-label={tr('新建创作','New creation')} title={tr('新建创作','New creation')} onClick={startNew}>
      <span className="cw-project-glyph" data-icon="plus" aria-hidden="true" />
    </Button>
   </div>
   <div className="cw-project-current">
    <span className="cw-project-glyph" data-icon="folder" aria-hidden="true" />
    <div><h1 title={title}>{title}</h1>{workspaceView&&workspaceView.contents.length>1&&contentTitle!==title?<small title={contentTitle??undefined}>{contentTitle}</small>:null}</div>
    {currentId ? (
      <Button
        className="cw-project-copy-id"
        size="icon"
        variant="ghost"
        data-copied={copiedProjectId === currentId ? 'true' : undefined}
        aria-label={copiedProjectId === currentId ? tr('已复制作品 ID', 'Project ID copied') : tr('复制作品 ID', 'Copy project ID')}
        title={copiedProjectId === currentId ? tr('已复制作品 ID', 'Project ID copied') : tr(`复制作品 ID：${currentId}`, `Copy project ID: ${currentId}`)}
        onClick={() => copyProjectId(currentId)}
      >
        {copiedProjectId === currentId ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </Button>
    ) : null}
    {workspaceView&&workspaceView.contents.length>1?<select className="cw-project-content-switcher" aria-label={tr('选择项目内作品','Choose content in project')} value={workspaceContent?.id??''}
      onChange={event=>void act(async()=>{await open(w,event.target.value);setMode('activity');setProductionOpen(false);})}>
      {workspaceView.contents.map(content=><option key={content.id} value={content.id}>{content.name}</option>)}
    </select>:null}
    {context && !inspector && !inReview && !context.referenceExtraction && <div className="cw-project-toolbar-actions">
      <Button size="sm" variant="ghost" aria-expanded={false} aria-controls="cw-project-operations"
        onClick={() => setInspector(true)}>
        <FolderOpen aria-hidden="true" />{tr('进度与文件','Progress & files')}
      </Button>
    </div>}
   </div>
  </header>

  <aside id="cw-project-list" className="cw-project-list" hidden={!listVisible} aria-label={tr('创作列表','Creation list')}>
   <input className="ms-input cw-project-search" type="search" aria-label={tr('搜索项目','Search projects')}
    placeholder={tr('搜索项目','Search projects')} value={search} onChange={event => {
      const query = event.target.value;
      setSearch(query);
      if (query.trim()) setGroups({ ongoing: true, ready: true, publishing: true, published: true, archived: true });
      else setGroups({ ongoing: true, ready: true, publishing: false, published: false, archived: false });
    }} />
   <div className="cw-project-group-stack">
    {projectGroups.map(([group, cn, en]) => {
     const rows = sortProjectListRows(matches.filter(project => projectGroup(project) === group),pinnedProjectIds,group);
     const expanded = groups[group];
     return <section className="cw-project-group" key={group} data-group={group}>
      <h2><button type="button" className="cw-project-group-heading" aria-expanded={expanded}
        aria-controls={'cw-project-group-' + group}
        onClick={() => setGroups(current => ({ ...current, [group]: !current[group] }))}>
        <span className="cw-project-glyph" data-icon={expanded ? 'group-open' : 'group-closed'} aria-hidden="true" />
        <span>{tr(cn,en)}</span><span className="cw-project-count">{rows.length}</span>
      </button></h2>
      <div className="cw-project-group-rows" id={'cw-project-group-' + group} hidden={!expanded}>
       {rows.map(project => <ProjectListRow key={project.id} project={project} locale={locale} busy={busy}
        current={currentId===project.id} pinned={pinnedProjectIds.includes(project.id)} archived={group==='archived'}
        onOpen={()=>void act(async()=>{await open(w,project.id);setProductionOpen(false);setMode('activity');if(window.matchMedia('(max-width:900px)').matches)setListOpen(false);})}
        onRename={()=>setRenamingProject(project)}
        onPin={()=>togglePinnedProject(project.id)} onArchive={()=>void changeProjectArchive(project,true)}
        onRestore={()=>void changeProjectArchive(project,false)}
        labels={{pin:tr('置顶','Pin'),unpin:tr('取消置顶','Unpin'),archive:tr('归档','Archive'),restore:tr('恢复','Restore'),confirm:tr('确认','Confirm'),cancel:tr('取消','Cancel')}}/>)}
       {!rows.length && <p className="cw-project-group-empty">{tr('暂无项目','No projects')}</p>}
      </div>
     </section>;
    })}
   </div>
  </aside>

  <section className="cw-project-center" aria-label={title}>
   <div className={'cw-project-content' + (legacy || mode === 'activity' ? ' cw-project-content--conversation' : '')}>
    {error && <p role="alert">{error}</p>}
    {revising && currentWork && <section className="cw-work-revision" role="status" aria-label={tr('修改中','Revising')}>
     <div>
      <strong>{tr(`修改中 · 基于定稿 v${currentWork.finalizedVersion ?? 1}`, `Revising · from final v${currentWork.finalizedVersion ?? 1}`)}</strong>
      <p>{tr('发布中心要求修改成片：','Publishing requested changes: ')}{currentWork.revisionRequestNote}</p>
      <small>{tr('已发布的平台保留原回执；新成片通过后自动成为新定稿，未发布的平台可切换到新版本。','Published platforms keep their receipts; approving a new video finalizes the next version.')}</small>
     </div>
     <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => {
      await apiRequest(`/workspaces/${w}/content-projects/${currentWork.id}/revision-requests/withdraw`, { method: 'POST', body: {} });
      await load(w);
     })}>{tr('撤回修改请求','Withdraw request')}</Button>
    </section>}
 {legacy && <section className="cw-conversation" aria-label={tr('历史项目','Historical project')}>
  <div className="cw-conversation-feed">
   <article className="cw-conversation-turn">
    <header className="cw-conversation-meta">
     <strong>{tr('历史简报','Historical Brief')}</strong>
     <time dateTime={legacy.updatedAt}>{new Date(legacy.updatedAt).toLocaleString(locale)}</time>
    </header>
    <MarkdownMessage>{legacy.brief ?? tr('暂无历史简报。','No historical Brief.')}</MarkdownMessage>
   </article>
   <details className="cw-project-history">
    <summary><span>{tr('历史文件','Historical files')}</span>
     <small>{tr(`${legacy.assets.length} 个文件`, `${legacy.assets.length} files`)}</small>
    </summary>
    <div className="cw-project-history-body">
     {legacy.assets.map(asset => <p className="cw-project-history-entry" key={asset.id}>{asset.filename}</p>)}
     {!legacy.assets.length && <p>{tr('暂无历史文件。','No historical files yet.')}</p>}
    </div>
   </details>
  </div>
  <div className="cw-conversation-composer cw-project-readonly">
   <p>{tr('历史项目 · 只读','Historical project · Read only')}</p>
  </div>
  <p className="cw-conversation-caption">{tr('可查看原始简报和历史文件。','Original Brief and historical files are available to view.')}</p>
 </section>}

 {mode === 'activity' && context?.referenceExtraction && <GlobalReferenceEntry/>}
 {mode === 'activity' && context && !context.referenceExtraction && <ProjectConversation key={context.project.id} workspaceId={w}
   projectId={context.project.id} onMixedProductionChange={refreshProject} onApplied={() => open(w, context.project.id).then(() => undefined)}
   onOpenProduction={() => { void refresh().then(() => setProductionOpen(true)).catch((cause) => setError((cause as Error).message)); }}
   planOpen={planProjectId === context.project.id} onClosePlan={() => setPlanProjectId(null)}
   checklistOpen={checklistProjectId === context.project.id}
   onChecklistOpenChange={(open) => setChecklistProjectId(open ? context.project.id : null)}
   showChecklistNextStep={false}
   requiresNarration={context.project.headRevision.brief.format === 'video'}
   briefRevisions={context.project.revisions} briefGeneration={context.project.generation}
   githubSelectionPending={githubSelectionPending}
   onSelectGitHubSources={() => { setChecklistProjectId(null); setMode('sources'); }}
   githubSourceUrls={(rankedRepositories.length ? rankedRepositories : projectSources)
    .flatMap(({ snapshot }) => snapshot.url ? [snapshot.url] : [])}
   workflowRecordId={outputRecord?.projectId===context.project.id ? outputRecord.id : null}
   onWorkflowRecordChange={(id) => setOutputRecord(id ? {projectId:context.project.id,id} : null)}
   onChecklistOutput={updateChecklistOutput}
   onStageSummaryChange={updateStageSummary}
   projectAudioFiles={context.files
    .filter((file) => ['library_upload', 'library_shared'].includes(file.role)
      && file.version.id === file.headVersionId
      && file.version.contentType.startsWith('audio/')
      && (file.version.provenance as { kind?: string } | null)?.kind !== 'narration_audition')
    .map((file) => ({ versionId: file.version.id, filename: file.version.filename }))}
   onOpenBriefRevision={openBriefRevision}
   nextStep={graphicConfirmed ? <section className="cw-project-next-step" aria-label={tr('图文制作','Graphic production')}>
    <header><div>
      <h2>{graphicTask?.status === 'completed' ? tr('图文待审','Ready to review') : graphicFailure ? tr('图文制作未完成','Production did not finish') :
        graphicPendingMaterials.length ? tr('等待原始素材','Waiting for source material') : tr('正在制作图文','Preparing the post')}</h2>
      <p>{graphicTask?.status === 'completed' ? tr(`${graphic?.pages.length} 张成品图与配文`, `${graphic?.pages.length} images and caption`) + (graphicFallback ? tr(' · 插图生成失败，已使用纯排版', ' · Typeset without the unavailable illustration') : '') :
        graphicPendingMaterials.length ? graphicPendingMaterials.join(' · ') :
        graphicTask?.events.find(event => /排版|Atomflow|素材|图文/.test(event.message))?.message ??
        (graphicFailure ? tr('请在对话中让 AI 重试。','Ask AI to retry in the conversation.') : tr('正在准备素材与排版。','Preparing visuals and layout.'))}</p>
    </div>{graphicTask?.status !== 'completed' && (graphicPendingMaterials.length > 0 ?
        <Button size="sm" onClick={() => setFilesProjectId(context.project.id)}>{tr('上传项目文件','Upload project file')}</Button> :
      graphicFailure && !graphic?.pages.some(page => page.visual.kind === 'generate' && !page.visual.optional) && <Button size="sm" disabled={busy} onClick={() => void act(async () => {
        await apiRequest(`/workspaces/${w}/agent-tasks/${graphicTask.id}/retry`, { method: 'POST',
          body: { mode: 'restart', reason: '按已确认方案重新排版图文' } });
        await refresh();
      })}>{tr('重试制作','Retry production')}</Button>)}</header>
    {graphicTask?.status === 'completed'&&<CreatorFilesPanel embedded context={context} onRefresh={refresh}/>}
   </section> : !released && (!confirmed || produced) && context.project.headRevision.skillSelection?.recipeId !== 'mixed-source-video' && (confirmed&&produced&&!reviewed ? <CreatorFilesPanel embedded context={context} onRefresh={refresh}/> : <section className="cw-project-next-step" aria-label={tr('下一步','Next step')}>
    <header>
     <div>
      <h2>{!confirmed?tr('确认创作简报','Confirm the creative brief'):finalized?tr(`已定稿 v${currentWork?.finalizedVersion ?? 1} · 创作完成`,`Finalized v${currentWork?.finalizedVersion ?? 1} · creation complete`):tr('通过成片即可定稿','Approve the video to finalize')}</h2>
      <p>{!confirmed?tr(`${sourceCount} 条来源 · 简报 v${context.project.headRevision.ordinal}`, `${sourceCount} sources · Brief v${context.project.headRevision.ordinal}`):releaseTargets.length?tr(`发布：${currentWork?.release?.published ?? 0}/${currentWork?.release?.required ?? releaseTargets.length} 个平台已发布`, `Release: ${currentWork?.release?.published ?? 0}/${currentWork?.release?.required ?? releaseTargets.length} platforms published`):tr('平台文案与发布在发布中心完成','Platform copy and publishing happen in the publishing center')}</p>
     </div>
     <Button size="sm" variant={finalized ? 'primary' : 'secondary'}
      onClick={() => !confirmed?setBriefDrawer({projectId:context.project.id}):currentId&&window.location.assign(`/publishing?workId=${encodeURIComponent(currentId)}`)}>
      {!confirmed?tr('查看简报','View brief'):tr('去发布','Publish')}
     </Button>
    </header>
   </section>)}/>}
 {!legacy&&!context&&mode==='activity'?<NewProjectConversation workspaceId={w} disabled={busy||!w||creationPanel!==null} preset={brief.creationPreset} remotionTemplate={remotionTemplate??undefined}
  creationTemplateSlug={creationTemplateSlug??undefined}
  initialPrompt={initialPrompt??undefined}
  autoSend={autoSendPrompt}
  autoSendKey={autoSendIntent??undefined}
  onCreationTemplateChange={slug=>{
   setCreationTemplateSlug(slug??null);
   if(slug){
    setRemotionTemplate(null);
    setBrief(current=>({...current,creationPreset:undefined,format:'video'}));
   }
  }}
  inspirations={sources.filter(source=>!selected.includes(source.id))}
  onInspirationSelect={id=>setSelected(current=>current.includes(id)?current:[...current,id])}
  onTemplateChange={template=>{
   const preset=typeof template==='string'?template:undefined;
   setRemotionTemplate(template&&typeof template!=='string'?template:null);
   if(template)setCreationTemplateSlug(null);
   setBrief(current=>({...current,creationPreset:preset,format:preset?creationPresets[preset].format:'video'}));
  }}
  onCreate={async(content,attachments)=>{
   setError('');
   const runtimeSkill=readRuntimeSkillMention(content);
   const selectedSources=selected.map(id=>sources.find(source=>source.id===id)).filter((source):source is InspirationItemRecord=>Boolean(source));
   const request=runtimeSkill?.prompt||content;
   const draft:Brief={...brief,topic:brief.topic||request.slice(0,200),objective:brief.objective||request.slice(0,4000),
    ...(runtimeSkill?{format:'video'}:{})};
   const mixed = !runtimeSkill && !attachments.length && !selected.length && !remotionTemplate &&
    !brief.creationPreset && isInteractiveShowcase(content);
   const body={...(mixed ? { mixedSourcePrompt: content } : {}),sources:selectedSources.map(source=>({kind:'inspiration' as const,inspirationItemId:source.id,expectedUpdatedAt:source.updatedAt})),briefDraft:draft,
    ...(!runtimeSkill&&remotionTemplate?{remotionTemplate:{id:remotionTemplate.id,version:remotionTemplate.version}}:{}),
    ...(!runtimeSkill&&creationTemplateSlug?{creationTemplateSlug}:{}),
    projectName:selectedSources.length?buildInspirationProjectName(selectedSources,locale):projectNameFromPrompt(content,zh),startConversation:false};
   const result=await creatorCommand<{projectId:string}>(`/workspaces/${w}/content-project-intakes`,body,key('intake-chat',body),20000);
   if (mixed) { await open(w,result.projectId); await load(w); setMode('activity'); return; }
   const uploaded=await Promise.all(attachments.map(item=>item.content!==undefined
    ?createAgentTextAttachment({workspaceId:w,filename:item.filename,contentType:'text/plain',content:item.content})
    :item.videoFile?createAgentVideoAttachment({workspaceId:w,filename:item.filename,contentType:item.contentType,file:item.videoFile})
    :createAgentFileAttachment({workspaceId:w,filename:item.filename,contentType:item.contentType,contentBase64:item.contentBase64??''})));
   const clientMessageId=crypto.randomUUID();
   const messageBody={content,respond:true,clientMessageId,...(uploaded.length?{attachmentIds:uploaded.map(item=>item.id)}:{})};
   try{
    await creatorCommand(creatorBase(w,result.projectId)+'/messages',messageBody,clientMessageId);
   }catch(caught){
    if(!(caught as Error).message.includes('No connected Runtime'))throw caught;
    const fallbackMessageId=crypto.randomUUID();
    await creatorCommand(creatorBase(w,result.projectId)+'/messages',{...messageBody,respond:false,clientMessageId:fallbackMessageId},fallbackMessageId);
   }
   await open(w,result.projectId);await load(w);setMode('activity');
  }} context={<div className="cw-new-conversation-context">

   <Button size="sm" variant="secondary" className="cw-intake-control" data-selected={selected.length>0||undefined}
    disabled={busy} aria-haspopup="dialog" aria-expanded={creationPanel==='inspiration'}
    aria-label={selected.length?tr(`关联灵感，已选 ${selected.length} 条`,`Link inspiration, ${selected.length} selected`):tr('关联灵感','Link inspiration')}
    onClick={event=>openCreationPanel('inspiration',event.currentTarget)}>
    <Lightbulb aria-hidden="true"/>{tr('灵感','Inspiration')}{selected.length>0&&<span className="cw-intake-count">{selected.length}</span>}
   </Button>
   <Button size="sm" variant="secondary" className="cw-intake-control" disabled={busy}
    aria-haspopup="dialog" aria-expanded={creationPanel==='brief'} aria-label={tr('编辑简报','Edit brief')}
    onClick={event=>openCreationPanel('brief',event.currentTarget)}>
    <ClipboardList aria-hidden="true"/>{tr('简报','Brief')}
   </Button>
  </div>}/>:null}
 {mode==='sources' && context && <section className="cw-library cw-project-sources" aria-label={tr('项目来源','Project sources')}>
  <header className="cw-library-heading">
   <div><h2>{tr('项目来源','Project sources')}</h2>
    <p>{tr(`已保存 ${projectSources.length} 条来源`,`${projectSources.length} saved sources`)}</p>
   </div>
   <div className="cw-library-actions">
    {requiresGitHubRoundupSources(context.project.headRevision.brief) && <GitHubProjectSources key={context.project.headRevisionId}
      project={context.project} repositories={rankedRepositories.map(source => source.snapshot)} zh={zh} onSaved={refresh}/>}
    <Button size="sm" variant="ghost" onClick={()=>setMode('activity')}>{tr('返回对话','Back to conversation')}</Button>
   </div>
  </header>
  <ProjectSourceList sources={projectSources}/>
 </section>}
 {mode==='review'&&context?<section className="cw-project-review-workspace"><CreatorFilesPanel key={context.project.id+'-files'} context={context} onRefresh={refresh} onBack={() => { setReviewListOpen(false); setMode('activity'); }}/></section>:null}
   </div>
  </section>

  {!legacy&&!context&&creationPanel==='inspiration'&&<CreationContextDrawer key="inspiration" kind="inspiration"
   sources={sources} selected={selected} onClose={closeCreationPanel}
   onApply={value=>{setSelected(value);closeCreationPanel();}}/>}
  {!legacy&&!context&&creationPanel==='brief'&&<CreationContextDrawer key="brief" kind="brief"
   brief={brief} onClose={closeCreationPanel} onApply={value=>{setBrief(value);closeCreationPanel();}}/>}

  {w && <SeriesPlanDrawer
    workspaceId={w}
    isOpen={seriesDrawerOpen}
    onClose={() => setSeriesDrawerOpen(false)}
    onCreated={async (firstProjectId) => {
      await load(firstProjectId);
      setMode('activity');
    }}
  />}
  {context && briefDrawer?.projectId === context.project.id && <ProjectBriefDrawer
    key={context.project.id}
    revisions={context.project.revisions.length ? context.project.revisions : [context.project.headRevision]}
    selectedRevisionId={briefDrawer.revisionId ?? context.project.headRevisionId}
    headRevisionId={context.project.headRevisionId}
    confirmedRevisionId={context.project.confirmedRevisionId}
    sourceSnapshots={context.project.sourceSnapshots}
    filesCount={new Set(context.files.map((file) => file.fileId)).size}
    narrationVoiceName={context.project.stageMetadata?.narrationVoice?.name ?? null}
    onSelectRevision={(revisionId) => setBriefDrawer({ projectId: context.project.id, revisionId })}
    onClose={() => setBriefDrawer(null)}
    onDiscuss={() => {
      setBriefDrawer(null);
      setMode('activity');
      requestAnimationFrame(() => document.getElementById(projectConversationInputId)?.focus());
    }}
    onHistory={() => { setBriefDrawer(null); setProjectDetails({projectId:context.project.id}); }}
    onSave={async updatedBrief => {
      const p=context.project;
      const body={expectedGeneration:p.generation,baseRevisionId:p.headRevisionId,brief:updatedBrief,sourceIds:p.headRevision.sourceIds,reason:'用户微调创作简报'};
      await creatorCommand(creatorBase(w,p.id)+'/revisions',body,key('save',body));
      await open(w,p.id);
    }}
    onConfirm={async () => {
      const p=context.project;
      const body={expectedGeneration:p.generation,expectedDigest:p.headRevision.contentDigest,reason:'用户核对并确认当前简报'};
      await creatorCommand(creatorBase(w,p.id)+`/revisions/${p.headRevisionId}/confirm`,body,key('confirm',body));
      await open(w,p.id);
    }}
  />}

  {context && <Drawer isOpen={filesProjectId === context.project.id} onClose={() => setFilesProjectId(null)}
    title={tr('项目文件','Project files')} className="cw-project-source-drawer">
    <ProjectLibrary key={context.project.id + '-library'} workspaceId={w} projectId={context.project.id}
      onChange={refresh} onOpenConversation={() => { setFilesProjectId(null); setMode('activity'); }} />
  </Drawer>}

  {!inReview && !context?.referenceExtraction && (context||legacy)&&<aside className="cw-project-inspector" aria-label={tr('项目操作','Project operations')}>
   <header className="cw-project-operations-header">
    {inspector && <strong>{tr('项目操作','Project operations')}</strong>}
    <Button size="icon" variant="secondary" aria-expanded={inspector} aria-controls="cw-project-operations"
      aria-label={inspector ? tr('收起操作面板','Collapse operations') : tr('展开操作面板','Expand operations')}
      title={inspector ? tr('收起操作面板','Collapse operations') : tr('展开操作面板','Expand operations')}
      onClick={() => setInspector(value => !value)}><span className="cw-project-glyph" data-icon="operations" aria-hidden="true" /></Button>
   </header>
   {!inspector && (legacy
    ? <p className="cw-project-progress-rail" title={tr('历史项目暂无阶段进度','Stage progress unavailable for historical projects')}>
       <span aria-hidden="true">–</span><span className="ms-sr-only">{tr('历史项目暂无阶段进度','Stage progress unavailable for historical projects')}</span>
      </p>
    : <ul className="cw-project-progress-rail" aria-label={tr('创作进度','Project progress')}>
       {workflowSteps.map(step => <li key={step.label} data-done={step.done} title={step.label}
        aria-current={step === currentStep ? 'step' : undefined}>
        <span className="cw-project-step-dot" aria-hidden="true" />
        <span className="ms-sr-only">{step.label} · {step.detail}</span>
       </li>)}
      </ul>)}
   <div id="cw-project-operations" className="cw-project-operations" hidden={!inspector}>
    {!context && <Badge>{legacy ? tr('历史项目 · 只读','Historical project · Read only') : tr('新建草稿','New draft')}</Badge>}
    {!legacy && <>
     <div className="cw-project-progress-label">
      <span>{tr('创作进度','Project progress')}</span>
      <strong>{completedSteps} / {workflowSteps.length}</strong>
     </div>
     <progress value={completedSteps} max={workflowSteps.length} aria-label={tr('创作进度','Project progress')} />
     <div className="cw-project-steps">
      {workflowSteps.map(step => <button key={step.key} type="button" data-done={step.done}
       disabled={!step.visible} aria-current={step === currentStep ? 'step' : undefined} onClick={step.action}>
       <span className="cw-project-step-dot" aria-hidden="true">
        {step.done ? <Check size={10} strokeWidth={3} aria-hidden="true" /> : null}
       </span>
       <span><strong>{step.label}</strong><small>{step.done ? tr('已完成','Complete')
        : step === currentStep ? tr('当前阶段','Current stage') : tr('未到达','Upcoming')}</small></span>
      </button>)}
     </div>
     <section className="cw-project-channel-status" aria-label={tr('沉淀与文件','Saved outputs & files')}>
      <h2>{tr('沉淀与文件','Saved outputs & files')}</h2>
      {context && <button type="button" onClick={() => openBriefRevision((confirmedBrief ?? context.project.headRevision).id)}>
       <span><strong>{tr('创作简报','Creation brief')}</strong><small>{confirmedBrief
        ? tr(`版本 ${confirmedBrief.ordinal} · 已确认`, `Version ${confirmedBrief.ordinal} · Confirmed`)
        : tr(`草稿 v${context.project.headRevision.ordinal}`, `Draft v${context.project.headRevision.ordinal}`)}</small></span>
      </button>}
      {context && <button type="button" onClick={() => { setChecklistProjectId(null); setFilesProjectId(context.project.id); }}>
       <span><strong>{tr('项目文件','Project files')}</strong><small>{context.files.length
        ? tr(`${new Set(context.files.map((file) => file.fileId)).size} 个文件 · 素材与成片`, `${new Set(context.files.map((file) => file.fileId)).size} files · media & outputs`)
        : tr('素材、成片与工程文件', 'Media, videos & project files')}</small></span>
      </button>}
      {context && (context.tasks.length > 0 || productionReached) && <button type="button" onClick={() => setProductionOpen(true)}>
       <span><strong>{tr('生产任务','Production tasks')}</strong><small>{context.tasks.length
        ? tr(`${context.tasks.length} 条制作记录`, `${context.tasks.length} production runs`)
        : tr('查看任务详情', 'View task details')}</small></span>
      </button>}
      {checklistOutputId && context && <button type="button" onClick={() => {
       setMode('activity');
       setOutputRecord({projectId:context.project.id,id:checklistOutputId});
      }}><span><strong>{tr('历史制作清单','Historical checklist')}</strong><small>{tr('旧版只读记录','Read-only legacy record')}</small></span></button>}
      {currentId && (finalized || releaseTargets.length > 0 || publishedChannels.length > 0) && <div className="cw-work-release-overview" aria-label={tr('发布概况','Release overview')}>
       <button type="button" onClick={()=>window.location.assign(`/publishing?workId=${encodeURIComponent(currentId)}`)}>
        <span><strong>{tr('发布概况','Release overview')}</strong><small>{releaseTargets.length
         ? tr(`${currentWork?.release?.published ?? 0}/${currentWork?.release?.required ?? 0} 已发布 · 在发布中心管理`, `${currentWork?.release?.published ?? 0}/${currentWork?.release?.required ?? 0} published · manage in publishing`)
         : tr('尚未添加平台 · 去发布中心添加', 'No platforms yet · add in publishing')}</small></span>
       </button>
       {releaseTargets.length > 0 && <ul>
        {releaseTargets.map(target => <li key={target.platform}>
         <a href={`/publishing?workId=${encodeURIComponent(currentId)}&channel=${encodeURIComponent(target.platform)}`}>
          <span>{target.platform}</span>
          <span className="cw-work-target-state" data-state={target.state}>{releaseTargetLabel(target.state, tr)}</span>
         </a>
        </li>)}
       </ul>}
      </div>}
     </section>
     {workspaceView&&workspaceView.contents.length>1?<section className="cw-project-content-list" aria-label={tr('项目内作品','Project contents')}>
      <h2>{tr(`项目内作品 · ${workspaceView.contents.length}`, `Project contents · ${workspaceView.contents.length}`)}</h2>
      {workspaceView.contents.map(content=><button type="button" key={content.id} aria-current={content.id===workspaceContent?.id?'true':undefined}
       onClick={()=>void act(async()=>{await open(w,content.id);setMode('activity');setProductionOpen(false);})}>
       <strong>{content.name}</strong><small>{content.phase}</small>
      </button>)}
     </section>:null}
    </>}
    {context && mode !== 'activity' && <div className="cw-project-operations-actions">
     <Button size="sm" variant="ghost" onClick={() => setMode('activity')}>{tr('返回项目对话','Project conversation')}</Button>
    </div>}
   </div>
  </aside>}
  {context && <Drawer title={detailRevision
   ? tr(`简报版本 ${detailRevision.ordinal}`, `Brief version ${detailRevision.ordinal}`)
   : tr('项目详情','Project details')} isOpen={detailsOpen} onClose={() => setProjectDetails(null)}>
   {detailsOpen && <div className="cw-project-history-body">
    {detailRevision ? <>
     <div className="ms-row-actions">
      <Badge tone={detailRevision.confirmedAt ? 'success' : 'neutral'}>{detailRevision.confirmedAt ? tr('已确认','Confirmed') : tr('未确认','Not confirmed')}</Badge>
      {detailRevision.confirmedAt && <time dateTime={detailRevision.confirmedAt}>{new Date(detailRevision.confirmedAt).toLocaleString(locale)}</time>}
     </div>
     {([
      ['topic','创作主题','Topic'], ['objective','创作目标','Objective'], ['audience','目标受众','Audience'],
      ['coreArgument','核心观点','Core argument'], ['angle','内容角度','Angle'], ['outline','内容结构','Outline'],
      ['successSignal','成功标准','Success signal'], ['constraints','制作约束','Constraints'], ['resourceNeeds','生产资源','Resources'],
      ['openQuestions','待确认事项','Open questions'], ['format','表现形式','Format'], ['language','内容语言','Content language'],
      ['platforms','目标平台','Target platforms'],
     ] as const).map(([field,cn,en])=>{
      const value=detailRevision.brief[field];
      const content=Array.isArray(value)?value.join('\n'):value;
      return content?.trim() ? <section key={field}><h3>{tr(cn,en)}</h3><p className="cw-draft-review-note">{content}</p></section> : null;
     })}
     <Button size="sm" variant="ghost" onClick={() => setProjectDetails({projectId:context.project.id})}>{tr('查看全部项目记录','View all project records')}</Button>
    </> : <>
     <div className="ms-row-actions">
      <Button size="sm" onClick={() => {setProjectDetails(null);setBriefDrawer({projectId:context.project.id});}}>{tr('查看简报','View brief')}</Button>
      <Button size="sm" onClick={() => {setProjectDetails(null);setMode('sources');}}>{tr('项目来源','Project sources')}</Button>
      <Button size="sm" onClick={() => {setProjectDetails(null);setFilesProjectId(context.project.id);}}>{tr('项目文件','Project files')}</Button>
      <Button size="sm" variant="ghost" onClick={() => {setProjectDetails(null);setMode('activity');setPlanProjectId(context.project.id);}}>{tr('查看制作计划','View production plan')}</Button>
     </div>
     {workspaceContent?.blockers.length ? <details className="cw-project-blockers">
      <summary>{tr('项目待处理事项','Project issues')}</summary>
      {workspaceContent.blockers.map(blocker=><p key={`${blocker.code}-${blocker.field??''}`}>{blocker.message}</p>)}
     </details> : null}
     <h3>{tr('简报版本','Brief versions')}</h3>
     {context.project.revisions.map(revision => <div className="ms-row-actions" key={revision.id}>
      <Button size="sm" variant="ghost" onClick={() => setProjectDetails({projectId:context.project.id,revisionId:revision.id})}>
       {tr(`查看版本 ${revision.ordinal}`, `View version ${revision.ordinal}`)}
      </Button>
      <span>{revision.confirmedAt ? new Date(revision.confirmedAt).toLocaleString(locale) : tr('未确认','Not confirmed')}</span>
     </div>)}
     <h3>{tr('执行记录','Execution history')}</h3>
     {!context.tasks.length && <p>{tr('暂无执行记录。','No execution records yet.')}</p>}
     {context.tasks.map(task => <article className="cw-project-history-entry" key={task.id}>
      <header><strong>{task.kind}</strong><Badge>{task.status}</Badge></header>
      <small>{tr(`${task.runs.length} 次执行`, `${task.runs.length} runs`)} · {task.id}</small>
      {task.events.slice(0,4).map(event => <p key={event.id}>{event.message}</p>)}
     </article>)}
    </>}
   </div>}
  </Drawer>}
  {context && <Drawer title={tr('生产任务','Production tasks')} isOpen={productionOpen} onClose={() => setProductionOpen(false)}>
   <CreatorProduction key={context.project.id} context={context} onRefresh={refresh} />
  </Drawer>}
  {renamingProject && <ProjectRenameDialog key={renamingProject.id} project={renamingProject} zh={zh}
   onClose={() => setRenamingProject(null)} onSave={nextTitle => saveProjectRename(renamingProject, nextTitle)} />}
 </div>;
}

function ProjectRenameDialog({ project, zh, onClose, onSave }: {
 project: ProjectListItem;
 zh: boolean;
 onClose: () => void;
 onSave: (title: string) => Promise<void>;
}) {
 const dialogRef = useRef<HTMLDialogElement>(null);
 const [draft, setDraft] = useState(project.title);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 useEffect(() => {
  const element = dialogRef.current;
  if (element && !element.open) element.showModal();
  const input = element?.querySelector('input');
  input?.focus();
  input?.select();
 }, []);
 const text = draft.trim();
 async function submit(event: FormEvent) {
  event.preventDefault();
  if (saving || !text) return;
  if (text === project.title.trim()) {
   onClose();
   return;
  }
  setSaving(true);
  setError('');
  try {
   await onSave(text);
  } catch (cause) {
   setError((cause as Error).message);
   setSaving(false);
  }
 }
 return <dialog ref={dialogRef} className="cw-asset-dialog cw-project-rename-dialog"
  aria-label={zh ? '重命名项目' : 'Rename project'} onClose={onClose}
  onClick={event => { if (event.target === event.currentTarget && !saving) event.currentTarget.close(); }}>
  <form className="cw-asset-dialog-content cw-project-rename-form" onSubmit={submit}>
   <header>
    <h2>{zh ? '重命名项目' : 'Rename project'}</h2>
   </header>
   <div className="cw-project-rename-body">
    <Input label={zh ? '项目名称' : 'Project name'} name="project-rename-title" value={draft} maxLength={160}
     disabled={saving} error={error || undefined} onChange={event => setDraft(event.target.value)} />
   </div>
   <footer className="ms-row-actions">
    <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onClose}>{zh ? '取消' : 'Cancel'}</Button>
    <Button type="submit" size="sm" variant="primary" disabled={saving || !text}>{zh ? '保存' : 'Save'}</Button>
   </footer>
  </form>
 </dialog>;
}

type ProjectListRowProps={
 project:ProjectListItem;
 locale:string;
 busy:boolean;
 current:boolean;
 pinned:boolean;
 archived:boolean;
 onOpen:()=>void;
 onRename:()=>void;
 onPin:()=>void;
 onArchive:()=>void;
 onRestore:()=>void;
 labels:{pin:string;unpin:string;archive:string;restore:string;confirm:string;cancel:string};
};

type ProjectMarqueeStyle=CSSProperties&{
 '--cw-project-marquee-distance'?:string;
 '--cw-project-marquee-duration'?:string;
};

function ProjectListRow({project,locale,busy,current,pinned,archived,onOpen,onRename,onPin,onArchive,onRestore,labels}:ProjectListRowProps){
 const timestamp = projectListTimestamp(project, archived);
 const viewportRef=useRef<HTMLSpanElement>(null);
 const titleRef=useRef<HTMLSpanElement>(null);
 const timerRef=useRef<ReturnType<typeof setTimeout>|null>(null);
 const[marquee,setMarquee]=useState<{distance:number;duration:number}|null>(null);
 const[pendingAction,setPendingAction]=useState<'archive'|'pin'|'restore'|null>(null);
 const stopMarquee=()=>{if(timerRef.current)clearTimeout(timerRef.current);timerRef.current=null;setMarquee(null);};
 useEffect(()=>stopMarquee,[]);
 useEffect(()=>{setPendingAction(null);},[project.id,archived,pinned]);
 const confirmPendingAction=()=>{
  const action=pendingAction;
  setPendingAction(null);
  if(action==='archive')onArchive();
  else if(action==='pin')onPin();
  else if(action==='restore')onRestore();
 };
 const pendingLabel=pendingAction==='archive'?labels.archive:pendingAction==='restore'?labels.restore:pendingAction==='pin'?(pinned?labels.unpin:labels.pin):'';
 const startMarquee=()=>{
  stopMarquee();
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  timerRef.current=setTimeout(()=>{
   const viewport=viewportRef.current,title=titleRef.current;
   if(!viewport||!title)return;
   const distance=Math.ceil(title.scrollWidth-viewport.clientWidth);
   if(distance>2)setMarquee({distance,duration:Math.max(2.4,distance/34)});
  },1000);
 };
 const marqueeStyle:ProjectMarqueeStyle=marquee?{
  '--cw-project-marquee-distance':`${marquee.distance}px`,
  '--cw-project-marquee-duration':`${marquee.duration}s`
 }:{};
 return <div className="cw-project-row" data-current={current||undefined} data-pinned={pinned||undefined} data-confirming={pendingAction?'true':undefined}
  onMouseEnter={startMarquee} onMouseLeave={stopMarquee} onKeyDown={event=>{if(event.key==='Escape'&&pendingAction){event.stopPropagation();setPendingAction(null);}}}>
  <button type="button" className="cw-project-row-main" aria-current={current?'true':undefined}
   aria-label={project.title} disabled={busy} onClick={()=>{setPendingAction(null);onOpen();}} onDoubleClick={onRename}>
   <span className="cw-project-row-title" ref={viewportRef} onDoubleClick={event=>{event.stopPropagation();onRename();}}>
    <strong className="cw-project-row-title-text" ref={titleRef} data-marquee={marquee?'true':undefined} style={marqueeStyle}>{project.title}</strong>
   </span>
   <small><time dateTime={timestamp}>{formatProjectListTime(timestamp,locale)}</time></small>
  </button>
  <span className="cw-project-row-actions" aria-label={pendingAction?`${labels.confirm}${pendingLabel}`:archived?labels.restore:`${pinned?labels.unpin:labels.pin} / ${labels.archive}`}>
   {pendingAction?<>
    <button type="button" className="cw-project-row-confirm" data-kind="cancel" disabled={busy}
     aria-label={`${labels.cancel}${pendingLabel}`} title={labels.cancel} onClick={event=>{event.stopPropagation();setPendingAction(null);}}>
     <X size={13} strokeWidth={1.85} aria-hidden="true"/>
    </button>
    <button type="button" className="cw-project-row-confirm" data-kind="confirm" disabled={busy}
     aria-label={`${labels.confirm}${pendingLabel}`} title={`${labels.confirm}${pendingLabel}`} onClick={event=>{event.stopPropagation();confirmPendingAction();}}>
     <Check size={13} strokeWidth={2} aria-hidden="true"/>
    </button>
   </>:archived?<button type="button" className="cw-project-row-action" data-icon="restore" disabled={busy}
    aria-label={labels.restore} title={labels.restore} onClick={event=>{event.stopPropagation();setPendingAction('restore');}}/>:<>
    <button type="button" className="cw-project-row-action" data-icon="archive" disabled={busy}
     aria-label={labels.archive} title={labels.archive} onClick={event=>{event.stopPropagation();setPendingAction('archive');}}/>
    <button type="button" className="cw-project-row-action" data-icon="pin" data-active={pinned||undefined}
     disabled={busy} aria-label={pinned?labels.unpin:labels.pin} title={pinned?labels.unpin:labels.pin} onClick={event=>{event.stopPropagation();setPendingAction('pin');}}/>
   </>}
  </span>
 </div>;
}

function GlobalReferenceEntry(){const{setOpen}=useWorkspaceAssistant();return <section className="cw-reference-summary"><p>这项操作由全局助手继续处理，提取方案和原片已保留。</p><Button onClick={()=>setOpen(true)}>在全局助手继续</Button></section>;}
