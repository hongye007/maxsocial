'use client';
import {ProductionBriefImpact} from './production-brief-impact';
import {encodeProductionImage} from './production-image-input';
import {useI18n} from '../../lib/i18n/i18n-provider';
import {nativeProductionMode} from '@maxsocial/shared';
import {useCreatorCopy} from './creator-copy';
import {useEffect,useRef,useState} from 'react';
import {Upload} from 'lucide-react';
import {apiRequest} from '../../lib/api/client';
import {findMaterial,type MaterialCandidate} from './material-preparation';
import {Badge,Button,Select} from '../../ui/primitives';
import {creatorCommand,creatorBase,type CreatorContext} from './creator-api';
type Plan={planId:string;planDigest:string;ready:boolean;expiresAt:string};
export function CreatorProduction({context,onRefresh}:{context:CreatorContext;onRefresh:()=>Promise<void>}){
 const ui=useCreatorCopy();
 const {locale}=useI18n();
 const tr=(zh:string,en:string)=>locale==='zh-CN'?zh:en;
 const p=context.project,pin=p.headRevision.skillSelection;
 const nativeMode=nativeProductionMode(p.headRevision.brief.creationPreset);
 const uploadInput=useRef<HTMLInputElement>(null);
 const [materials,setMaterials]=useState<File[]>([]);
 const library = pin as (typeof pin & { imageVersionIds?: string[]; missingMaterials?: string[]; secondsPerImage?: number }) | null;
 const [versionIds,setVersionIds]=useState<string[]>(library?.imageVersionIds ?? []);
 const [picked,setPicked]=useState('');
 const [found,setFound]=useState<Record<number,MaterialCandidate[]>>({});
 const [generated,setGenerated]=useState<number[]>([]);
 const [materialAction,setMaterialAction]=useState<{index:number;kind:'search'|'generate'}|null>(null);
 const available=context.productionMaterials??[];
 const count=versionIds.length||materials.length;
 const [copy,setCopy]=useState(library?.imageVersionIds ? p.headRevision.brief.coreArgument : '');
 const materialCountValid=(nativeMode==='image'?count===1:nativeMode==='carousel'?count>=4&&count<=6:count>=2&&count<=6)&&versionIds.every(id=>available.some(item=>item.id===id));
 const [plannedMaterials,setPlannedMaterials]=useState(0);
 const[handle,setHandle]=useState(''),[plan,setPlan]=useState<Plan|null>(null),[grant,setGrant]=useState<string|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const keys=useRef(new Map<string,string>());const key=(op:string,body:unknown)=>{const s=op+JSON.stringify(body);if(!keys.current.has(s))keys.current.set(s,crypto.randomUUID());return keys.current.get(s)!;};
 const active=context.tasks.some(t=>['pending','running','claimed','cancel_requested'].includes(t.status));
 useEffect(()=>{setPlan(null);setGrant(null);},[p.headRevisionId,handle]);
 async function act(run:()=>Promise<void>){setBusy(true);setError('');try{await run();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 const selected=context.preparations.find(c=>c.id===(handle||context.preparations[0]?.id));
 async function prepareNative(){
  const images:string[]=[];
  for(const material of materials)images.push(await encodeProductionImage(material));
  const body={revisionId:p.confirmedRevisionId,materials:versionIds.length?{imageVersionIds:versionIds,copy}:{images,copy}};
  setPlan(await creatorCommand<Plan>(creatorBase(p.workspaceId,p.id)+'/native-production-plans',body,crypto.randomUUID()));
  setGrant(null);setPlannedMaterials(count);
 }
 const isLegacyRecipe = Boolean(nativeMode || pin?.recipeId === 'github-trending-video');
 const taskKindLabel = (kind: string) => ({
  render: tr('视频制作', 'Video render'),
  voiceover: tr('配音生成', 'Voiceover'),
  media_pipeline: tr('媒体处理', 'Media pipeline'),
  local_cli_agent: tr('AI 制作任务', 'AI agent task')
 }[kind] ?? kind);
 const taskStatusLabel = (status: string) => ({
  completed: { text: tr('已完成', 'Completed'), tone: 'success' as const },
  running: { text: tr('运行中', 'Running'), tone: 'info' as const },
  claimed: { text: tr('已认领', 'Claimed'), tone: 'info' as const },
  pending: { text: tr('等待执行', 'Pending'), tone: 'neutral' as const },
  failed: { text: tr('执行失败', 'Failed'), tone: 'danger' as const },
  interrupted: { text: tr('已中断', 'Interrupted'), tone: 'warning' as const },
  cancelled: { text: tr('已取消', 'Cancelled'), tone: 'neutral' as const },
  cancel_requested: { text: tr('正在取消', 'Cancelling'), tone: 'warning' as const }
 }[status] ?? { text: status, tone: 'neutral' as const });
 const routeSubtitle = nativeMode
  ? ui('图文 · 竖版图片与独立配文。')
  : pin?.creativeSkill
    ? `${tr('内置制作 Skill', 'Built-in Skill')} · ${pin.creativeSkill.style?.name ?? pin.creativeSkill.id ?? 'MaxSocial Motion'}`
    : pin?.recipeId === 'github-trending-video'
      ? `GitHub Trending Video @${pin.recipeVersion ?? '1.0.0'} · ${tr('模板','Template')} ${pin.templateVersion ?? ''}`
      : tr('所有新制作与改版均在作品对话中确认并启动。', 'Start new renders and revisions from the project conversation.');
 return <section className="cw-production" aria-label={tr('生产任务','Production tasks')}>
  <header className="cw-production-heading">
   <small>{tr('作品生产','Production')}</small>
   <h2>{isLegacyRecipe ? ui('可信配方生产') : tr('制作记录与任务','Production runs')}</h2>
   <p>{routeSubtitle}</p>
  </header>
  {nativeMode&&context.nativeBriefImpact?<ProductionBriefImpact impact={context.nativeBriefImpact}/>:null}
  {error?<p className="ms-inline-error" role="alert">{error}</p>:null}
  {isLegacyRecipe && <>
  {nativeMode?<><section className="cw-production-block"><header><span>1</span><div><strong>{tr('选择制作素材','Choose production materials')}</strong><small>{ui(nativeMode==='carousel'?'选择 4–6 张图片，按文件列表顺序出图。':'选择 1 张图片。')}</small></div></header><label className="cw-production-upload"><input className="ms-sr-only" ref={uploadInput} type="file" accept="image/png,image/jpeg" multiple={nativeMode!=='image'} disabled={busy||active} onChange={e=>{setMaterials(Array.from(e.target.files??[]));setVersionIds([]);setPlan(null);setGrant(null);}}/><Upload aria-hidden="true"/><span>{tr('从电脑选择 PNG / JPEG','Choose PNG / JPEG from computer')}</span><small>{materials.length?tr(`已选择 ${materials.length} 张`,`Selected ${materials.length}`):tr('也可以从下方项目文件中加入','Or use an existing project file below')}</small></label>
 <div className="ms-form-actions cw-production-material-picker">
  <Select label={tr('项目图片版本','Project image version')} aria-label={tr('项目图片版本','Project image version')} value={picked} disabled={busy||active} onChange={e=>setPicked(e.target.value)}>
   <option value="">{tr('选择已上传或共享的 PNG/JPEG（单张最多 2 MiB）','Choose an uploaded or shared PNG/JPEG (up to 2 MiB)')}</option>
   {available.map(item=><option key={item.id} value={item.id}>{item.filename} · v{item.ordinal} · {item.id.slice(-6)}{item.shared?tr(' · 共享',' · Shared'):''}</option>)}
  </Select>
  <Button disabled={!available.some(item=>item.id===picked)||versionIds.length>=(nativeMode==='image'?1:6)||busy||active} onClick={()=>{setVersionIds(ids=>[...ids,picked]);setMaterials([]);if(uploadInput.current)uploadInput.current.value='';setPicked('');setPlan(null);setGrant(null);}}>{tr('加入生产素材','Add production material')}</Button>
 </div>
 {versionIds.length?<ol>{versionIds.map((id,index)=>{
  const item=available.find(version=>version.id===id);
  return <li key={index}>{item?item.filename+' · v'+item.ordinal:tr('版本已不可用','Version unavailable')} <Button disabled={busy||active} onClick={()=>{setVersionIds(ids=>ids.filter((_,i)=>i!==index));setPlan(null);setGrant(null);}}>{tr('移除','Remove')}</Button></li>;
 })}</ol>:null}
 {Boolean(library?.missingMaterials?.length) && <ul>{library?.missingMaterials?.map((need,index)=><li key={index}>
  <p>{need}</p>
  {generated.includes(index) ? <small>{tr('已生成并加入制作素材','Generated and added to production')}</small> : <div className="ms-form-actions">
   <Button size="sm" disabled={busy||active} onClick={()=>void act(async()=>{
    setMaterialAction({index,kind:'search'});
    try {
     const result=await findMaterial({id:String(index),shot:'',type:'photo',description:need,method:'search',queries:[need]},AbortSignal.timeout(12000));
     setFound(current=>({...current,[index]:result.candidates}));
     if(result.unavailable) throw Error(tr('图片搜索服务暂时不可用，可以重试。','Image search is temporarily unavailable. Try again.'));
    } finally { setMaterialAction(null); }
   })}>{tr('查找公开图片','Find public images')}</Button>
   <Button size="sm" disabled={busy||active||count>=(nativeMode==='image'?1:6)} onClick={()=>void act(async()=>{
    setMaterialAction({index,kind:'generate'});
    try {
     const asset=await creatorCommand<{versionId:string}>(creatorBase(p.workspaceId,p.id)+'/library/generate-image',{prompt:need},crypto.randomUUID(),180_000);
     await onRefresh();
     setVersionIds(ids=>[...ids,asset.versionId]);setMaterials([]);setPlan(null);setGrant(null);
     if(uploadInput.current)uploadInput.current.value='';
     setGenerated(ids=>[...ids,index]);
    } finally { setMaterialAction(null); }
   })}>{tr('用 Atomflow 生成插图','Generate illustration with Atomflow')}</Button>
  </div>}
  {materialAction?.index===index && <small role="status">{materialAction.kind==='search'
   ? tr('正在搜索公开图片…','Searching public images…')
   : tr('Atomflow 正在生成插图…','Atomflow is generating the illustration…')}</small>}
  {found[index]?.length ? <ul>{found[index].map(candidate=><li key={candidate.url}><a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title}</a>{candidate.license ? ' · '+candidate.license : ''}</li>)}</ul> : found[index] && <small>{tr('没有找到候选图片','No candidate images found')}</small>}
 </li>)}</ul>}
 <p className="cw-production-hint">{ui('每张最多 20 MB，较大的图片会压缩为白底 JPEG。')}</p>
 {materials.length?<ol>{materials.map((file,index)=><li key={index}>{file.name}</li>)}</ol>:null}
 </section><section className="cw-production-block"><header><span>2</span><div><strong>{tr('补充成品脚本','Add the final script')}</strong><small>{tr('写清楚要表达的内容，检查计划时会与素材一起锁定。','This text is locked with the selected materials when the plan is checked.')}</small></div></header><label className="ms-field"><span className="ms-field__label">{ui('成品配文或脚本')}</span><textarea className="ms-textarea" maxLength={4000} value={copy} disabled={busy||active} onChange={e=>{setCopy(e.target.value);setPlan(null);setGrant(null);}}/></label></section></>:<><Select label={ui('已授权工程')} value={selected?.id??''} onChange={e=>setHandle(e.target.value)}><option value="">{ui('选择 Runtime 已检查的工程')}</option>{context.preparations.map(c=><option key={c.id} value={c.id}>{c.displayName} · {c.id.slice(-8)}</option>)}</Select>{!context.preparations.length?<p>{ui('先完成作品内工程准备与校验。')}</p>:null}</>}<section className="cw-production-block cw-production-finalize"><header><span>3</span><div><strong>{tr('检查并开始生产','Review and start production')}</strong><small>{tr('依次检查计划、确认本次授权，再启动内部生产。','Check the plan, confirm this authorization, then start internal production.')}</small></div></header>{plan?<p className="cw-production-plan-status">{nativeMode?plannedMaterials+' '+ui('张素材已锁定')+' · ':''}{tr('计划已检查','Plan checked')} · {plan.planDigest.slice(0,16)} · {tr('不发布','No publishing')}</p>:null}<div className="ms-form-actions cw-production-actions"><Button disabled={busy||(nativeMode?(!materialCountValid||!copy.trim()):(!pin||!selected))||p.headRevisionId!==p.confirmedRevisionId||active} onClick={()=>void act(async()=>{if(nativeMode)return prepareNative();const body={confirmedRevisionId:p.confirmedRevisionId,skillVersionId:pin!.skillVersionId,templateVersionId:pin!.templateVersionId,runtimeId:selected!.runtimeId,preparedProjectHandle:selected!.id};setPlan(await creatorCommand<Plan>(creatorBase(p.workspaceId,p.id)+'/execution-plans',body,crypto.randomUUID()));setGrant(null);})}>{tr('检查计划','Check plan')}</Button><Button disabled={busy||!plan||!!grant||active} onClick={()=>void act(async()=>{const body={planId:plan!.planId,planDigest:plan!.planDigest,explicitConfirmation:true};const g=await creatorCommand<{grantId:string}>(`/workspaces/${p.workspaceId}/capability-grants`,body,key('grant',body));setGrant(g.grantId);})}>{tr('确认授权','Confirm authorization')}</Button><Button variant="primary" disabled={busy||!plan||!grant||active} onClick={()=>void act(async()=>{const body={workspaceId:p.workspaceId,projectId:p.id,contractVersion:'ms20-domain.v1',grantId:grant!,planDigest:plan!.planDigest,expectedGeneration:p.generation,requestKey:key('launch',{grant,plan:plan!.planDigest,generation:p.generation})};await apiRequest('/content-project-media-tasks',{method:'POST',body});await onRefresh();})}>{tr('开始生产','Start production')}</Button></div></section>
  </>}
  {!context.tasks.length && !isLegacyRecipe ? <p className="cw-production-hint">{tr('暂无制作任务记录。在对话中确认脚本与样式后即可发起制作。','No production tasks yet. Approve a draft in conversation to start rendering.')}</p> : null}
  {context.tasks.map(t=>{
   const statusInfo = taskStatusLabel(t.status);
   return <article className="cw-production-task-card" key={t.id}>
    <header className="cw-production-task-card__head">
     <h3>{taskKindLabel(t.kind)}</h3>
     <Badge tone={statusInfo.tone}>{statusInfo.text}</Badge>
    </header>
    <p title={t.id}>{tr(`任务 #${t.id.slice(-8)} · ${t.runs.length} 次运行`, `Task #${t.id.slice(-8)} · ${t.runs.length} run${t.runs.length === 1 ? '' : 's'}`)}</p>
    {t.retryOfTaskId?<p>{tr('恢复来源','Retried from')} #{t.retryOfTaskId.slice(-8)}</p>:null}
    <div className="ms-form-actions">{['pending','running','claimed'].includes(t.status)?<Button size="sm" disabled={busy} onClick={()=>void act(async()=>{await apiRequest(`/workspaces/${p.workspaceId}/agent-tasks/${t.id}/cancel`,{method:'POST',body:{confirmation:'CANCEL_AGENT_TASK',reason:'用户取消内部生产'}});await onRefresh();})}>{ui('取消任务')}</Button>:null}{['failed','interrupted'].includes(t.status)?<Button size="sm" disabled={busy} onClick={()=>void act(async()=>{await apiRequest(`/workspaces/${p.workspaceId}/agent-tasks/${t.id}/retry`,{method:'POST',body:{mode:'checkpoint',reason:'恢复已计算产物交付'}});await onRefresh();})}>{ui('恢复产物交付')}</Button>:null}{['failed','interrupted'].includes(t.status)?<Button size="sm" variant="primary" disabled={busy} onClick={()=>void act(async()=>{await apiRequest(`/workspaces/${p.workspaceId}/agent-tasks/${t.id}/retry`,{method:'POST',body:{mode:'restart',reason:'修正执行问题后，使用已确认输入重新执行'}});await onRefresh();})}>{tr('重新执行','Run again')}</Button>:null}</div>
    <details><summary>{ui('运行与进度事件')}</summary>{t.events.map(e=><p key={e.id}>{e.message}</p>)}</details>
   </article>;
  })}
 </section>;
}
