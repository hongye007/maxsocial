'use client';

import {useEffect,useState,type MutableRefObject} from 'react';
import {apiRequest} from '../../lib/api/client';
import {Button} from '../../ui/primitives';
import {creatorBase,creatorCommand,fetchProjectFile} from './creator-api';

type Choice={versionId:string;fileId:string;referenceId:string;voiceId:string;voiceName:string;filename:string};
type Auditions={draftTaskId:string;status:'pending'|'ready'|'failed';text:string;choices:Choice[];selectedVersionId?:string;retainedVoice?:{id:string;name:string;sourceTaskId:string}|null;error?:string};

function AuditionAudio({choice,workspaceId,zh,selected,disabled,onSelect,label}:{choice:Choice;workspaceId:string;zh:boolean;selected:boolean;disabled:boolean;onSelect:()=>void;label:string}) {
  const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  async function load(){setBusy(true);setError('');try{setUrl(URL.createObjectURL(await fetchProjectFile(workspaceId,choice)));}
    catch{setError(zh?'试听加载失败，请重试。':'Could not load the audition.');}finally{setBusy(false);}}
  return <div className="cw-voice-option" data-selected={selected||undefined}>
    <strong>{label} · {choice.voiceName}</strong>
    {url?<audio controls src={url} aria-label={choice.voiceName}/>
      :<Button size="sm" variant="ghost" isLoading={busy} onClick={()=>void load()}>{zh?'播放试听':'Play'}</Button>}
    <Button size="sm" variant={selected?'primary':'secondary'} disabled={disabled} onClick={onSelect}>{selected?(zh?'已采用':'Selected'):(zh?'采用':'Use')}</Button>
    {error&&<p role="alert" className="ms-inline-error">{error}</p>}
  </div>;
}

/**
 * Voice row for the narration/style decision. Defaults to the existing voice; comparing voices is optional.
 * `ensureRef` lets the confirm action persist the default before production starts.
 */
export function ProjectVoiceAuditions({workspaceId,projectId,draftTaskId,zh,disabled,onReadyChange,ensureRef}:{
  workspaceId:string;projectId:string;draftTaskId:string;zh:boolean;disabled:boolean;onReadyChange:(ready:boolean)=>void;
  ensureRef?:MutableRefObject<(()=>Promise<void>)|null>;
}) {
  const [data,setData]=useState<Auditions|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const generating=busy||data?.status==='pending';
  const endpoint=creatorBase(workspaceId,projectId)+'/narration-auditions';
  useEffect(()=>{let current=true;void apiRequest<Auditions|null>(endpoint).then(value=>{if(current)setData(value?.draftTaskId===draftTaskId?value:null);}).catch(()=>{});return()=>{current=false;};},[endpoint,draftTaskId]);
  useEffect(()=>{
    if(data?.status!=='pending')return;
    let current=true;
    const timer=setInterval(()=>{void apiRequest<Auditions|null>(endpoint).then(value=>{
      if(current&&value?.draftTaskId===draftTaskId){setData(value);if(value.status!=='pending')setError('');}
    }).catch(()=>{});},3000);
    return()=>{current=false;clearInterval(timer);};
  },[endpoint,draftTaskId,data?.status]);
  useEffect(()=>{onReadyChange(!generating);},[generating,onReadyChange]);
  const decided=Boolean(data?.selectedVersionId||data?.retainedVoice);
  async function retain(){setBusy(true);setError('');try{setData(await creatorCommand<Auditions>(endpoint+'/retain-previous',
    {draftTaskId,confirmation:'RETAIN_PREVIOUS_VOICE'},crypto.randomUUID()));}catch(cause){setError((cause as Error).message);throw cause;}finally{setBusy(false);}}
  useEffect(()=>{
    if(!ensureRef)return;
    ensureRef.current=async()=>{if(data&&data.status==='ready'&&data.choices.length>0&&!decided)await retain();};
    return()=>{ensureRef.current=null;};
  });
  async function generate(){setBusy(true);setError('');try{setData(await creatorCommand<Auditions>(endpoint,{draftTaskId},crypto.randomUUID(),185000));}
    catch(cause){setError((cause as Error).message);try{const value=await apiRequest<Auditions|null>(endpoint);
      if(value?.draftTaskId===draftTaskId){setData(value);if(value.status==='ready'||value.error)setError('');}}
      catch{/* Keep the transport error; a pending request can be recovered on reload. */}}
    finally{setBusy(false);}}
  async function select(choice:Choice){setBusy(true);setError('');try{await creatorCommand(endpoint+'/'+choice.versionId+'/select',{confirmation:'SELECT_PROJECT_VOICE'},crypto.randomUUID());
    setData(previous=>previous?{...previous,retainedVoice:null,selectedVersionId:choice.versionId}:previous);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  const selectedChoice=data?.choices.find(choice=>choice.versionId===data.selectedVersionId);
  const current=selectedChoice?selectedChoice.voiceName
    :data?.retainedVoice?data.retainedVoice.name
    :(zh?'沿用原音色':'Original voice');
  return <div className="cw-decision-row">
    <span className="cw-decision-row__label">{zh?'配音':'Voice'}</span>
    <div className="cw-decision-row__value">
      <span>{current}{!selectedChoice&&<small>{zh?'（默认）':' (default)'}</small>}</span>
      {data?.choices.length?<div className="cw-voice-options">
        {data.text&&<p className="cw-voice-options__text">{zh?'试听文本：':'Sample: '}{data.text}</p>}
        {data.choices.map((choice,index)=><AuditionAudio key={choice.versionId} choice={choice} workspaceId={workspaceId} zh={zh}
          label={String.fromCharCode(65+index)} selected={data.selectedVersionId===choice.versionId} disabled={disabled||generating} onSelect={()=>void select(choice)}/>)}
        {selectedChoice&&<Button size="sm" variant="ghost" disabled={disabled||generating} onClick={()=>void retain().catch(()=>{})}>{zh?'改回原音色':'Use original voice'}</Button>}
      </div>:null}
      {error&&<p role="alert" className="ms-inline-error">{error}</p>}
      {!generating&&!error&&data?.error&&<p role="alert" className="ms-inline-error">{data.error}</p>}
    </div>
    {!data?.choices.length&&<Button size="sm" variant="ghost" disabled={disabled||generating} isLoading={generating} onClick={()=>void generate()}>
      {generating?(zh?'正在生成试听':'Generating'):(zh?'对比其他音色':'Compare voices')}</Button>}
  </div>;
}
