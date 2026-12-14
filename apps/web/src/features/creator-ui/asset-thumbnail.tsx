import {useEffect,useRef,useState} from 'react';
import {Files,Image,LayoutTemplate,Play} from 'lucide-react';
import type {CreationPreset} from '@maxsocial/shared';
import {getApiBaseUrl,getStoredAuthToken} from '../../lib/api/client';

export function AssetThumbnail({workspaceId,fileId,versionId,referenceId,video,label}:{
  workspaceId:string; fileId:string; versionId:string; referenceId:string; video:boolean; label:string;
}){
  const container=useRef<HTMLSpanElement>(null);
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const element=container.current;
    if(!element)return;
    const controller=new AbortController();
    let objectUrl='';
    const observer=new IntersectionObserver(([entry])=>{
      if(!entry?.isIntersecting)return;
      observer.disconnect();
      const path=`/workspaces/${workspaceId}/files/${fileId}/versions/${versionId}/thumbnail`;
      void fetch(getApiBaseUrl()+path+'?scopeReferenceId='+encodeURIComponent(referenceId),{
        headers:{Authorization:'Bearer '+getStoredAuthToken()},signal:controller.signal
      }).then(response=>response.ok?response.blob():null).then(blob=>{
        if(!blob||controller.signal.aborted)return;
        objectUrl=URL.createObjectURL(blob);
        setUrl(objectUrl);
      }).catch(()=>undefined);
    },{rootMargin:'100px'});
    observer.observe(element);
    return ()=>{
      observer.disconnect();
      controller.abort();
      if(objectUrl)URL.revokeObjectURL(objectUrl);
    };
  },[workspaceId,fileId,versionId,referenceId]);
  return <span ref={container} className="cw-asset-media-mark cw-asset-thumbnail">
    {url?<img src={url} alt={label}/>:video?<Play aria-hidden="true"/>:<Image aria-hidden="true"/>}
    {url&&video&&<Play className="cw-asset-thumbnail-play" aria-hidden="true"/>}
  </span>;
}

export function TemplateThumbnail({preset}:{preset?:CreationPreset}){
  const carousel=preset==='carousel-v1';
  const Icon=carousel?Files:preset?Image:LayoutTemplate;
  return <span className="cw-asset-media-mark cw-asset-template-thumb" data-preset={preset} aria-hidden="true">
    <span><Icon size={16}/><i/><i/></span>
  </span>;
}
