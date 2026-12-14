import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {apiRequest} from '../../lib/api/client';
import {fetchProjectFile} from '../creator-projects/creator-api';

export type Media = {
 id:string; projectId:string; fileId:string; versionId:string; createdAt:string;
 file:{originProjectId:string;originProject:{title:string}};
 version:{filename:string;ordinal:number;contentType:string;byteSize:number;createdAt:string;provenance:Record<string,unknown>|null};
};
type Usage = {id:string;role:string;createdAt:string;project:{id:string;title:string}};
type Translate = (cn:string,en:string)=>string;

export function assetSource(file:Media,text:Translate){
 const provenance=file.version.provenance;
 if(typeof provenance?.sourceUrl==='string'&&/^https?:\/\//i.test(provenance.sourceUrl)){
  try {
   return {label:new URL(provenance.sourceUrl).hostname,url:provenance.sourceUrl};
  } catch { /* fall back to project provenance */ }
 }
 if(provenance?.kind==='generated'){
  return {label:[provenance.provider==='atomflow'?'Atomflow':provenance.provider,provenance.model].filter(value=>typeof value==='string').join(' · ')||text('AI 生成','AI generated')};
 }
 return {label:file.file.originProject.title};
}

export function AssetPreview({file,workspaceId,locale,text,onClose}:{
 file:Media;workspaceId:string;locale:string;text:Translate;onClose:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [url,setUrl]=useState('');
 const [failed,setFailed]=useState(false);
 const [usage,setUsage]=useState<Usage[]|null>(null);
 const [usageFailed,setUsageFailed]=useState(false);
 const {id,fileId,versionId,version}=file;
 const source=assetSource(file,text);
 useEffect(()=>{
  const element=dialog.current;
  if(element&&!element.open)element.showModal();
 },[]);
 useEffect(()=>{
  const controller=new AbortController();
  let objectUrl='';
  void fetchProjectFile(workspaceId,{fileId,versionId,referenceId:id},controller.signal).then(blob=>{
   if(controller.signal.aborted)return;
   objectUrl=URL.createObjectURL(blob);
   setUrl(objectUrl);
  }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
  void apiRequest<Usage[]>(`/workspaces/${workspaceId}/reusable-media/${versionId}/usage`)
   .then(records=>{if(!controller.signal.aborted)setUsage(records);})
   .catch(()=>{if(!controller.signal.aborted)setUsageFailed(true);});
  return ()=>{
   controller.abort();
   if(objectUrl)URL.revokeObjectURL(objectUrl);
  };
 },[workspaceId,fileId,versionId,id]);
 const format=(date:string)=>new Date(date).toLocaleString(locale);
 return <dialog ref={dialog} className="cw-asset-dialog" aria-label={version.filename} onClose={onClose}
  onClick={event=>{if(event.target===event.currentTarget)event.currentTarget.close();}}>
  <div className="cw-asset-dialog-content">
   <header><h2>{version.filename}</h2><button autoFocus type="button" className="cw-asset-control"
    onClick={()=>dialog.current?.close()}>{text('关闭','Close')}</button></header>
   <div className="cw-asset-dialog-body">
    <div className="cw-asset-preview-stage">
     {failed?<p role="alert">{text('无法加载素材预览。','Could not load the asset preview.')}</p>
      :!url?<p role="status">{text('正在加载预览…','Loading preview…')}</p>
      :version.contentType.startsWith('image/')?<img src={url} alt={version.filename}/>
      :version.contentType.startsWith('video/')?<video src={url} controls playsInline/>
      :<audio src={url} controls/>}
    </div>
    <aside className="cw-asset-preview-details">
     <section><h3>{text('来源','Source')}</h3>
      {source.url?<a href={source.url} target="_blank" rel="noreferrer">{source.label}</a>:<p>{source.label}</p>}
      <p><Link href={'/projects?projectId='+encodeURIComponent(file.file.originProjectId)}>{text('打开来源项目','Open source project')}</Link></p>
      <p>{text('创建时间','Created')} · <time dateTime={version.createdAt}>{format(version.createdAt)}</time></p>
      <p>{text('入库时间','Added to library')} · <time dateTime={file.createdAt}>{format(file.createdAt)}</time></p>
     </section>
     <section><h3>{text('使用记录','Usage history')}</h3>
      {usageFailed?<p role="alert">{text('无法加载使用记录。','Could not load usage history.')}</p>
       :usage===null?<p role="status">{text('正在加载使用记录…','Loading usage history…')}</p>
       :usage.length===0?<p>{text('暂无使用记录。','No recorded usage yet.')}</p>
       :<ul>{usage.map(record=><li key={record.id}>
        <Link href={'/projects?projectId='+encodeURIComponent(record.project.id)}>{record.project.title}</Link>
        <p>{record.role==='library_production_pin'?text('用于制作','Used in production'):text('加入项目','Added to project')} · <time dateTime={record.createdAt}>{format(record.createdAt)}</time></p>
       </li>)}</ul>}
     </section>
    </aside>
   </div>
  </div>
 </dialog>;
}
