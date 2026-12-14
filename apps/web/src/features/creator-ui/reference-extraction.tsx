'use client';
import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api/client';
import { fetchProjectFile } from '../creator-projects/creator-api';

type FilePin={fileId:string;versionId:string;referenceId:string;sha256?:string};
const labels:Record<string,string>={style:'风格',template:'模板',motion:'动效'};
type VisualAsset={id:string;kind:string;name:string;sourceName:string;version:string;versionId:string;digest:string;
  configuration:{item:{purpose:string;source:{start:number;end:number};timing:{trigger:string;enter:number;hold:number;exit:number}}};
  files:{preview:FilePin;comparison:FilePin;bundle:FilePin}};


export function ReferenceMedia({workspaceId,pin,label,video=true}:{workspaceId:string;pin:FilePin;label:string;video?:boolean}) {
  const [url,setUrl]=useState(''),[error,setError]=useState('');
  useEffect(()=>{let active=true,object='';const controller=new AbortController();
    void fetchProjectFile(workspaceId,pin,controller.signal).then(blob=>{object=URL.createObjectURL(blob);if(active)setUrl(object);},e=>{if(active&&!controller.signal.aborted)setError(e.message);});
    return()=>{active=false;controller.abort();if(object)URL.revokeObjectURL(object);};
  },[workspaceId,pin.fileId,pin.versionId,pin.referenceId]);
  if(error)return <p role="alert">{error}</p>;
  return url?(video?<video className="cw-reference-preview" controls preload="metadata" src={url} aria-label={label}/>:<img className="cw-reference-preview" src={url} alt={label}/>):<p role="status">正在加载{label}…</p>;
}

export function ExtractedVisualAssets({workspaceId,kind,source,query,onCountChange}:{workspaceId:string;kind:string;source:string;query:string;onCountChange?:(count:number)=>void}) {
  const [assets,setAssets]=useState<VisualAsset[]>([]),[error,setError]=useState(''),[loaded,setLoaded]=useState(false);
  useEffect(()=>{let live=true;void apiRequest<{assets:VisualAsset[]}>(`/workspaces/${workspaceId}/visual-assets`,{timeoutMs:15000}).then(r=>{if(live){setAssets(r.assets);setLoaded(true);setError('');onCountChange?.(r.assets.filter(a=>a.kind===kind).length);};},()=>{if(live){setLoaded(true);setError('资产暂时无法读取，请稍后重试。');};});return()=>{live=false;};},[workspaceId,kind,onCountChange]);
  if(!['all','reference_extraction'].includes(source))return null;
  const shown=assets.filter(a=>a.kind===kind&&JSON.stringify(a).toLowerCase().includes(query.trim().toLowerCase()));
  return <>{error&&<p role="alert">{error}</p>}<div className="cw-asset-media-grid">{shown.map(asset=><article className="cw-reference-asset" key={asset.versionId}>
    <ReferenceMedia workspaceId={workspaceId} pin={asset.files.preview} label={asset.name}/><h3>{asset.name}</h3><p>{asset.configuration.item.purpose}</p>
    <small>参考视频提取 · {asset.sourceName} · v{asset.version} · {asset.digest.slice(0,8)}</small><p>AI 可选 · Remotion / Shotcraft</p>
    <details><summary>时间规则与原片对照</summary><p>{asset.configuration.item.timing.trigger} · 停留 {asset.configuration.item.timing.hold}s</p><ReferenceMedia workspaceId={workspaceId} pin={asset.files.comparison} label={asset.name+'对照'}/></details>
  </article>)}</div>{source==='reference_extraction'&&loaded&&!error&&!shown.length&&<p className="cw-empty">暂无通过验收的{labels[kind]}。先从参考视频提取，确认方案后自动制作与入库。</p>}</>;
}
