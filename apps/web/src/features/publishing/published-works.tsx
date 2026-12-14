'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import type {ChannelPostView} from '@maxsocial/shared';
import {getCurrentUser,getStoredWorkspaceId,listPublishJobs} from '../../lib/api/client';
import {useI18n} from '../../lib/i18n/i18n-provider';
import {getProjectWorkspaceV1} from '../creator-projects/project-workspace-api';

type Published = {title:string;projectId:string;post:ChannelPostView};

/** Works with a recorded publication receipt, newest first. */
export function PublishedWorks(){
 const {locale}=useI18n();
 const text=(cn:string,en:string)=>locale==='zh-CN'?cn:en;
 const [items,setItems]=useState<Published[]|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{let live=true;void(async()=>{try{
  const user=await getCurrentUser();
  const w=(user.workspaces.find(item=>item.id===getStoredWorkspaceId())??user.workspaces[0])?.id;
  if(!w){if(live)setItems([]);return;}
  const jobs=await listPublishJobs(w);
  const ids=[...new Set(jobs.filter(job=>job.status==='published'&&job.publishedAt).map(job=>job.publishPackage.projectId).filter((id):id is string=>Boolean(id)))];
  const workspaces=await Promise.all(ids.map(id=>getProjectWorkspaceV1(w,id)));
  const works=new Map<string,Published>();
  for(const workspace of workspaces)for(const content of workspace.contents)for(const post of content.channelPosts){
   if(post.publication)works.set(post.publication.id,{title:content.name,projectId:content.id,post});
  }
  if(live)setItems([...works.values()].sort((a,b)=>b.post.publication!.publishedAt.localeCompare(a.post.publication!.publishedAt)));
 }catch(cause){if(live){setError((cause as Error).message);setItems([]);}}})();return()=>{live=false;};},[]);
 return <section className="cw-page" aria-label={text('已发布作品','Published works')}>
  <header className="cw-page-heading"><div><h2>{text('已发布作品','Published works')}</h2></div></header>
  {error&&<p role="alert">{error}</p>}
  {!items&&<p role="status">{text('正在加载发布记录…','Loading publications…')}</p>}
  {items&&!items.length&&!error&&<p className="cw-empty">{text('暂无有发布回执的作品。','No works with publication receipts.')}</p>}
  {items&&items.length>0&&<div className="cw-asset-list">{items.map(({title,projectId,post})=><article className="cw-asset-row" key={post.publication!.id}>
   <div className="cw-asset-copy"><h2>{title}</h2><p>{post.channel.platform} · {post.channel.accountName} · {new Date(post.publication!.publishedAt).toLocaleString(locale)}</p></div>
   {post.publication!.releaseUrl&&<a className="cw-asset-control" href={post.publication!.releaseUrl} target="_blank" rel="noreferrer">{text('查看发布','View publication')}</a>}
   <Link className="cw-asset-control" href={'/publishing?workId='+encodeURIComponent(projectId)}>{text('查看发布记录','View release record')}</Link>
  </article>)}</div>}
 </section>;
}
