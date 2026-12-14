'use client';

import { ArrowUp, BarChart3, Copy, PackagePlus, Paperclip, Settings2, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from 'react';
import type { ExtractionProposal } from '@maxsocial/shared';
import { apiRequest, getApiBaseUrl, getStoredAuthToken, getCurrentUser, getStoredWorkspaceId, type WorkspaceRecord } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button } from '../../ui/primitives';
import { AssistantReply } from '../../ui/patterns/assistant-reply';
import { ComposerDecisionActions, ComposerDecisionProvider, useComposerDecision } from '../../ui/patterns/composer-decision';
import { createPendingTextAttachment, extractClipboardFiles, prepareAttachmentFiles, shouldConvertPasteToAttachment } from '../agents/pasted-text-attachment';
import { TaskProgressTimeline } from '../agents/task-progress-timeline';
import type { TaskProgressEvent } from '../agents/agent-task-progress';
import { creatorCommand } from '../creator-projects/creator-api';
import { useVoiceTranscription, VoiceToggleButton, VoiceWaveformBar } from '../creator-projects/voice-input-button';
import { ReferenceProposalCard, type AssistantExtraction } from './reference-proposal';

type Conversation={key:string;draft:string};
type Session={workspace:WorkspaceRecord;key:string};
const WorkspaceAssistantContext=createContext<{
 open:boolean;setOpen:(open:boolean)=>void;openWithPrompt:(prompt:string)=>void;pendingPrompt:string;clearPendingPrompt:()=>void;
 session:Session|null;sessionError:string;conversation:Conversation|null;
 setConversation:React.Dispatch<React.SetStateAction<Conversation|null>>;
}|null>(null);

export function WorkspaceAssistantProvider({children}:{children:ReactNode}){
 const{locale}=useI18n(),path=usePathname();
 const[open,setOpen]=useState(false),[pendingPrompt,setPendingPrompt]=useState(''),[session,setSession]=useState<Session|null>(null),[sessionError,setSessionError]=useState(''),[conversation,setConversation]=useState<Conversation|null>(null);
 const openWithPrompt=(prompt:string)=>{setPendingPrompt(prompt.trim());setOpen(true);};
 const clearPendingPrompt=()=>setPendingPrompt('');
 useEffect(()=>{if(path==='/login'||path==='/register'){setOpen(false);setSession(null);setConversation(null);}},[path]);
 useEffect(()=>{if(!open)return;let live=true;setSessionError('');void getCurrentUser().then(user=>{
  if(!live)return;const workspace=user.workspaces.find(item=>item.id===getStoredWorkspaceId())??user.workspaces[0];
  if(!workspace)throw Error('请先加入工作区。');const key=user.user.id+':'+workspace.id;
  setSession({workspace,key});setConversation(previous=>previous?.key===key?previous:{key,draft:''});
 }).catch(()=>{if(live)setSessionError(locale==='zh-CN'?'无法连接工作区，请稍后重新打开。':'Could not connect to the workspace.');});return()=>{live=false;};},[open,locale]);
 return <WorkspaceAssistantContext.Provider value={{open,setOpen,openWithPrompt,pendingPrompt,clearPendingPrompt,session,sessionError,conversation,setConversation}}>{children}
  {open&&path!=='/login'&&path!=='/register'&&<WorkspaceAssistant onClose={()=>setOpen(false)}/>}
 </WorkspaceAssistantContext.Provider>;
}
export function useWorkspaceAssistant(){const value=useContext(WorkspaceAssistantContext);if(!value)throw Error('WorkspaceAssistantProvider is required');return value;}

type Message={id:string;role:string;content:string;createdAt:string;metadata?:{
 attachments?:Array<{filename:string;byteSize:number}>;
 referenceExtraction?:{id:string;proposalDigest:string;proposal:ExtractionProposal};
 result?:{extractionId?:string;proposal?:ExtractionProposal;proposalDigest?:string};
 skill?:{name:string;source:{commit:string};capabilities:Array<{description:string}>};
}};
type Task={id:string;status:string;startedAt:string|null;completedAt:string|null;globalAgent?:boolean;failureReason:string|null;
 events:TaskProgressEvent[]};
type Data={conversation:{id:string};messages:Message[];tasks:Task[];extractions:AssistantExtraction[];canEdit:boolean};

function ConfirmExtraction({workspaceId,extraction,selected,decisionKey,onDone,disabled}:{workspaceId:string;extraction:AssistantExtraction;selected:string[];decisionKey:string;onDone:()=>Promise<void>;disabled:boolean}){
 const{execute}=useComposerDecision();const[pending,setPending]=useState(false),[error,setError]=useState('');const key=useRef(crypto.randomUUID());
 return <ComposerDecisionActions decisionKey={decisionKey}><div className="cw-assistant-confirm"><span>确认提取方案 · {selected.length} 项</span>
  <Button variant="primary" size="sm" disabled={disabled||pending||!selected.length} onClick={()=>void execute(decisionKey,async()=>{
   setPending(true);setError('');try{await creatorCommand(`/workspaces/${workspaceId}/workspace-assistant/decisions`,{extractionId:extraction.id,
    approval:{proposalDigest:extraction.proposalDigest,selectedIds:selected,confirmation:'GENERATE_REFERENCE_ASSETS'}},key.current);await onDone();}
   catch(cause){setError((cause as Error).message);throw cause;}finally{setPending(false);}
  }).catch(()=>{})}>生成样片并自动验收</Button><small>仅内部样片，不发布</small>{error&&<p role="alert">{error}</p>}</div></ComposerDecisionActions>;
}

export function WorkspaceAssistant({onClose}:{onClose:()=>void}){
 const{locale}=useI18n(),zh=locale==='zh-CN',tr=(cn:string,en:string)=>zh?cn:en;
 const{session,sessionError,conversation,setConversation,pendingPrompt,clearPendingPrompt}=useWorkspaceAssistant();
 const[data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[sending,setSending]=useState(false),[files,setFiles]=useState<File[]>([]);
 const[dock,setDock]=useState<HTMLDivElement|null>(null),[selected,setSelected]=useState<string[]>([]),[dismissed,setDismissed]=useState('');
 const log=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null),fileInput=useRef<HTMLInputElement>(null);
 const uploads=useRef(new Map<File,{key:string;versionId?:string}>()),intent=useRef<{signature:string;key:string}|null>(null),pending=useRef(false);
 const workspaceId=session?.workspace.id,base=workspaceId?`/workspaces/${workspaceId}/workspace-assistant`:'';
 const active=conversation?.key===session?.key?conversation:null;
 const current=data?.extractions.find(row=>['awaiting_confirmation','failed'].includes(row.status)&&row.proposal);
 const proposalMeta=(message:Message)=>message.metadata?.referenceExtraction;
 const lastProposal=data?.messages.filter(message=>{const value=proposalMeta(message);return current&&value?.id===current.id&&value.proposalDigest===current.proposalDigest;}).at(-1);
 const decisionKey=current&&lastProposal?`reference:${current.id}:${current.proposalDigest}:${lastProposal.id}`:null;
 const busy=sending||Boolean(data?.tasks.some(task=>task.globalAgent&&['pending','claimed','running','cancel_requested'].includes(task.status)));
 const voice = useVoiceTranscription({
  workspaceId: workspaceId ?? '',
  zh,
  onError: (message) => setError(message),
  onTranscript: (transcript) => {
   setConversation(previous => {
    if (!previous || previous.key !== session?.key) return previous;
    const next = previous.draft.trim() ? `${previous.draft.trimEnd()} ${transcript}` : transcript;
    return { ...previous, draft: next };
   });
   setError('');
   input.current?.focus();
  }
 });
 const refresh=async()=>{if(!base)return;setData(await apiRequest<Data>(base));setError('');};
 useEffect(()=>{let live=true;if(!base)return;setData(null);const load=async()=>{try{const value=await apiRequest<Data>(base);if(live){setData(value);setError('');}}catch(e){if(live)setError((e as Error).message);}};
  void load();const timer=setInterval(()=>void load(),2500);return()=>{live=false;clearInterval(timer);};},[base]);
 useEffect(()=>{if(!pendingPrompt||!base||!active||busy)return;const text=pendingPrompt;clearPendingPrompt();void send(text);},[pendingPrompt,base,active?.key,busy]);
 useEffect(()=>{setSelected(current?.proposal?.items.map(item=>item.id)??[]);setDismissed('');},[current?.id,current?.proposalDigest]);
 const tail=data?.messages.at(-1)?.id;
 useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight;},[tail]);
 useEffect(()=>{input.current?.focus();},[session?.key]);
 async function send(value:string){
  const content=value.trim()||(files.length?tr('请查看这些附件，帮我分析可以怎么处理。','Please analyze these attachments.'): '');
  if(!content||!base||!active||pending.current||busy)return;
  pending.current=true;setSending(true);setError('');
  try{
   const sourceVersionIds=[];
   for(const file of files){
    if(file.size>32*1024*1024)throw Error('单个附件最多 32 MiB。');
    let receipt=uploads.current.get(file);if(!receipt){receipt={key:crypto.randomUUID()};uploads.current.set(file,receipt);}
    if(!receipt.versionId){const form=new FormData();form.append('file',file,file.name);
     const response=await fetch(getApiBaseUrl()+base+'/uploads',{method:'POST',body:form,signal:AbortSignal.timeout(120000),headers:{Authorization:'Bearer '+getStoredAuthToken(),'Idempotency-Key':receipt.key}});
     const result=await response.json();if(!response.ok)throw Error(result.message??'附件上传失败');receipt.versionId=result.versionId;
    }sourceVersionIds.push(receipt.versionId!);
   }
   const signature=JSON.stringify({content,sourceVersionIds});if(intent.current?.signature!==signature)intent.current={signature,key:crypto.randomUUID()};
   await creatorCommand(base+'/messages',{content,clientMessageId:intent.current!.key,sourceVersionIds},intent.current!.key);
   setConversation(previous=>previous&&previous.key===session?.key?{...previous,draft:''}:previous);setFiles([]);intent.current=null;
   await refresh();
  }catch(e){setError((e as Error).message);}finally{setSending(false);pending.current=false;}
 }
 function submit(event:FormEvent){event.preventDefault();void send(active?.draft??'');}
 async function addAssistantFiles(incoming:File[]){
  if(!incoming.length)return;
  setError('');
  const prepared=await prepareAttachmentFiles(incoming);
  setFiles(previous=>[...previous,...prepared].slice(0,6));
 }
 function handlePaste(event:ClipboardEvent<HTMLTextAreaElement>){
  const pastedFiles=extractClipboardFiles(event.clipboardData);
  if(pastedFiles.length){
   event.preventDefault();
   void addAssistantFiles(pastedFiles);
   return;
  }
  const text=event.clipboardData.getData('text/plain');
  if(!text||!shouldConvertPasteToAttachment(text))return;
  event.preventDefault();
  const textAttachment=createPendingTextAttachment(text,files.length+1);
  void addAssistantFiles([new File([textAttachment.content],textAttachment.filename,{type:'text/plain'})]);
 }
 function handleDrop(event:DragEvent<HTMLDivElement>){
  event.preventDefault();
  const dropped=Array.from(event.dataTransfer.files??[]);
  if(dropped.length)void addAssistantFiles(dropped);
 }
 const suggestions=[{Icon:BarChart3,label:'查询工作区数据',request:'现在有多少作品待审？'},{Icon:Settings2,label:'系统设置',request:'查看当前系统配置与默认 CLI'},{Icon:PackagePlus,label:'安装或使用 Skill',request:'帮我看看已安装的 Skill 都可以做什么'}];
 return <aside id="cw-global-assistant" className="cw-global-assistant" aria-labelledby="cw-global-assistant-title" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
  <header className="cw-workspace-assistant-header"><div><strong id="cw-global-assistant-title">{tr('工作区管家','Workspace manager')}</strong>{session&&<small>{session.workspace.name}</small>}</div><Button size="icon" variant="ghost" aria-label={tr('关闭工作区管家','Close workspace manager')} onClick={onClose}><X size={18}/></Button></header>
  <ComposerDecisionProvider value={{host:dock,currentKey:decisionKey===dismissed?null:decisionKey,execute:async(key,action)=>{await action();if(key===decisionKey)setDismissed(key);}}}>
   <div className="cw-workspace-assistant-log" ref={log} role="log" aria-label="工作区管家对话">
    {sessionError&&<p role="alert">{sessionError}</p>}{!data&&!error&&<p role="status">正在读取对话…</p>}
    {data?.messages.length===0&&<p className="cw-workspace-assistant-empty">{tr('可查工作区数据、排查任务、安装 Skill 或上传参考视频提取可复用素材。','Query workspace data, troubleshoot tasks, install Skills, or upload a reference video.')}</p>}
    {data?.messages.map(message=>{
     const reference=proposalMeta(message),extraction=data.extractions.find(row=>row.id===reference?.id),isCurrent=message.id===lastProposal?.id;
     return <article className="cw-conversation-turn cw-workspace-assistant-turn" data-role={message.role} key={message.id}>
      <div className={message.role==='user'?'cw-workspace-assistant-request':'cw-workspace-assistant-answer'}>
       {message.role==='assistant'?<AssistantReply content={message.content} fullTextLabel={tr('完整回复','Full reply')}/>:<p>{message.content}</p>}
       {!!message.metadata?.attachments?.length&&<div className="cw-conversation-message-attachments">{message.metadata.attachments.map((item,i)=><span key={i}>{item.filename}<small>{(item.byteSize/1024/1024).toFixed(1)} MiB</small></span>)}</div>}
       {reference&&<ReferenceProposalCard workspaceId={workspaceId!} proposal={reference.proposal} extraction={extraction} active={Boolean(isCurrent&&data.canEdit)} selected={selected} onSelect={setSelected}/>}
       {isCurrent&&current&&decisionKey&&data.canEdit&&<ConfirmExtraction workspaceId={workspaceId!} extraction={current} selected={selected} decisionKey={decisionKey} onDone={refresh} disabled={busy}/>}
       {message.metadata?.skill&&<div className="cw-guidance-summary"><strong>{message.metadata.skill.name}</strong><small>锁定 {message.metadata.skill.source.commit.slice(0,8)}</small><p>{message.metadata.skill.capabilities.map(item=>item.description).join('；')}</p></div>}
      </div>
      <div className="cw-assistant-message-meta"><time>{new Date(message.createdAt).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time><button type="button" aria-label="复制消息" onClick={()=>void navigator.clipboard.writeText(message.content)}><Copy size={13}/></button></div>
     </article>;
    })}
    {data?.tasks.filter(task=>['pending','claimed','running','cancel_requested','failed','interrupted'].includes(task.status)).slice(0,2).reverse().map(task=><TaskProgressTimeline key={task.id} status={task.status} timeline={task.events} startedAt={task.startedAt} completedAt={task.completedAt}/>)}
   </div>
   <div className="ms-composer-decision" ref={setDock} hidden={!decisionKey||decisionKey===dismissed} aria-label="当前操作"/>
  </ComposerDecisionProvider>
  {error&&<p role="alert" className="cw-workspace-assistant-error ms-inline-error">{error}</p>}
  <form className="cw-workspace-assistant-composer" onSubmit={submit}>
   {data&&!voice.isBusy&&<div className="cw-workspace-assistant-prompts" aria-label={tr('快捷提示','Quick prompts')}>
    {suggestions.map(({Icon,label,request})=><button type="button" key={label} className="cw-workspace-assistant-prompt" onClick={()=>void send(request)} disabled={busy||data.canEdit===false}><Icon size={13} aria-hidden="true"/><span>{label}</span></button>)}
   </div>}
   <div className="cw-workspace-assistant-composer-box" onDragOver={e=>e.preventDefault()} onDrop={handleDrop}>
    {!!files.length&&<div className="cw-assistant-input-files">{files.map((file,index)=><span key={index}>{file.name}<button type="button" aria-label={'移除'+file.name} onClick={()=>setFiles(items=>items.filter((_,i)=>i!==index))}><X size={12}/></button></span>)}</div>}
    <textarea ref={input} rows={2} aria-label={tr('向全局助手提问','Ask the workspace assistant')} placeholder={tr('交代需求、补充信息，或粘贴/上传文件交给我分析…','Tell me what you need, or paste/attach a file…')}
     value={active?.draft??''} maxLength={20000} disabled={!active||data?.canEdit===false} onPaste={handlePaste} onChange={e=>{const draft=e.target.value;setConversation(previous=>previous?.key===active?.key&&previous?{...previous,draft}:previous);}}
     onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!voice.isBusy){e.preventDefault();void send(active?.draft??'');}}}/>
    <div className={`cw-assistant-composer-tools${voice.isBusy?' is-voice-active':''}`}>
     {voice.isBusy ? (
      <VoiceWaveformBar phase={voice.phase} elapsed={voice.elapsed} levels={voice.levels} zh={zh} />
     ) : (
      <button type="button" className="cw-conversation-attach" aria-label={tr('添加附件','Add attachments')} title={tr('添加附件','Add attachments')} onClick={()=>fileInput.current?.click()} disabled={sending||data?.canEdit===false}>
       <Paperclip aria-hidden="true" />
      </button>
     )}
     <input hidden ref={fileInput} type="file" multiple accept="video/mp4,image/png,image/jpeg,image/webp,application/pdf,text/plain,text/markdown" onChange={e=>{void addAssistantFiles(Array.from(e.target.files??[]));e.target.value='';}}/>
     <div className="cw-conversation-composer-actions">
      <VoiceToggleButton phase={voice.phase} disabled={sending||!workspaceId||data?.canEdit===false} zh={zh} onClick={voice.toggle} />
      <button type="submit" className="cw-conversation-send" aria-label={tr('发送','Send')} title={tr('发送','Send')} disabled={busy||voice.isBusy||(!active?.draft.trim()&&!files.length)||data?.canEdit===false}>
       <ArrowUp aria-hidden="true" />
      </button>
     </div>
    </div>
   </div>
  </form>
 </aside>;
}
