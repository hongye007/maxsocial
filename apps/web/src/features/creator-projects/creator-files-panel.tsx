'use client';
import {useCreatorCopy} from './creator-copy';
import Image from 'next/image';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Button,Select,Input,Badge} from '../../ui/primitives';
import { ArrowLeft } from 'lucide-react';
import { GraphicOutputReview } from './graphic-output-review';
import {creatorBase,creatorCommand,fetchProjectFile,type CreatorContext} from './creator-api';
export type CreatorFile={referenceId:string;fileId:string;headVersionId:string;role:string;version:{id:string;ordinal:number;filename:string;sha256:string;byteSize:number;contentType:string;available:boolean;productionDigest:string;projectRevisionId:string;taskId:string|null;dependencyDigest:string;media:{width?:number;height?:number;duration?:number};provenance:Record<string,unknown>;decisions:Array<{id:string;action:string;createdAt:string;reason:string}>}};
const roles:Record<string,string>={preview:'预览',final_video:'成片',script:'脚本',sources:'来源',website_research:'网站调研',qa_report:'质量检查'};
export function CreatorFilesPanel({context,onRefresh,onBack,embedded=false}:{context:CreatorContext;onRefresh:()=>Promise<void>;onBack?:()=>void;embedded?:boolean}){
 const ui=useCreatorCopy();
 const[query,setQuery]=useState(''),[selected,setSelected]=useState<Record<string,string>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState<{url:string;type:string;title:string;text?:string}|null>(null);
 const previewRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(preview)previewRef.current?.scrollIntoView({block:'nearest'});},[preview]);
 const p=context.project;const files=context.files;
 useEffect(()=>()=>{if(preview?.url)URL.revokeObjectURL(preview.url);},[preview]);
 const graphic = useMemo(() => {
  const cover = files.find(file => file.role === 'image_1' && file.version.id === file.headVersionId && file.version.taskId);
  if (!cover || p.headRevision.brief.format === 'video') return null;
  const sameOutput = (file: CreatorFile) => file.version.taskId === cover.version.taskId;
  const pages = files.filter(file => /^image_[1-6]$/.test(file.role) && sameOutput(file))
    .sort((a,b) => Number(a.role.slice(6)) - Number(b.role.slice(6)));
  return { pages, caption: files.find(file => file.role === 'script' && sameOutput(file)) };
 }, [files, p.headRevision.brief.format]);
 const ids=[...new Set(files.map(f=>f.fileId))].sort((a,b)=>{
  const roleA=files.find(file=>file.fileId===a)?.role,roleB=files.find(file=>file.fileId===b)?.role;
  const order=['final_video','preview','script','qa_report','sources','website_research'];
  return order.indexOf(roleA??'')-order.indexOf(roleB??'');
 });
 const active=context.tasks.find(t=>['render','voiceover','media_pipeline'].includes(t.kind));
 async function act(run:()=>Promise<void>){setBusy(true);setError('');try{await run();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function bytes(file:CreatorFile){return fetchProjectFile(p.workspaceId,{fileId:file.fileId,versionId:file.version.id,referenceId:file.referenceId});}
 function renderFile(id:string){
 const versions=files.filter(f=>f.fileId===id).sort((a,b)=>b.version.ordinal-a.version.ordinal);const file=versions.find(f=>f.version.id===selected[id])??versions.find(f=>f.version.id===f.headVersionId)??versions[0];
 if(!file||query&&!`${file.version.filename} ${file.role} ${roles[file.role]}`.includes(query))return null;
 const v=file.version;const operatorTaskId=v.provenance.kind==='user_upload'&&v.provenance.importKind==='operator_final_import'&&typeof v.provenance.operatorImportTaskId==='string'?v.provenance.operatorImportTaskId:null;
 const isToolLibraryFinal=v.provenance.origin==='tool_library';
 const current=file.headVersionId===v.id&&p.headRevisionId===p.confirmedRevisionId&&p.confirmedRevisionId===v.projectRevisionId&&(isToolLibraryFinal||(active?.id===(v.taskId??operatorTaskId)&&active?.status==='completed'));const approved=current&&v.decisions[0]?.action==='approve';
 return <article key={id} className="cw-review-file" data-role={file.role} aria-label={file.role}><header><div><small>{roles[file.role]??file.role}</small><h3>{v.filename}</h3></div><Badge tone={approved?'success':'neutral'}>{approved?ui('当前版本已批准'):v.decisions[0]?.action==='approve'?ui('历史批准，不适用于当前候选'):ui('待审阅')}</Badge></header><div className="cw-review-file-version"><Select label={`${v.filename} 版本`} value={v.id} onChange={e=>setSelected(s=>({...s,[id]:e.target.value}))}>{versions.map(f=><option key={f.version.id} value={f.version.id}>版本 {f.version.ordinal} · {f.version.id.slice(-8)}</option>)}</Select><small>FileVersion {v.id.slice(-10)} · {(v.byteSize/1024/1024).toFixed(2)} MB</small></div><div className="ms-form-actions"><Button disabled={busy||!v.available} onClick={()=>void act(async()=>{const blob=await bytes(file);const url=URL.createObjectURL(blob);setPreview({url,type:v.contentType,title:`${v.filename} · v${v.ordinal} · ${v.id}`,text:/^(video|image)\//.test(v.contentType)?undefined:await blob.text()});})}>{ui('预览此版本')}</Button><Button disabled={busy||!v.available} onClick={()=>void act(async()=>{const blob=await bytes(file),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=v.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);})}>{ui('下载此版本')}</Button>{file.role==='final_video'?<Button variant="primary" disabled={busy||!current||approved} onClick={()=>void act(async()=>{const body={subject:'file_version',id:v.id,action:'approve',contentDigest:v.sha256,dependencyDigest:v.dependencyDigest,expectedContextDigest:context.viewDigest,expectedGeneration:p.generation,reason:'内部操作人核对并批准此确切成品版本；不授权对外发布'};await creatorCommand(creatorBase(p.workspaceId,p.id)+'/review-decisions',body,crypto.randomUUID());await onRefresh();})}>{approved?ui('已批准此确切版本'):ui('批准此确切版本')}</Button>:null}</div><details><summary>{ui('版本来源与审批记录')}</summary><p>SHA-256 {v.sha256}</p><pre>{JSON.stringify(v.provenance,null,2)}</pre>{v.decisions.map(d=><p key={d.id}>{d.action} · {new Date(d.createdAt).toLocaleString()} · {d.reason}</p>)}</details></article>;
 }
 const finalIds=ids.filter(id=>files.some(file=>file.fileId===id&&file.role==='final_video'));
 const supportingIds=ids.filter(id=>!finalIds.includes(id));
 return <section className="cw-final-review" data-embedded={embedded||undefined} aria-label={ui('成品审阅')}>
   {!embedded&&onBack&&<Button className="cw-review-back" size="sm" variant="ghost" onClick={onBack}><ArrowLeft aria-hidden="true" size={16}/>{ui('返回对话')}</Button>}
   {!embedded&&<header className="cw-final-review-heading"><div>
     <h2>{ui('成品审阅')}</h2><p>{p.title}</p>
   </div>{graphic && <Badge tone="neutral">{ui('待审阅')}</Badge>}</header>}
   {error && <p className="ms-inline-error" role="alert">{error}</p>}
   {graphic ? <GraphicOutputReview key={graphic.pages[0]!.version.id} workspaceId={p.workspaceId} {...graphic}/> :
     <div className="cw-final-review-primary">{finalIds.map(renderFile)}</div>}
   {finalIds.length > 0 && <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:12,padding:'12px 14px',marginTop:10,border:'1px solid var(--color-border)',borderRadius:'var(--radius-md)',background:'var(--color-surface)'}}>
     <div style={{display:'grid',gap:2}}>
       <strong style={{fontSize:13}}>{ui('下一步：选择发布平台与准备素材')}</strong>
       <span style={{fontSize:12,color:'var(--color-text-muted)'}}>{ui('成片已就绪。可先上方预览确认，再直接进入发布流程选择目标平台、填写标题标签并发布。')}</span>
     </div>
     <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
       <a className="ms-button ms-button--primary ms-button--sm" href={`/publishing/new?projectId=${encodeURIComponent(p.id)}`}>{ui('选择平台并准备发布')}</a>
       <a className="ms-button ms-button--secondary ms-button--sm" href="/publishing">{ui('进入发布中心')}</a>
     </div>
   </div>}
   {!files.length && <p>{ui('成品将在制作完成后显示。')}</p>}
   {preview && <section className="cw-review-preview" ref={previewRef} aria-label={ui('文件版本预览')}>
     <header><h3>{preview.title}</h3><Button size="sm" onClick={()=>setPreview(null)}>{ui('关闭预览')}</Button></header>
     {preview.type.startsWith('video/') ? <video src={preview.url} controls preload="metadata" aria-label={ui('项目成片预览')}/> :
       preview.type.startsWith('image/') ? <Image unoptimized src={preview.url} width={1080} height={1350} alt={preview.title}/> : <pre>{preview.text}</pre>}
   </section>}
   {supportingIds.length > 0 && <details className="cw-review-supporting">
     <summary>{ui('文件、来源与质检')}</summary>
     <Input label={ui('搜索项目文件')} name="fileQuery" value={query} onChange={e=>setQuery(e.target.value)}/>
     <div>{supportingIds.map(renderFile)}</div>
   </details>}
 </section>;
}
