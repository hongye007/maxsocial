'use client';
import {assetMatches,type AssetSourceOption} from './asset-filters';
import {AssetFilterBar} from './asset-filter-bar';
import {builtinFilmThemes,imageCreationPresetIds,motionAssets,motionCategories,motionEnergyTags,motionMediumTags,motionRoleTags} from '@maxsocial/shared';
import {ProductionQueue} from './production-queue';
import {CreatorHome} from './creator-home';
import {InspirationInbox} from './inspiration-inbox';
import {AssetThumbnail} from './asset-thumbnail';
import {TemplateCard,TemplatePreview,templateSearchText,type LibraryTemplateId} from './template-preview';
import {FilmThemeCard,FilmThemePreview,filmThemeSearchText} from './film-theme-gallery';
import {BuiltinSkillCatalog} from './builtin-skill-catalog';
import {CreationTemplateLibrary} from './creation-template-library';
import {SkillPackageLibrary} from './skill-package-library';
import {ExtractedVisualAssets} from './reference-extraction';
import {MotionLibrary} from './motion-library';
import {SoundLibrary} from './sound-library';
import Link from 'next/link';
import {Upload} from 'lucide-react';
import {useEffect,useRef,useState,type ClipboardEvent,type DragEvent} from 'react';
import {useI18n} from '../../lib/i18n/i18n-provider';
import {compressImageFileIfNeeded,extractClipboardFiles} from '../agents/pasted-text-attachment';
import {getApiBaseUrl,getCurrentUser,getStoredAuthToken,getStoredWorkspaceId,listContentProjects,listInspirationItems,listAgentTasks,apiRequest} from '../../lib/api/client';
import type {ContentProjectRecord,InspirationItemRecord,AgentTaskRecord} from '../../lib/api/client';
import {AssetPreview,type Media} from './asset-preview';
import {
 ALL_SUB_TAG_MAP,
 MEDIA_CATEGORIES,
 MEDIA_SUB_TAGS,
 groupCharacterAssets,
 inferCharacterGroupName,
 inferMediaCategory,
 inferMediaSubTag,
 loadTaxonomyOverrides,
 saveTaxonomyOverrides,
 subTagLabel,
 type AssetTaxonomyOverrideMap,
 type ConcreteMediaCategory,
 type MediaCategoryFilter,
 type MediaSubTag,
} from './media-taxonomy';
import {describeWorkspaceLoadFailure,WorkspaceLoadFeedback,WorkspaceLoadingState,type WorkspaceLoadFailure} from './workspace-load-feedback';
const assetTabs = [
 ['skill','Skill','Skill'], ['template','模板','Templates'], ['style','样式','Styles'], ['motion','动效','Motion'], ['sound','声音','Sound'], ['media','素材','Media'],
] as const;
type AssetTab = typeof assetTabs[number][0];
// Earlier tab ids still open the closest tab.
const tabAliases: Record<string, AssetTab> = { narration: 'skill', image: 'media', video: 'media', audio: 'sound' };
const soundFilters = [
 ['all','全部','All'], ['bgm','内置配乐','BGM'], ['sfx','动效拟音','SFX'], ['custom','自传音频','Custom'],
] as const;
type SoundFilter = typeof soundFilters[number][0];
const styleFilters = [
 ['all','全部','All'], ['video','视频样式','Video styles'], ['image','图文样式','Image styles'],
] as const;
type StyleFilter = typeof styleFilters[number][0];
const quickAllSubTags: readonly MediaSubTag[] = [
 'portrait', 'makeup_ref', 'pose_template', 'three_view', 'lookbook_ref', 'ref_video', 'ai_output', 'upscaled_delivery', 'product', 'scene_bg'
];

export function CreatorPages({page, openNew = false}:{page:'home'|'inbox'|'assets'|'queue'; openNew?: boolean}){
 const{locale}=useI18n(),zh=locale==='zh-CN',text=(cn:string,en:string)=>zh?cn:en;
 const[state,setState]=useState<{w:string;projects:ContentProjectRecord[];inbox:InspirationItemRecord[];tasks:AgentTaskRecord[]}|null>(null),[failure,setFailure]=useState<WorkspaceLoadFailure|null>(null),[retry,setRetry]=useState(0),[files,setFiles]=useState<Media[]>([]),[kind,setKind]=useState<AssetTab>('skill');
 useEffect(()=>{const category=new URLSearchParams(window.location.search).get('kind')??'';
  const tab=assetTabs.find(([id])=>id===category)?.[0]??tabAliases[category];if(page==='assets'&&tab)setKind(tab);},[page]);
 useEffect(()=>{let live=true;void(async()=>{try{const u=await getCurrentUser(),w=(u.workspaces.find(w=>w.id===getStoredWorkspaceId())??u.workspaces[0])?.id;if(!w)throw Error(text('请先创建工作区','Create a workspace first'));const[projects,inbox,tasks]=await Promise.all([listContentProjects(w),listInspirationItems(w),listAgentTasks(w)]);if(live)setState({w,projects,inbox,tasks});if(page==='assets'){
    const media=await apiRequest<Media[]>(`/workspaces/${w}/reusable-media`);
    if(live)setFiles(media);
   }}catch(e){if(live)setFailure(describeWorkspaceLoadFailure(e));}})();return()=>{live=false;};},[page,locale,retry]);
 if(failure)return <WorkspaceLoadFeedback failure={failure} onRetry={()=>{setFailure(null);setState(null);setRetry(value=>value+1);}}/>;
 if(!state)return <WorkspaceLoadingState/>;
 if(page==='home')return <CreatorHome workspaceId={state.w} projects={state.projects} inbox={state.inbox} tasks={state.tasks}/>;
 if(page==='inbox')return <InspirationInbox key={state.w} workspaceId={state.w} initialItems={state.inbox} openNew={openNew}/>;
 if(page==='assets')return <AssetLibrary workspaceId={state.w} files={files} kind={kind} setKind={setKind} onRefreshMedia={async()=>{const media=await apiRequest<Media[]>(`/workspaces/${state.w}/reusable-media`);setFiles(media);}}/>;
 return <ProductionQueue tasks={state.tasks} projects={state.projects} onRefresh={()=>setRetry(value=>value+1)}/>;
}

function AssetLibrary({workspaceId, files, kind, setKind, onRefreshMedia}: {
 workspaceId: string;
 files: Media[];
 kind: AssetTab;
 setKind: (kind: AssetTab) => void;
 onRefreshMedia: () => Promise<void>;
}) {
 const {locale}=useI18n();
 const zh=locale==='zh-CN';
 const text=(cn:string,en:string)=>zh?cn:en;
 const [source,setSource]=useState('all');
 const [packageSources,setPackageSources]=useState<AssetSourceOption[]>([]);
 const [assetQuery,setAssetQuery]=useState('');
 useEffect(()=>{if(!['all','builtin','reference_extraction'].includes(source)&&!packageSources.some(item=>item.id===source))setSource('all');},[kind,packageSources]);
 const [filter,setFilter]=useState<StyleFilter>('all');
 const [motionCategory,setMotionCategory]=useState('all'),[motionMedium,setMotionMedium]=useState('all'),[motionEnergy,setMotionEnergy]=useState('all'),[motionRole,setMotionRole]=useState('all');
 const [soundFilter,setSoundFilter]=useState<SoundFilter>('all');
 const [mediaCategory,setMediaCategory]=useState<MediaCategoryFilter>('all');
 const [mediaSubTag,setMediaSubTag]=useState<MediaSubTag|'all'>('all');
 const [characterViewMode,setCharacterViewMode]=useState<'grouped'|'flat'>('grouped');
 const [expandedCharacter,setExpandedCharacter]=useState<string|null>(null);
 const [taxonomyOverrides,setTaxonomyOverrides]=useState<AssetTaxonomyOverrideMap>({});
 const [editingTagVersionId,setEditingTagVersionId]=useState<string|null>(null);
 const [groupingVersionId,setGroupingVersionId]=useState<string|null>(null);
 const [groupInputValue,setGroupInputValue]=useState('');
 const [uploadCategory,setUploadCategory]=useState<ConcreteMediaCategory>('character');
 const [uploadDialogOpen,setUploadDialogOpen]=useState(false);
 const [uploadDragging,setUploadDragging]=useState(false);
 const [uploadingMedia,setUploadingMedia]=useState(false);
 const [uploadError,setUploadError]=useState('');
 const uploadInputRef=useRef<HTMLInputElement|null>(null);
 const uploadDialogRef=useRef<HTMLDialogElement|null>(null);
 const [query,setQuery]=useState('');
 const [preview,setPreview]=useState<Media|null>(null);
 const [renamingVersionId,setRenamingVersionId]=useState<string|null>(null);
 const [renameValue,setRenameValue]=useState('');
 const [renamingSaving,setRenamingSaving]=useState(false);
 const [renameError,setRenameError]=useState('');
 const [deletingAsset,setDeletingAsset]=useState<Media|null>(null);
 const [deletingBusy,setDeletingBusy]=useState(false);
 const [deleteError,setDeleteError]=useState('');
 const deleteDialogRef=useRef<HTMLDialogElement|null>(null);
 const [templatePreview,setTemplatePreview]=useState<LibraryTemplateId|null>(null);
 const [themePreview,setThemePreview]=useState<string|null>(null);

 useEffect(()=>{
  setTaxonomyOverrides(loadTaxonomyOverrides(workspaceId));
 },[workspaceId]);

 function updateAssetTaxonomy(versionId: string, patch: { subTag?: MediaSubTag; characterGroup?: string }) {
  setTaxonomyOverrides(prev => {
   const next: AssetTaxonomyOverrideMap = {
    ...prev,
    [versionId]: { ...(prev[versionId] ?? {}), ...patch }
   };
   saveTaxonomyOverrides(workspaceId, next);
   return next;
  });
 }

 function startRename(file: Media) {
  setRenamingVersionId(file.versionId);
  setRenameValue(file.version.filename);
  setRenameError('');
 }

 function cancelRename() {
  setRenamingVersionId(null);
  setRenameValue('');
  setRenameError('');
 }

 async function commitRename(file: Media) {
  const nextName = renameValue.trim();
  if (!nextName || nextName === file.version.filename) {
   cancelRename();
   return;
  }
  setRenamingSaving(true);
  setRenameError('');
  try {
   await apiRequest<{ fileId: string; versionId: string; filename: string }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/reusable-media/${encodeURIComponent(file.versionId)}`,
    { method: 'PATCH', body: { filename: nextName } }
   );
   await onRefreshMedia();
   cancelRename();
  } catch (error) {
   setRenameError(error instanceof Error ? error.message : text('重命名失败，请稍后重试。', 'Rename failed.'));
  } finally {
   setRenamingSaving(false);
  }
 }

 function requestDelete(file: Media) {
  setDeleteError('');
  setDeletingAsset(file);
 }

 function closeDeleteDialog() {
  if (deletingBusy) return;
  setDeletingAsset(null);
  setDeleteError('');
 }

 async function confirmDeleteAsset() {
  if (!deletingAsset || deletingBusy) return;
  setDeletingBusy(true);
  setDeleteError('');
  try {
   await apiRequest<{ ok: boolean; fileId: string; versionId: string }>(
    `/workspaces/${encodeURIComponent(workspaceId)}/reusable-media/${encodeURIComponent(deletingAsset.versionId)}`,
    { method: 'DELETE' }
   );
   if (preview?.versionId === deletingAsset.versionId) setPreview(null);
   if (renamingVersionId === deletingAsset.versionId) cancelRename();
   setDeletingAsset(null);
   await onRefreshMedia();
  } catch (error) {
   setDeleteError(error instanceof Error ? error.message : text('删除失败，请稍后重试。', 'Delete failed.'));
  } finally {
   setDeletingBusy(false);
  }
 }
 const videoStyles = filter === 'image' ? [] : builtinFilmThemes.filter(theme => assetMatches('builtin', filmThemeSearchText(theme), source, assetQuery));
 const imageStyles: LibraryTemplateId[] = filter === 'video' ? [] : imageCreationPresetIds.filter(id => assetMatches('builtin', templateSearchText(id), source, assetQuery));
 const validMediaFiles = files.filter(file => /^(image|video|audio)\//u.test(file.version.contentType));
 const categoryScopedMedia = validMediaFiles.filter(file =>
  mediaCategory === 'all' || inferMediaCategory(file, taxonomyOverrides) === mediaCategory
 );
 const subTagCounts = new Map<MediaSubTag, number>();
 for (const f of categoryScopedMedia) {
  const st = inferMediaSubTag(f, taxonomyOverrides);
  subTagCounts.set(st, (subTagCounts.get(st) ?? 0) + 1);
 }
 const availableSubTags: readonly MediaSubTag[] =
  mediaCategory === 'all'
   ? quickAllSubTags.filter(t => (subTagCounts.get(t) ?? 0) > 0)
   : MEDIA_SUB_TAGS[mediaCategory].map(item => item.id);

 const shownMedia = categoryScopedMedia
  .filter(file => {
   if (mediaSubTag !== 'all' && inferMediaSubTag(file, taxonomyOverrides) !== mediaSubTag) return false;
   const q = query.trim().toLocaleLowerCase();
   if (!q) return true;
   const groupName = inferCharacterGroupName(file, taxonomyOverrides).toLocaleLowerCase();
   const subLabel = subTagLabel(inferMediaSubTag(file, taxonomyOverrides), text).toLocaleLowerCase();
   return (
    file.version.filename.toLocaleLowerCase().includes(q) ||
    groupName.includes(q) ||
    subLabel.includes(q)
   );
  })
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

 const showCharacterGrouped = mediaCategory === 'character' && characterViewMode === 'grouped' && mediaSubTag === 'all';
 const characterGroups = showCharacterGrouped ? groupCharacterAssets(shownMedia, taxonomyOverrides) : [];
 const allCharacterGroupNames = Array.from(
  new Set(
   validMediaFiles
    .filter(f => inferMediaCategory(f, taxonomyOverrides) === 'character')
    .map(f => inferCharacterGroupName(f, taxonomyOverrides))
  )
 ).sort((a, b) => a.localeCompare(b, locale));

 useEffect(()=>{
  const dialog=uploadDialogRef.current;
  if(!dialog)return;
  if(uploadDialogOpen&&!dialog.open)dialog.showModal();
  if(!uploadDialogOpen&&dialog.open)dialog.close();
 },[uploadDialogOpen]);

 useEffect(()=>{
  const dialog=deleteDialogRef.current;
  if(!dialog)return;
  if(deletingAsset&&!dialog.open)dialog.showModal();
  if(!deletingAsset&&dialog.open)dialog.close();
 },[deletingAsset]);

 async function handleUploadLibraryFile(file: File | undefined) {
  if (!file) return;
  setUploadError('');
  setUploadingMedia(true);
  try {
   const prepared = await compressImageFileIfNeeded(file);
   const form = new FormData();
   form.append('file', prepared, prepared.name);
   form.append('category', uploadCategory);
   const token = getStoredAuthToken();
   const res = await fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/character-swap/library/upload`, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
    body: form
   });
   if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText.slice(0, 160) || `HTTP ${res.status}`);
   }
   await onRefreshMedia();
   setUploadDialogOpen(false);
  } catch (err) {
   setUploadError(err instanceof Error ? err.message : text('上传素材失败', 'Upload failed'));
  } finally {
   setUploadingMedia(false);
   setUploadDragging(false);
   if (uploadInputRef.current) uploadInputRef.current.value = '';
  }
 }
 function handleUploadPaste(event: ClipboardEvent<HTMLDialogElement>) {
  const pasted = extractClipboardFiles(event.clipboardData);
  if (pasted.length) {
   event.preventDefault();
   void handleUploadLibraryFile(pasted[0]);
  }
 }
 function handleUploadDrop(event: DragEvent<HTMLDivElement>) {
  event.preventDefault();
  setUploadDragging(false);
  const dropped = event.dataTransfer.files?.[0];
  if (dropped) void handleUploadLibraryFile(dropped);
 }
 const sourceOptions=[{value:'all',label:text('全部来源','All sources')},{value:'builtin',label:text('MaxSocial 内置','MaxSocial built-in')},
  {value:'reference_extraction',label:text('参考视频提取','Reference video')},...packageSources.map(item=>({value:item.id,label:item.name}))];
 return <section className="cw-page cw-assets">
  <header className="cw-page-heading">
   <div><h1>{text('资产库','Asset Library')}</h1></div>
   {kind==='media'&&<button type="button" className="ms-button ms-button--primary ms-button--sm" onClick={()=>{setUploadError('');if(mediaCategory!=='all')setUploadCategory(mediaCategory);setUploadDialogOpen(true);}}>
    <Upload size={14} aria-hidden="true"/>
    <span>{text('上传素材','Upload asset')}</span>
   </button>}
  </header>
  <div className="ms-trend-radar-tabs" role="tablist" aria-label={text('素材分类','Asset categories')}>
   {assetTabs.map(([value,cn,en])=><button key={value} type="button" role="tab" aria-selected={kind===value} onClick={()=>setKind(value)}>{text(cn,en)}</button>)}
  </div>
  {kind==='skill'&&<BuiltinSkillCatalog key={workspaceId} workspaceId={workspaceId}/>}
  {kind==='template'&&<CreationTemplateLibrary key={workspaceId} workspaceId={workspaceId}/>}
  {(kind==='style'||kind==='motion')&&<AssetFilterBar query={assetQuery} onQuery={setAssetQuery}
   placeholder={text('搜索名称、用途或关键词','Search names, purposes or keywords')}
   {...(kind==='style'?{segments:{label:text('按类型筛选','Filter by type'),value:filter,options:styleFilters.map(([value,cn,en])=>({value,label:text(cn,en)})),onChange:(value:string)=>setFilter(value as StyleFilter)}}:{})}
   selects={[{key:'source',label:text('来源','Source'),value:source,onChange:setSource,options:sourceOptions},
    ...(kind==='motion'&&['all','builtin'].includes(source)?[
     {key:'category',label:text('分类','Category'),value:motionCategory,options:[{value:'all',label:text('全部 6 大类','All 6 categories')},...motionCategories.map(([value,cn,en])=>({value,label:text(cn,en)}))],onChange:(value:string)=>{setMotionCategory(value);setSource('builtin');}},
     {key:'medium',label:text('载体','Medium'),value:motionMedium,options:[{value:'all',label:text('全部载体','All media')},...motionMediumTags.map(([value,cn,en])=>({value,label:text(cn,en)}))],onChange:(value:string)=>{setMotionMedium(value);setSource('builtin');}},
     {key:'energy',label:text('节奏','Energy'),value:motionEnergy,options:[{value:'all',label:text('全部节奏','All energy')},...motionEnergyTags.map(([value,cn,en])=>({value,label:text(cn,en)}))],onChange:(value:string)=>{setMotionEnergy(value);setSource('builtin');}},
     {key:'role',label:text('角色','Role'),value:motionRole,options:[{value:'all',label:text('全部角色','All roles')},...motionRoleTags.map(([value,cn,en])=>({value,label:text(cn,en)}))],onChange:(value:string)=>{setMotionRole(value);setSource('builtin');}}
    ]:[])]}
   hasFilters={source!=='all'||Boolean(assetQuery)||kind==='style'&&filter!=='all'||kind==='motion'&&(motionCategory!=='all'||motionMedium!=='all'||motionEnergy!=='all'||motionRole!=='all')} onReset={()=>{setSource('all');setAssetQuery('');setFilter('all');setMotionCategory('all');setMotionMedium('all');setMotionEnergy('all');setMotionRole('all');}}/>}
  {kind==='style'&&<>
   {(source==='all'||source==='builtin')&&videoStyles.length>0&&<>
    <p className="cw-asset-count" role="status">MaxSocial Motion · {text(`${videoStyles.length} 套视频视觉样式，支持动态图表、矢量图标与主题插图`,`${videoStyles.length} video visual styles with charts, icons, and theme artwork`)}</p>
    <div className="cw-template-grid">
     {videoStyles.map(theme=><FilmThemeCard key={theme.id} theme={theme} text={text} onOpen={()=>setThemePreview(theme.id)}/>)}
    </div>
   </>}
   {(source==='all'||source==='builtin')&&imageStyles.length>0&&<>
    <p className="cw-asset-count" role="status">MaxSocial · {text(`${imageStyles.length} 套图文排版样式`,`${imageStyles.length} image layout styles`)}</p>
    <div className="cw-template-grid">
     {imageStyles.map(id=><TemplateCard key={id} id={id} text={text} onOpen={()=>setTemplatePreview(id)}/>)}
    </div>
   </>}
   {filter!=='image'&&<>
    <ExtractedVisualAssets workspaceId={workspaceId} kind="style" source={source} query={assetQuery}/>
    <SkillPackageLibrary workspaceId={workspaceId} zh={zh} kind="style" source={source} query={assetQuery} onSourcesChange={setPackageSources}/>
   </>}
   {themePreview&&<FilmThemePreview key={themePreview} themeId={themePreview} text={text} zh={zh} onClose={()=>setThemePreview(null)}/>}
   {templatePreview&&<TemplatePreview key={templatePreview} id={templatePreview} text={text} onClose={()=>setTemplatePreview(null)}/>}
  </>}
  {kind==='motion'&&<>
   {(source==='all'||source==='builtin')&&<p className="cw-asset-count">{text(`写稿时 AI 会按口播自动选用动效 · 共 ${motionAssets.length} 种（6 大类）· 预览为中性实验台，出片自动适配所选视频样式`,`AI selects motions automatically from narration · ${motionAssets.length} motions across 6 categories · Neutral Lab preview, auto-adapts to active style`)}</p>}
   {(source==='all'||source==='builtin')&&<MotionLibrary zh={zh} query={assetQuery} category={motionCategory} medium={motionMedium} energy={motionEnergy} role={motionRole}/>}
   <ExtractedVisualAssets workspaceId={workspaceId} kind="motion" source={source} query={assetQuery}/>
   <SkillPackageLibrary workspaceId={workspaceId} zh={zh} kind="motion" source={source} query={assetQuery} onSourcesChange={setPackageSources}/>
  </>}
  {kind==='sound'&&<>
   <AssetFilterBar query={assetQuery} onQuery={setAssetQuery}
    placeholder={text('搜索配乐、音效或对应动效','Search BGM, SFX cues or matched motions')}
    segments={{label:text('声音类型','Sound type'),value:soundFilter,options:soundFilters.map(([value,cn,en])=>({value,label:text(cn,en)})),onChange:(value:string)=>setSoundFilter(value as SoundFilter)}}
    hasFilters={Boolean(assetQuery)||soundFilter!=='all'}
    onReset={()=>{setAssetQuery('');setSoundFilter('all');}}/>
   <SoundLibrary zh={zh} query={assetQuery} section={soundFilter}
    customAudioFiles={files.filter(file=>file.version.contentType.startsWith('audio/'))}
    onPreviewCustom={setPreview}/>
   {preview&&<AssetPreview key={preview.id} file={preview} workspaceId={workspaceId} locale={locale} text={text} onClose={()=>setPreview(null)}/>}
  </>}
  {kind==='media'&&(()=>{
   const renderMediaCard = (file: Media) => {
    const version=file.version;
    const isAudio=version.contentType.startsWith('audio/');
    const isVideo=version.contentType.startsWith('video/');
    const isImage=version.contentType.startsWith('image/');
    const cat=inferMediaCategory(file,taxonomyOverrides);
    const subTag=inferMediaSubTag(file,taxonomyOverrides);
    const groupName=cat==='character'?inferCharacterGroupName(file,taxonomyOverrides):'';
    const isEditingTag=editingTagVersionId===file.versionId;
    const isGrouping=groupingVersionId===file.versionId;
    return <article key={file.id} style={{display:'flex',flexDirection:'column',gap:6}}>
     <button type="button" className="cw-asset-card" onClick={()=>setPreview(file)}>
      {isAudio?<span className="cw-asset-media-mark" aria-hidden="true">♫</span>:
       <AssetThumbnail key={workspaceId+':'+file.versionId} workspaceId={workspaceId} fileId={file.fileId}
        versionId={file.versionId} referenceId={file.id} video={isVideo} label=""/>}
      <span className="cw-asset-card-copy">
       <strong>{version.filename}</strong>
       <span style={{display:'inline-flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
        <span style={{display:'inline-block',padding:'1px 7px',borderRadius:999,fontSize:11,fontWeight:600,background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent, #059669)'}}>
         {subTagLabel(subTag,text)}
        </span>
        {cat==='character'&&groupName&&<span style={{fontSize:11,color:'var(--color-text-muted)'}}>{groupName}</span>}
       </span>
       <time dateTime={file.createdAt}>{text('入库','Added')} · {new Date(file.createdAt).toLocaleDateString(locale)}</time>
      </span>
     </button>
     {isEditingTag&&(
      <div style={{display:'flex',flexWrap:'wrap',gap:4,padding:'6px 8px',borderRadius:'var(--radius-sm)',border:'1px solid var(--color-border)',background:'var(--color-surface)'}}>
       {MEDIA_SUB_TAGS[cat].map(def=>{
        const active=def.id===subTag;
        return <button key={def.id} type="button" className="cw-asset-control"
         style={active?{borderColor:'var(--color-accent)',color:'var(--color-accent)',fontWeight:600}:undefined}
         onClick={()=>{updateAssetTaxonomy(file.versionId,{subTag:def.id});setEditingTagVersionId(null);}}>
         {text(def.cn,def.en)}
        </button>;
       })}
       <button type="button" className="cw-asset-control" onClick={()=>setEditingTagVersionId(null)}>{text('取消','Cancel')}</button>
      </div>
     )}
     {isGrouping&&cat==='character'&&(
      <form onSubmit={e=>{e.preventDefault();const v=groupInputValue.trim();if(v){updateAssetTaxonomy(file.versionId,{characterGroup:v});}setGroupingVersionId(null);}}
       style={{display:'flex',flexDirection:'column',gap:6,padding:'6px 8px',borderRadius:'var(--radius-sm)',border:'1px solid var(--color-border)',background:'var(--color-surface)'}}>
       <div style={{display:'flex',flexWrap:'wrap',gap:4}}>
        {allCharacterGroupNames.slice(0,8).map(name=>(
         <button key={name} type="button" className="cw-asset-control"
          onClick={()=>{updateAssetTaxonomy(file.versionId,{characterGroup:name});setGroupingVersionId(null);}}>
          {name}
         </button>
        ))}
       </div>
       <div style={{display:'flex',gap:6}}>
        <input type="text" value={groupInputValue} autoFocus maxLength={40}
         placeholder={text('输入角色名（如 苏瑶、糖糖）','Character name')}
         onChange={e=>setGroupInputValue(e.target.value)}
         style={{flex:1,minWidth:0,padding:'4px 8px',fontSize:12,borderRadius:'var(--radius-sm)',border:'1px solid var(--color-border)',background:'var(--color-bg)',color:'var(--color-text)'}}/>
        <button type="submit" className="cw-asset-control">{text('归入','Save')}</button>
        <button type="button" className="cw-asset-control" onClick={()=>setGroupingVersionId(null)}>{text('取消','Cancel')}</button>
       </div>
      </form>
     )}
     {renamingVersionId===file.versionId?(
      <form onSubmit={e=>{e.preventDefault();void commitRename(file);}}
       style={{display:'flex',flexDirection:'column',gap:6,padding:'6px 2px'}}>
       <input type="text" value={renameValue} autoFocus maxLength={160} disabled={renamingSaving}
        aria-label={text('新素材名称','New asset name')}
        onChange={e=>setRenameValue(e.target.value)}
        onKeyDown={e=>{if(e.key==='Escape')cancelRename();}}
        style={{width:'100%',padding:'6px 10px',fontSize:13,borderRadius:'var(--radius-sm)',border:'1px solid var(--color-border)',background:'var(--color-surface)',color:'var(--color-text)'}}/>
       <div style={{display:'flex',gap:6}}>
        <button type="submit" className="cw-asset-control" disabled={renamingSaving}>
         {renamingSaving?text('保存中…','Saving…'):text('保存','Save')}
        </button>
        <button type="button" className="cw-asset-control" disabled={renamingSaving} onClick={cancelRename}>
         {text('取消','Cancel')}
        </button>
       </div>
       {renameError&&<p className="ms-inline-error" role="alert" style={{margin:0,fontSize:12}}>{renameError}</p>}
      </form>
     ):(
      <div style={{display:'flex',flexWrap:'wrap',gap:6,padding:'0 2px'}}>
       <button type="button" className="cw-asset-control" onClick={()=>startRename(file)}>{text('重命名','Rename')}</button>
       <button type="button" className="cw-asset-control" onClick={()=>{setEditingTagVersionId(isEditingTag?null:file.versionId);setGroupingVersionId(null);}}>{text('改标签','Tag')}</button>
       {cat==='character'&&<button type="button" className="cw-asset-control" onClick={()=>{setGroupingVersionId(isGrouping?null:file.versionId);setGroupInputValue(groupName);setEditingTagVersionId(null);}}>{text('归角色','Group')}</button>}
       <button type="button" className="cw-asset-control" onClick={()=>requestDelete(file)}>{text('删除','Delete')}</button>
       {isImage&&<>
        {subTag!=='three_view'&&<Link className="cw-asset-control" href={`/character-swap?tool=sheet&assetVersionId=${encodeURIComponent(file.versionId)}`}>{text('生成三视图','3-View')}</Link>}
        <Link className="cw-asset-control" href={`/character-swap?tool=swap&sheetVersionId=${encodeURIComponent(file.versionId)}`}>{text('角色替换','Swap')}</Link>
        <Link className="cw-asset-control" href={`/character-swap?tool=motion&refVersionId=${encodeURIComponent(file.versionId)}`}>{text('人物复刻','Replicate')}</Link>
       </>}
       {isVideo&&<>
        {subTag!=='ai_output'&&subTag!=='upscaled_delivery'&&<>
         <Link className="cw-asset-control" href={`/character-swap?tool=swap&videoVersionId=${encodeURIComponent(file.versionId)}`}>{text('角色替换','Swap')}</Link>
         <Link className="cw-asset-control" href={`/character-swap?tool=motion&videoVersionId=${encodeURIComponent(file.versionId)}`}>{text('人物复刻','Replicate')}</Link>
        </>}
        <Link className="cw-asset-control" href={`/character-swap?tool=upscale&videoVersionId=${encodeURIComponent(file.versionId)}`}>{text('2K 超分','2K Upscale')}</Link>
       </>}
       {isAudio&&<span style={{fontSize:12,color:'var(--color-text-muted)'}}>{text('可在作品声音设置中选为自定义 BGM','Usable as custom BGM in projects')}</span>}
      </div>
     )}
    </article>;
   };
   return <>
   <AssetFilterBar query={query} onQuery={setQuery} placeholder={text('搜索素材名称、角色或标签','Search name, character or tag')} count={shownMedia.length}
    segments={{label:text('业务分类','Category'),value:mediaCategory,options:MEDIA_CATEGORIES.map(([value,cn,en])=>({value,label:text(cn,en)})),onChange:(value:string)=>{setMediaCategory(value as MediaCategoryFilter);setMediaSubTag('all');setExpandedCharacter(null);}}}
    hasFilters={Boolean(query)||mediaCategory!=='all'||mediaSubTag!=='all'} onReset={()=>{setQuery('');setMediaCategory('all');setMediaSubTag('all');setExpandedCharacter(null);}}/>
   {(availableSubTags.length>0||mediaCategory==='character')&&(
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',margin:'10px 0 14px'}}>
     <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}} role="tablist" aria-label={text('细分标签','Sub-tags')}>
      <button type="button" className="cw-asset-control"
       style={mediaSubTag==='all'?{borderColor:'var(--color-accent)',background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent)',fontWeight:600}:undefined}
       onClick={()=>setMediaSubTag('all')}>
       {text('全部','All')} ({categoryScopedMedia.length})
      </button>
      {availableSubTags.map(tagId=>{
       const def=ALL_SUB_TAG_MAP[tagId];
       const cnt=subTagCounts.get(tagId)??0;
       const active=mediaSubTag===tagId;
       return <button key={tagId} type="button" className="cw-asset-control"
        style={active?{borderColor:'var(--color-accent)',background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent)',fontWeight:600}:undefined}
        onClick={()=>setMediaSubTag(active?'all':tagId)}>
        {text(def.cn,def.en)} ({cnt})
       </button>;
      })}
     </div>
     {mediaCategory==='character'&&mediaSubTag==='all'&&(
      <div style={{display:'inline-flex',gap:4,padding:2,borderRadius:'var(--radius-sm)',border:'1px solid var(--color-border)',background:'var(--color-surface)'}}>
       <button type="button" className="cw-asset-control"
        style={characterViewMode==='grouped'?{borderColor:'var(--color-accent)',background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent)',fontWeight:600}:{borderColor:'transparent'}}
        onClick={()=>setCharacterViewMode('grouped')}>
        {text('按角色分组','By Character')}
       </button>
       <button type="button" className="cw-asset-control"
        style={characterViewMode==='flat'?{borderColor:'var(--color-accent)',background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent)',fontWeight:600}:{borderColor:'transparent'}}
        onClick={()=>{setCharacterViewMode('flat');setExpandedCharacter(null);}}>
        {text('平铺全部','Flat Grid')}
       </button>
      </div>
     )}
    </div>
   )}
   {uploadDialogOpen&&<dialog ref={uploadDialogRef} className="cw-asset-dialog" aria-label={text('上传素材至资产库','Upload asset to library')}
    onClose={()=>setUploadDialogOpen(false)} onPaste={handleUploadPaste}
    onClick={e=>{if(e.target===e.currentTarget)setUploadDialogOpen(false);}}>
    <div className="cw-asset-dialog-content" style={{maxWidth:540}}>
     <header>
      <div className="cw-template-dialog-heading">
       <h2>{text('上传素材至资产库','Upload to Asset Library')}</h2>
      </div>
      <button type="button" className="cw-asset-control" onClick={()=>setUploadDialogOpen(false)}>{text('关闭','Close')}</button>
     </header>
     <div style={{display:'flex',flexDirection:'column',gap:16,padding:'18px 22px 22px'}}>
      <div>
       <p style={{fontSize:13,fontWeight:600,marginBottom:8}}>{text('1. 选择素材分类','1. Choose asset category')}</p>
       <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:8}}>
        {([
         ['character','人物资产','Character','人像 / 三视图 / 穿搭参考图','Portraits, 3-view sheets & lookbooks'],
         ['footage','视频素材','Videos','参考视频 / 实拍原片 / AI 成片','Ref videos, live clips & AI outputs'],
         ['brand_media','产品与场景','Products & Scenes','产品图 / 场景背景 / 品牌贴片','Products, scenes & brand overlays'],
         ['audio','音频 / BGM','Audio / BGM','音色样本 / 配音口播 / BGM','Voice samples, voiceovers & BGM']
        ] as const).map(([val,cn,en,subCn,subEn])=>{
         const active=uploadCategory===val;
         return <button key={val} type="button" onClick={()=>setUploadCategory(val)}
          style={{textAlign:'left',padding:'10px 12px',borderRadius:'var(--radius-md)',border:`1.5px solid ${active?'var(--color-accent)':'var(--color-border)'}`,background:active?'var(--color-accent-soft, var(--color-surface))':'var(--color-surface)',cursor:'pointer'}}>
          <strong style={{display:'block',fontSize:13}}>{text(cn,en)}</strong>
          <span style={{display:'block',fontSize:12,color:'var(--color-text-muted)',marginTop:2}}>{text(subCn,subEn)}</span>
         </button>;
        })}
       </div>
      </div>
      <div>
       <p style={{fontSize:13,fontWeight:600,marginBottom:8}}>{text('2. 选择、拖拽或直接粘贴文件','2. Pick, drop, or paste a file')}</p>
       <input ref={uploadInputRef} type="file" accept="image/*,video/*,audio/*" style={{display:'none'}} onChange={e=>void handleUploadLibraryFile(e.target.files?.[0])}/>
       <div onDragOver={e=>{e.preventDefault();setUploadDragging(true);}} onDragLeave={()=>setUploadDragging(false)} onDrop={handleUploadDrop}
        onClick={()=>!uploadingMedia&&uploadInputRef.current?.click()}
        style={{padding:'28px 18px',textAlign:'center',borderRadius:'var(--radius-md)',border:`1.5px dashed ${uploadDragging?'var(--color-accent)':'var(--color-border)'}`,background:'var(--color-bg)',cursor:uploadingMedia?'wait':'pointer'}}>
        <p style={{fontSize:14,fontWeight:600,marginBottom:4}}>
         {uploadingMedia ? text('正在压缩并上传…','Compressing & uploading…') : text('点击选择文件、拖入此处，或按 ⌘V / Ctrl+V 粘贴','Click to browse, drop here, or press ⌘V / Ctrl+V to paste')}
        </p>
        <p style={{fontSize:12,color:'var(--color-text-muted)'}}>
         {text('支持图片、视频与音频 · 大图将自动无损级压缩后入库，可在工具库与作品中复用','Supports image, video & audio · Large images auto-compress before upload')}
        </p>
       </div>
      </div>
      {uploadError&&<p className="ms-inline-error" role="alert">{uploadError}</p>}
     </div>
    </div>
   </dialog>}
   {showCharacterGrouped?(
    <div style={{display:'flex',flexDirection:'column',gap:16}}>
     <div className="cw-asset-media-grid">
      {characterGroups.map(group=>{
       const isExpanded=expandedCharacter===group.name;
       const summaryParts=[
        group.portraits.length?text(`${group.portraits.length} 人像`,`${group.portraits.length} portrait`):'',
        group.sheets.length?text(`${group.sheets.length} 三视图`,`${group.sheets.length} sheets`):'',
        group.others.length?text(`${group.others.length} 穿搭/服装`,`${group.others.length} refs`):''
       ].filter(Boolean).join(' · ');
       const primary=group.primary;
       const defaultSheet=group.sheets[0]??primary;
       return <article key={group.name} style={{display:'flex',flexDirection:'column',gap:6}}>
        <button type="button" className="cw-asset-card"
         style={isExpanded?{borderColor:'var(--color-accent)',boxShadow:'0 0 0 1px var(--color-accent)'}:undefined}
         onClick={()=>setExpandedCharacter(isExpanded?null:group.name)}>
         <AssetThumbnail key={workspaceId+':'+primary.versionId} workspaceId={workspaceId} fileId={primary.fileId}
          versionId={primary.versionId} referenceId={primary.id} video={false} label=""/>
         <span className="cw-asset-card-copy">
          <strong>{group.name}</strong>
          <span style={{display:'inline-flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
           <span style={{display:'inline-block',padding:'1px 7px',borderRadius:999,fontSize:11,fontWeight:600,background:'var(--color-accent-soft, rgba(16,185,129,0.12))',color:'var(--color-accent, #059669)'}}>
            {summaryParts||text(`${group.all.length} 项`,`${group.all.length} items`)}
           </span>
          </span>
          <time dateTime={group.latestCreatedAt}>{text('最近更新','Updated')} · {new Date(group.latestCreatedAt).toLocaleDateString(locale)}</time>
         </span>
        </button>
        <div style={{display:'flex',flexWrap:'wrap',gap:6,padding:'0 2px'}}>
         <button type="button" className="cw-asset-control" onClick={()=>setExpandedCharacter(isExpanded?null:group.name)}>
          {isExpanded?text('收起资产','Collapse'):text(`展开全部 (${group.all.length})`,`Expand (${group.all.length})`)}
         </button>
         <Link className="cw-asset-control" href={`/character-swap?tool=sheet&assetVersionId=${encodeURIComponent(primary.versionId)}`}>{text('生成新三视图','New 3-View')}</Link>
         <Link className="cw-asset-control" href={`/character-swap?tool=motion&refVersionId=${encodeURIComponent(defaultSheet.versionId)}`}>{text('人物复刻','Replicate')}</Link>
         <Link className="cw-asset-control" href={`/character-swap?tool=swap&sheetVersionId=${encodeURIComponent(defaultSheet.versionId)}`}>{text('角色替换','Swap')}</Link>
        </div>
       </article>;
      })}
     </div>
     {expandedCharacter&&(()=>{
      const activeGroup=characterGroups.find(g=>g.name===expandedCharacter);
      if(!activeGroup)return null;
      return <section style={{padding:'16px 18px',borderRadius:'var(--radius-md)',border:'1px solid var(--color-border)',background:'var(--color-surface)'}}>
       <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:12,flexWrap:'wrap'}}>
        <div>
         <strong style={{fontSize:15}}>{activeGroup.name}</strong>
         <span style={{marginLeft:10,fontSize:12,color:'var(--color-text-muted)'}}>
          {text(`共 ${activeGroup.all.length} 项人物资产（基准人像 + 衍生三视图 / 穿搭图）`,`${activeGroup.all.length} character assets (portrait + sheets / lookbooks)`)}
         </span>
        </div>
        <button type="button" className="cw-asset-control" onClick={()=>setExpandedCharacter(null)}>{text('收起','Collapse')}</button>
       </div>
       <div className="cw-asset-media-grid">
        {activeGroup.all.map(renderMediaCard)}
       </div>
      </section>;
     })()}
    </div>
   ):(
    <div className="cw-asset-media-grid">
     {shownMedia.map(renderMediaCard)}
    </div>
   )}
   {preview&&<AssetPreview key={preview.id} file={preview} workspaceId={workspaceId} locale={locale} text={text} onClose={()=>setPreview(null)}/>}
   {deletingAsset&&<dialog ref={deleteDialogRef} className="cw-asset-dialog" aria-label={text('确认删除素材','Confirm asset deletion')}
    onCancel={e=>{if(deletingBusy)e.preventDefault();}}
    onClose={closeDeleteDialog}
    onClick={e=>{if(e.target===e.currentTarget)closeDeleteDialog();}}>
    <div className="cw-asset-dialog-content" style={{maxWidth:440}}>
     <header>
      <div className="cw-template-dialog-heading">
       <h2>{text('确认删除素材','Delete asset')}</h2>
      </div>
      <button type="button" className="cw-asset-control" disabled={deletingBusy} onClick={closeDeleteDialog}>{text('关闭','Close')}</button>
     </header>
     <div style={{display:'flex',flexDirection:'column',gap:16,padding:'18px 22px 22px'}}>
      <p style={{margin:0,fontSize:14,lineHeight:1.6}}>
       {text(`确定要从工作区资产库删除「${deletingAsset.version.filename}」吗？`,`Remove "${deletingAsset.version.filename}" from the workspace asset library?`)}
      </p>
      <p style={{margin:0,fontSize:13,color:'var(--color-text-muted)',lineHeight:1.5}}>
       {text('删除后该素材将不再出现在资产库和工具选择器中，已在作品中引用的历史记录不受影响。','It will no longer appear in the asset library or tool pickers. Historical project references remain intact.')}
      </p>
      {deleteError&&<p className="ms-inline-error" role="alert" style={{margin:0}}>{deleteError}</p>}
      <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
       <button type="button" className="ms-button ms-button--ghost ms-button--sm" disabled={deletingBusy} onClick={closeDeleteDialog}>
        {text('取消','Cancel')}
       </button>
       <button type="button" className="ms-button ms-button--danger ms-button--sm" disabled={deletingBusy} onClick={()=>void confirmDeleteAsset()}>
        {deletingBusy?text('删除中…','Deleting…'):text('确认删除','Delete')}
       </button>
      </div>
     </div>
    </div>
   </dialog>}
   {!shownMedia.length&&<p className="cw-empty">{text('暂无符合条件的素材。','No matching assets.')}</p>}
  </>;
  })()}
 </section>;
}
