'use client';

import { useEffect, useState } from 'react';
import { skillPackageManifestSchema, skillPackageAssetPreview, usableSkillPackageAssets, type SkillPackageManifest } from '@maxsocial/shared';
import { apiRequest } from '../../lib/api/client';
import { assetMatches, type AssetSourceOption } from './asset-filters';
import { Button, Badge } from '../../ui/primitives';

type Package = {id:string;name:string;active:boolean;version?:{id:string;manifest:SkillPackageManifest}};
type Task = {id:string;status:string;failureReason?:string;source:{id:string;repository:string};events:{message:string;createdAt:string}[]};
export function SkillPackageLibrary({workspaceId,zh=true,kind='skill',compact=false,source='all',query='',onSourcesChange,onCountChange}:{workspaceId:string;zh?:boolean;kind?:'skill'|'template'|'style'|'motion';compact?:boolean;source?:string;query?:string;onSourcesChange?:(sources:AssetSourceOption[])=>void;onCountChange?:(count:number)=>void}) {
 const [data,setData]=useState<{skills:Package[];tasks:Task[]}>({skills:[],tasks:[]});
 const [error,setError]=useState('');
 const [uninstall,setUninstall]=useState<string|null>(null);
 const root=`/workspaces/${workspaceId}/skill-packages`;
 useEffect(()=>{setData({skills:[],tasks:[]});setError('');let active=true;let timer:ReturnType<typeof setTimeout>;
  const read=async()=>{try{const value=await apiRequest<typeof data>(root,{timeoutMs:15000});if(active){setData(value);setError('');const matchingAssets=value.skills.flatMap(item=>{const parsed=skillPackageManifestSchema.safeParse(item.version?.manifest);return item.active&&parsed.success?usableSkillPackageAssets(parsed.data).filter(asset=>kind==='motion'?asset.kind==='motion':kind==='style'?asset.kind==='style':asset.kind!=='motion'):[];});onCountChange?.(matchingAssets.length);onSourcesChange?.(value.skills.filter(item=>{const parsed=skillPackageManifestSchema.safeParse(item.version?.manifest);return item.active&&parsed.success&&usableSkillPackageAssets(parsed.data).some(asset=>kind==='motion'?asset.kind==='motion':kind==='style'?asset.kind==='style':asset.kind!=='motion');}).map(item=>({id:item.id,name:item.name})));}}catch{if(active)setError(zh?'Skill 资产暂时无法读取，正在重试。':'Could not load Skill assets. Retrying.');}if(active)timer=setTimeout(read,3000);};
  void read();return()=>{active=false;clearTimeout(timer);};
 },[root,onSourcesChange,onCountChange,kind]);
 async function remove(id:string){try{await apiRequest(`${root}/${id}/uninstall`,{method:'POST',body:{confirmation:'UNINSTALL_SKILL_PACKAGE'}});setUninstall(null);setData(await apiRequest(root));}catch(cause){setError((cause as Error).message);}}
 const installed=data.skills.filter(item=>item.active&&item.version&&skillPackageManifestSchema.safeParse(item.version.manifest).success);
 const assets=installed.flatMap(item=>usableSkillPackageAssets(item.version!.manifest).filter(asset=>kind==='motion'?asset.kind==='motion':kind==='style'?asset.kind==='style':asset.kind!=='motion').filter(asset=>assetMatches(item.id,`${item.name} ${asset.name} ${asset.id} ${asset.description} ${item.version!.manifest.source.repository}`,source,query)).map(asset=>({asset:{...asset,previewUrl:skillPackageAssetPreview(item.version!.manifest.source,asset)},item})));
 return <section aria-label={zh?'安装的 Skill 与关联资产':'Installed Skills and assets'}>
  {error&&(kind==='skill'||!['builtin','workspace','reference_extraction'].includes(source))&&<p role="alert" className="ms-inline-error">{error}</p>}
  {kind==='skill'&&<>
   {!compact&&<p className="cw-asset-count">{zh?'在右上角全局助手输入“安装 Skill + GitHub 链接”。系统会识别用途、登记能力，仅关联 Skill 实际提供的资产，并保留卸载清单。':'Ask the workspace assistant to install a Skill using its GitHub URL. Only assets actually provided by the Skill are registered.'}</p>}
   {data.tasks.filter(task=>!['completed','cancelled'].includes(task.status)).slice(0,compact?2:5).map(task=><section key={task.id} className="cw-conversation-task-status" aria-label="Skill 安装进度">
    <strong>{task.source?.repository??'Skill'} · {task.status==='failed'?'安装未完成':'正在处理'}</strong>
    <p role="status">{task.failureReason??task.events[0]?.message??'等待执行服务接收'}</p>
    {task.events.length>1&&<details><summary>执行记录</summary><ul>{[...task.events].reverse().map((event,i)=><li key={i}>{event.message}</li>)}</ul></details>}
   </section>)}
   <div className="cw-skill-grid">{installed.map(item=>{const manifest=item.version!.manifest;return <article className="cw-skill-card" key={item.id}>
    <header><div><h2>{item.name}</h2><code>{manifest.source.commit.slice(0,8)}</code></div><Badge tone="success">已安装</Badge></header>
    <p>{manifest.analysis.description}</p>
    <small>上游声明的能力（实际可用性随任务验证）</small><div className="cw-asset-tags">{manifest.analysis.capabilities.map(capability=><Badge key={capability.id}>{capability.id}</Badge>)}</div>
    <p>{usableSkillPackageAssets(manifest).length ? <>{usableSkillPackageAssets(manifest).filter(asset=>asset.kind!=='motion').length} 个模板/风格 · {usableSkillPackageAssets(manifest).filter(asset=>asset.kind==='motion').length} 个动效</> : (zh?'通用 Skill · 不附带视觉资产':'General Skill · No visual assets')}</p>
    <details><summary>能力与安装关联清单</summary>
     <dl>{manifest.analysis.capabilities.map(capability=><div key={capability.id}><dt>{capability.description}</dt><dd>{capability.inputs.join('、')} → {capability.outputs.join('、')}</dd></div>)}</dl>
     <p>执行适配：{manifest.adapter==='instructions'?'由 Agent 加载说明；工具依赖需按任务验证':manifest.adapter}</p>
     <ul>{manifest.analysis.requirements.map(item=><li key={item}>{item}</li>)}</ul>
     <p>专属依赖：{manifest.dependencies.map(dep=>`${dep.name} ${dep.available?'已检测':'缺少'}`).join('、')}</p>
     <code>{item.version!.id}</code>
    </details>
    <div className="ms-row-actions"><a href={`https://github.com/${manifest.source.repository}/tree/${manifest.source.commit}/${manifest.entry}`} target="_blank" rel="noreferrer">上游 Skill</a>
     <Button size="sm" variant="ghost" onClick={()=>setUninstall(uninstall===item.id?null:item.id)}>卸载</Button></div>
    {uninstall===item.id&&<div className="cw-guidance-summary"><p>将停用本 Skill 的能力及 {manifest.assets.length} 项关联资产。已有作品锁定的资料会保留，共享依赖不删除。</p>
      <Button size="sm" onClick={()=>void remove(item.id)}>确认卸载关联内容</Button><Button size="sm" variant="ghost" onClick={()=>setUninstall(null)}>取消</Button></div>}
   </article>;})}</div>
  </>}
  {kind!=='skill'&&assets.length===0&&source!=='all'&&source!=='builtin'&&source!=='workspace'&&source!=='reference_extraction'&&<p className="cw-empty">{zh?'该来源下没有匹配资产，试试其他关键词。':'No matching assets for this source.'}</p>}
  {kind!=='skill'&&assets.length>0&&<><p className="cw-asset-count">{assets.length} 项来自已安装 Skill 的{kind==='motion'?'镜头动效配方':'模板与风格'} · 制作时锁定来源版本</p>
   <div className="cw-motion-grid">{assets.map(({asset,item})=><article key={item.id+asset.id} className="cw-motion-card">
    {asset.previewUrl&&<video controls playsInline preload="none" poster={item.version!.manifest.source.repository.toLowerCase()==='lemomo-ai/lemo-opuscar'&&asset.kind==='style'?`https://lemomo-ai.github.io/lemo-opuscar/media/thumb/${asset.id}-480.webp`:undefined} src={asset.previewUrl} aria-label={`${asset.name} · 上游参考样片`}/>}
    <div className="cw-motion-copy"><header><h2>{asset.name}</h2><span>{item.version!.manifest.source.commit.slice(0,8)}</span></header><p>{asset.description}</p>
     <small>{item.name} · {asset.previewUrl?'上游参考样片':'按该 Skill 的制作说明生成'}</small>
     <a href={`https://github.com/${item.version!.manifest.source.repository}/blob/${item.version!.manifest.source.commit}/${asset.sourcePath}`} target="_blank" rel="noreferrer">查看配方与源码</a>
    </div>
   </article>)}</div></>}
 </section>;
}
