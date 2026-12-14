'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { publicGitHubPage } from '@maxsocial/shared';
import { apiRequest } from '../../lib/api/client';
import { creatorBase, creatorCommand } from './creator-api';
import { Button, Select } from '../../ui/primitives';
import { GitHubMaterialCapture, isGitHubScreenshot } from './github-material-capture';
import { MaterialScreenshotPreview, screenshotPageLabel } from './material-screenshot-preview';

export type MaterialNeed = {
  id: string; shot: string; type: 'photo' | 'illustration' | 'screenshot' | 'screen_recording' | 'motion' | 'music' | 'sound' | 'voice' | 'other';
  description: string; method: 'search' | 'create' | 'user'; queries: string[]; draft?: string;
};
export type MaterialCandidate = { title: string; url: string; source?: string; license?: string; creator?: string };
export type MaterialResult = { need: MaterialNeed; libraryMatches?: Array<{versionId:string;filename:string}>; candidates: MaterialCandidate[]; unavailable?: boolean; pending?: boolean };
export type MaterialSearchRun = { requestId: string; query: string; candidates: MaterialCandidate[]; items: MaterialResult[] };
export type MaterialChoice = { requestId: string; needId: string; action: 'reference' | 'draft' | 'user' | 'provided'; candidateUrl?: string; licenseChecked?: boolean; note?: string; fileVersionId?: string; fileVersionIds?: string[] };

const types = ['photo', 'illustration', 'screenshot', 'screen_recording', 'motion', 'music', 'sound', 'voice', 'other'];
const names: Record<MaterialNeed['type'], [string, string]> = {
  photo: ['照片', 'Photo'], illustration: ['插图', 'Illustration'], screenshot: ['截图', 'Screenshot'],
  screen_recording: ['录屏', 'Screen recording'], motion: ['动效', 'Motion'], music: ['音乐', 'Music'],
  sound: ['音效', 'Sound'], voice: ['配音', 'Voice'], other: ['其他', 'Other']
};

export function MaterialPlanOverview({ plan, zh }: { plan: MaterialNeed[]; zh: boolean }) {
  const searches = plan.filter(({ method }) => method === 'search').length;
  const drafts = plan.filter(({ method }) => method === 'create').length;
  const githubContext = plan.some((need) => isGitHubScreenshot(need));
  const captures = plan.filter((need) => isGitHubScreenshot(need, githubContext)).length;
  const supplied = plan.length - searches - drafts - captures;
  const methodLabel = {
    search: zh ? '待搜索' : 'Awaiting search',
    create: zh ? '制作说明待确认' : 'Draft awaiting review',
    user: zh ? '待你提供' : 'Awaiting your material'
  };
  return (
    <section className="cw-material-search" aria-label={zh ? '逐镜头素材清单' : 'Material plan by shot'}>
      <header>
        <strong>{zh ? '素材需求已拆解' : 'Material plan ready'}</strong>
        <span>{zh ? `共 ${plan.length} 项` : `${plan.length} needs`}</span>
      </header>
      <p role="status">{zh
        ? `待检索 ${searches} 项 · 制作说明待确认 ${drafts} 项 · GitHub 可抓取 ${captures} 项 · 待你提供 ${supplied} 项`
        : `Awaiting search: ${searches} · Drafts awaiting review: ${drafts} · GitHub captures: ${captures} · Awaiting your material: ${supplied}`}</p>
      <div className="cw-material-search-items">{plan.map((need) => (
        <article key={need.id}>
          <header><strong>{need.shot} · {names[need.type][zh ? 0 : 1]}</strong>
            <span>{isGitHubScreenshot(need, githubContext) ? (zh ? '可自动截图' : 'Capture available') : methodLabel[need.method]}</span>
          </header>
          <p>{need.description}</p>
        </article>
      ))}</div>
    </section>
  );
}

export function parseMaterialPlan(content: string): MaterialNeed[] | null {
  const source = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? content.trim();
  let value: unknown;
  try { value = JSON.parse(source); } catch { return null; }
  const rows = (value as { items?: unknown })?.items;
  if (!Array.isArray(rows) || !rows.length || rows.length > 24) return null;
  const result: MaterialNeed[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') return null;
    const item = row as Record<string, unknown>;
    if (typeof item.id !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(item.id) || result.some((entry) => entry.id === item.id)
      || typeof item.shot !== 'string' || !item.shot.trim() || item.shot.length > 100
      || !types.includes(String(item.type)) || typeof item.description !== 'string' || !item.description.trim() || item.description.length > 300
      || !['search', 'create', 'user'].includes(String(item.method)) || !Array.isArray(item.queries) || item.queries.length > 3
      || item.queries.some((query: unknown) => typeof query !== 'string' || !/^[a-z0-9][a-z0-9 -]{1,99}$/i.test(query))
      || (item.method === 'search' && !item.queries.length)
      || (item.method === 'search' && !['photo', 'illustration', 'screenshot'].includes(String(item.type)))
      || (item.draft !== undefined && (typeof item.draft !== 'string' || item.draft.length > 1000))) return null;
    result.push(item as MaterialNeed);
  }
  return result;
}

async function commons(query: string, signal: AbortSignal): Promise<MaterialCandidate[]> {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '5',
    prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName|Artist',
    format: 'json', formatversion: '2', origin: '*' }).toString();
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw Error('Commons unavailable');
  const data = await response.json() as { error?: unknown; query?: { pages?: Array<{ title: string; index?: number; imageinfo?: Array<{
    mime?: string; descriptionurl?: string; extmetadata?: { LicenseShortName?: { value?: string }; Artist?: { value?: string } }
  }> }> } };
  if (data.error) throw Error('Commons unavailable');
  return (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info?.mime?.startsWith('image/') || !info.descriptionurl?.startsWith('https://commons.wikimedia.org/')) return [];
    return [{ title: page.title.replace(/^File:/, '').slice(0, 500), url: info.descriptionurl.slice(0, 2000), source: 'Wikimedia Commons',
      license: info.extmetadata?.LicenseShortName?.value?.slice(0, 200),
      creator: info.extmetadata?.Artist?.value?.replace(/<[^>]*>/g, '').slice(0, 200) }];
  });
}

async function openverse(query: string, signal: AbortSignal): Promise<MaterialCandidate[]> {
  const url = new URL('https://api.openverse.org/v1/images/');
  url.search = new URLSearchParams({ q: query, page_size: '5' }).toString();
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]), credentials: 'omit' });
  if (!response.ok) throw Error('Openverse unavailable');
  const data = await response.json() as { results?: Array<{ title?: string; foreign_landing_url?: string;
    license?: string; license_version?: string; creator?: string; source?: string }> };
  return (data.results ?? []).flatMap((item) => item.foreign_landing_url?.startsWith('https://')
    ? [{ title: (item.title || query).slice(0, 500), url: item.foreign_landing_url.slice(0, 2000),
      source: (item.source || 'Openverse').slice(0, 100),
      license: [item.license, item.license_version].filter(Boolean).join(' ').slice(0, 200),
      creator: item.creator?.slice(0, 200) }] : []);
}

export async function findMaterial(need: MaterialNeed, signal: AbortSignal): Promise<MaterialResult> {
  if (need.method !== 'search' || !['photo', 'illustration', 'screenshot'].includes(need.type)) return { need, candidates: [] };
  let unavailable = false;
  for (const query of need.queries) {
    const responses = await Promise.allSettled([commons(query, signal), openverse(query, signal)]);
    unavailable ||= responses.some((response) => response.status === 'rejected');
    const candidates = new Map<string, MaterialCandidate>();
    for (const response of responses) if (response.status === 'fulfilled') for (const item of response.value) candidates.set(item.url, item);
    if (candidates.size) return { need, candidates: [...candidates.values()].slice(0, 5) };
  }
  return { need, candidates: [], unavailable };
}

export function MaterialPreparation({ requestId, plan, saved, choices, workspaceId, projectId, zh, disabled, githubSourceUrls = [], onResults, onChoice, onUpload, onContinue }: {
  requestId: string; plan: MaterialNeed[]; saved?: MaterialSearchRun; choices: MaterialChoice[]; workspaceId: string; projectId: string; zh: boolean; disabled: boolean;
  onResults: (run: MaterialSearchRun) => Promise<void>; onChoice: (choice: MaterialChoice) => Promise<void>;
  onUpload?: (file: File, githubSourceUrl?: string) => Promise<{ versionId: string }>;
  githubSourceUrls?: string[];
  onContinue?: () => void;
}) {
  const [results, setResults] = useState<MaterialResult[] | null>(saved?.items ?? null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [licenseChecked, setLicenseChecked] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [category, setCategory] = useState<'review' | 'captures' | 'inputs'>();
  const [previewId, setPreviewId] = useState<string>();
  const [inputId, setInputId] = useState<string>();
  const [selectedGitHubUrls, setSelectedGitHubUrls] = useState('');
  const [captureReplacement, setCaptureReplacement] = useState<Record<string, string>>({});
  const [savedLocally, setSavedLocally] = useState(Boolean(saved?.items));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savingChoiceId, setSavingChoiceId] = useState<string>();
  const [choiceErrorId, setChoiceErrorId] = useState<string>();
  const publish = useEffectEvent(onResults);
  const [library, setLibrary] = useState<Array<{versionId:string;version:{filename:string;contentType:string}}>|null>(null);
  useEffect(() => {
    let active = true;
    void apiRequest<Array<{versionId:string;version:{filename:string;contentType:string}}>>(`/workspaces/${workspaceId}/reusable-media`)
      .then(rows => { if(active) setLibrary(rows); }, () => { if(active) setLibrary([]); });
    return () => { active = false; };
  }, [workspaceId]);
  useEffect(() => {
    if (saved?.items || !library) return;
    const controller = new AbortController();
    setResults(plan.map((need) => ({ need, candidates: [], pending: true })));
    void (async () => {
      try {
        const items = await Promise.all(plan.map(async (need) => {
          const terms = need.queries.map(query => query.toLowerCase().split(/[ -]+/).filter(term => term.length > 2));
          const matches = need.method === 'search' && ['photo','illustration','screenshot'].includes(need.type)
            ? library.filter(asset => asset.version.contentType.startsWith('image/') &&
              terms.some(words => words.length > 0 && words.every(word => asset.version.filename.toLowerCase().includes(word)))).slice(0,5)
            : [];
          const item = matches.length
            ? { need, candidates: [], libraryMatches: matches.map(asset=>({versionId:asset.versionId,filename:asset.version.filename})) }
            : await findMaterial(need, AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]));
          if (!controller.signal.aborted) setResults((current) => current?.map((row) => row.need.id === need.id ? item : row) ?? null);
          return item;
        }));
        if (controller.signal.aborted) return;
        setResults(items);
        await publish({ requestId, query: 'per shot material search', candidates: [], items });
        setSavedLocally(true);
      } catch { if (!controller.signal.aborted) setError(zh ? '搜索结果未能保存。' : 'Could not save search results.'); }
    })();
    return () => controller.abort();
  }, [plan, requestId, saved?.items, zh, library]);
  const latest = new Map(choices.filter((choice) => choice.requestId === requestId).map((choice) => [choice.needId, choice]));
  const items = saved?.items ?? results;
  const canReview = Boolean(saved?.items || savedLocally);
  const prepared = items?.filter(({ need }) => need.method !== 'user') ?? [];
  const handled = prepared.filter(({ need }) => latest.has(need.id)).length;
  const githubContext = plan.some((need) => isGitHubScreenshot(need));
  const captures = items?.filter(({ need }) => isGitHubScreenshot(need, githubContext)) ?? [];
  const captured = captures.filter(({ need }) => latest.get(need.id)?.action === 'provided').length;
  const needsUser = items?.filter(({ need }) => !isGitHubScreenshot(need, githubContext)
    && (need.method === 'user' || ['user', 'provided'].includes(latest.get(need.id)?.action ?? ''))) ?? [];
  const suppliedCount = needsUser.filter(({ need }) => latest.get(need.id)?.action === 'provided').length;
  const reviewItems = prepared.filter(({ need }) => !needsUser.some(input => input.need.id === need.id));
  const reviewed = reviewItems.filter(({ need }) => latest.has(need.id)).length;
  const groups = [
    { id: 'review', title: zh ? '草稿与参考' : 'Drafts and references', total: reviewItems.length, done: reviewed },
    { id: 'captures', title: zh ? '网页截图' : 'Page screenshots', total: captures.length, done: captured },
    { id: 'inputs', title: zh ? '待补素材' : 'Materials to supply', total: needsUser.length, done: suppliedCount },
  ] as const;
  const current = category ?? groups.find(group => group.total > 0)?.id ?? 'review';
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  const complete = groups.reduce((sum, group) => sum + group.done, 0);
  const ready = Boolean(canReview && items && items.every((item) => !item.pending) && handled === prepared.length
    && captured === captures.length && suppliedCount === needsUser.length);
  async function decide(choice: MaterialChoice) {
    if (busy) return;
    setBusy(true);
    setSavingChoiceId(choice.needId);
    setChoiceErrorId(undefined);
    try {
      await onChoice(choice);
      if (choice.action === 'user') {
        setCategory('inputs');
        setInputId(choice.needId);
      }
    } catch {
      setChoiceErrorId(choice.needId);
    } finally {
      setSavingChoiceId(undefined);
      setBusy(false);
    }
  }
  async function provide(need: MaterialNeed) {
    setBusy(true); setError('');
    try {
      const file = files[need.id];
      const uploaded = file && onUpload ? await onUpload(file) : undefined;
      const versionId = uploaded?.versionId ?? latest.get(need.id)?.fileVersionId;
      const note = (notes[need.id] ?? latest.get(need.id)?.note ?? '').trim();
      await onChoice({ requestId, needId: need.id, action: 'provided',
        ...(versionId ? { fileVersionId: versionId } : {}),
        ...(note ? { note } : {}) });
      setInputId(undefined);
    } catch { setError(zh ? '素材未能保存，请重试。' : 'Could not save material. Retry.'); }
    finally { setBusy(false); }
  }
  async function retryNeed(need: MaterialNeed) {
    if (!items) return;
    setBusy(true); setError('');
    try {
      const next = await findMaterial(need, AbortSignal.timeout(12000));
      const updated = items.map((row) => row.need.id === need.id ? next : row);
      await onResults({ requestId, query: 'per shot material search', candidates: [], items: updated });
      setSavedLocally(true);
      setResults(updated);
      setSelected((old) => ({ ...old, [need.id]: '' }));
      setLicenseChecked((old) => ({ ...old, [need.id]: false }));
    } catch { setError(zh ? '该项搜索失败，请重试。' : 'Search failed for this item. Retry.'); }
    finally { setBusy(false); }
  }
  return <section className="cw-material-search" aria-label={zh ? '逐项素材准备' : 'Material preparation'}>
    {items && <>
      <p role="status">{zh ? `已处理 ${complete} / ${total} 项` : `${complete} / ${total} items handled`}</p>
      <div className="cw-material-filters" role="group" aria-label={zh ? '素材分类' : 'Material categories'}>
        {groups.map(group => <Button key={group.id} size="sm" aria-pressed={current === group.id}
          onClick={() => setCategory(group.id)}>
          {group.title} <small>{group.done}/{group.total}</small>
        </Button>)}
      </div>
    </>}
    {error && items && items.every((item) => !item.pending) && !canReview && <Button size="sm" variant="secondary"
      onClick={() => void publish({ requestId, query: 'per shot material search', candidates: [], items })
        .then(() => { setSavedLocally(true); setError(''); }).catch(() => setError(zh ? '保存失败，请重试。' : 'Save failed. Retry.'))}>
      {zh ? '重试保存搜索结果' : 'Retry saving results'}</Button>}
    {!items ? <p role="status">{zh ? '正在按镜头搜索素材…' : 'Searching materials by shot…'}</p> : <>
      <div hidden={current !== 'captures'}>
      <div className="cw-material-search-items">
        {!captures.length && <p>{zh ? '本次没有需要抓取的网页。' : 'This plan has no pages to capture.'}</p>}
        {onUpload && captured < captures.length && <details className="cw-material-details">
          <summary>{zh ? '修改截图来源' : 'Change screenshot sources'}</summary>
          <label className="ms-field">
          <span>{zh ? '已选定的 GitHub 仓库链接，每行一条' : 'Selected GitHub repository URLs, one per line'}</span>
          <textarea className="ms-textarea" rows={3} maxLength={1800} value={selectedGitHubUrls}
            placeholder={zh ? '可复用项目中的来源，或在此补充仓库链接' : 'Use project sources or enter repository URLs'}
            onChange={(event) => setSelectedGitHubUrls(event.target.value)} disabled={disabled} />
        </label></details>}
        {captures.map(({ need }) => {
          const choice = latest.get(need.id);
          const savedCount = choice?.fileVersionIds?.length ?? (choice?.fileVersionId ? 1 : 0);
          const savedPages = choice?.note?.split('\n') ?? [];
          const canReplace = canReview && onUpload && choice?.fileVersionIds?.length === savedPages.length
            && savedPages.length > 0 && savedPages.every(page => publicGitHubPage(page) === page);
          const replacement = captureReplacement[need.id];
          const versionIds = choice?.fileVersionIds ?? (choice?.fileVersionId ? [choice.fileVersionId] : []);
          const isPreviewing = previewId === need.id;
          const evidence = /readme|releases/i.test(need.description);
          return <article key={need.id}>
            <header><strong>{need.shot} · {evidence ? (zh ? '仓库核验图' : 'Repository evidence')
              : (zh ? '仓库首页' : 'Repository homepages')}</strong>
              <span>{savedCount ? (zh ? `已保存 ${savedCount} 张` : `${savedCount} saved`)
                : (zh ? '待抓取' : 'Ready to capture')}</span></header>
            {!savedCount && <p>{need.description}</p>}
            {choice?.action === 'provided' ? <>
              {versionIds.length > 0 && <Button size="sm" aria-expanded={isPreviewing}
                onClick={() => setPreviewId(isPreviewing ? undefined : need.id)}>
                {isPreviewing ? (zh ? '收起截图' : 'Hide screenshots') : (zh ? '查看截图' : 'View screenshots')}
              </Button>}
              {isPreviewing && current === 'captures' && <MaterialScreenshotPreview workspaceId={workspaceId}
                projectId={projectId} versionIds={versionIds} pages={savedPages} zh={zh}/>}
              {canReplace && isPreviewing && <details className="cw-material-details">
                <summary>{zh ? '重新抓取某一页' : 'Recapture a page'}</summary>
                <Select label={zh ? '选择要重新抓取的页面' : 'Page to recapture'} value={replacement ?? ''} disabled={disabled}
                  onChange={event => setCaptureReplacement(previous => ({ ...previous, [need.id]: event.target.value }))}>
                  <option value="">{zh ? '选择页面' : 'Select page'}</option>
                  {savedPages.map(page => <option key={page} value={page}>{screenshotPageLabel(page, zh)}</option>)}
                </Select>
                {replacement && <GitHubMaterialCapture key={replacement} need={need} sourceUrls={[]} selectedUrls="" replacement={replacement}
                  zh={zh} disabled={disabled} onUpload={onUpload} onSave={async ([version], [url]) => {
                    const index = savedPages.indexOf(replacement);
                    if (index < 0 || !choice.fileVersionIds) return;
                    const fileVersionIds = choice.fileVersionIds.map((id, i) => i === index ? version : id);
                    const note = savedPages.map((page, i) => i === index ? url : page).join('\n');
                    await onChoice({ requestId, needId: need.id, action: 'provided', fileVersionIds, note });
                    setCaptureReplacement(previous => ({ ...previous, [need.id]: '' }));
                  }} />}
              </details>}</>
              : onUpload && <GitHubMaterialCapture need={need} sourceUrls={githubSourceUrls} selectedUrls={selectedGitHubUrls}
                zh={zh} disabled={disabled || !canReview}
                onUpload={onUpload} onSave={async (fileVersionIds, urls) => {
                  await onChoice({ requestId, needId: need.id, action: 'provided', fileVersionIds, note: urls.join('\n').slice(0, 2000) });
                }} />}
          </article>;
        })}
      </div>
      </div>
      <div hidden={current !== 'review'}>
      <div className="cw-material-search-items">
        {!reviewItems.length && <p>{zh ? '本次没有需要确认的草稿或参考。' : 'This plan has no drafts or references to review.'}</p>}
        {reviewItems.map(({ need, candidates, unavailable, pending, libraryMatches = [] }) => {
        const choice = latest.get(need.id);
        const draftConfirmed = choice?.action === 'draft';
        return <article key={need.id}>
          <header><strong>{need.shot} · {names[need.type][zh ? 0 : 1]}</strong>
            <span>{draftConfirmed ? (zh ? '说明已确认' : 'Instructions approved') : choice ? (zh ? '已记录' : 'Saved') : (zh ? '待处理' : 'Pending')}</span>
          </header>
          <p className={need.method === 'create' ? 'cw-material-item-purpose' : undefined}>
            {need.method === 'create' ? need.description.split(/[，。；,;]/u, 1)[0] : need.description}
          </p>
          {libraryMatches.map(asset=><Button key={asset.versionId} size="sm" disabled={disabled||busy||!canReview}
            onClick={async()=>{
              setBusy(true);setError('');
              try {
                await creatorCommand(creatorBase(workspaceId,projectId)+'/library/actions',{action:'reuse_asset',versionId:asset.versionId},crypto.randomUUID());
                await onChoice({requestId,needId:need.id,action:'provided',fileVersionId:asset.versionId});
              } catch(error) { setError((error as Error).message); } finally { setBusy(false); }
            }}>{zh?'复用 · ':'Reuse · '}{asset.filename}</Button>)}
          {pending ? <p role="status">{zh ? '正在查找候选…' : 'Finding candidates…'}</p>
            : need.method === 'create' ? <details className="cw-material-details"><summary>{draftConfirmed
              ? (zh ? '查看制作说明' : 'View instructions') : (zh ? '查看并确认制作说明' : 'Review production instructions')}</summary>
            <p>{need.description}</p>
            {need.draft && <blockquote>{need.draft}</blockquote>}
            {draftConfirmed ? null : <Button size="sm" disabled={disabled || busy || !canReview} isLoading={savingChoiceId === need.id}
              onClick={() => void decide({ requestId, needId: need.id, action: 'draft' })}>
              {savingChoiceId === need.id ? (zh ? '正在确认…' : 'Approving…') : (zh ? '确认说明' : 'Approve instructions')}
            </Button>}
            {need.type === 'illustration' && <Button size="sm" variant="secondary" disabled={disabled||busy||!canReview}
              onClick={async()=>{
                setBusy(true);setError('');
                try {
                  const asset=await creatorCommand<{versionId:string}>(creatorBase(workspaceId,projectId)+'/library/generate-image',
                    {prompt:[need.description,need.draft].filter(Boolean).join('\n')},crypto.randomUUID(),180_000);
                  await onChoice({requestId,needId:need.id,action:'provided',fileVersionId:asset.versionId});
                } catch(error) {setError((error as Error).message);} finally {setBusy(false);}
              }}>{zh?'用 Atomflow 生成插图':'Generate illustration with Atomflow'}</Button>}
            {onUpload && ['photo', 'illustration', 'screenshot', 'screen_recording', 'motion'].includes(need.type) && <Button size="sm"
              variant="ghost" disabled={disabled || busy || !canReview} onClick={() => {
                void decide({ requestId, needId: need.id, action: 'user' });
              }}>{zh ? '关联完成的素材' : 'Attach finished material'}</Button>}
            </details> : candidates.length ? <>
            <div className="cw-material-candidates">{candidates.map((candidate) => <label key={candidate.url}>
              <input type="radio" name={`${requestId}-${need.id}`} disabled={disabled} checked={(selected[need.id] ?? choice?.candidateUrl) === candidate.url}
                onChange={() => { setSelected((old) => ({ ...old, [need.id]: candidate.url }));
                  setLicenseChecked((old) => ({ ...old, [need.id]: false })); }} />
              <span><a href={candidate.url} target="_blank" rel="noreferrer">{candidate.title}</a>
                <small>{candidate.source || 'Openverse'} · {candidate.license || (zh ? '许可待核对' : 'Check license')}{candidate.creator ? ` · ${candidate.creator}` : ''}</small></span>
            </label>)}</div><label className="cw-material-license"><input type="checkbox" disabled={disabled}
              checked={licenseChecked[need.id] ?? (selected[need.id] ? false : choice?.licenseChecked ?? false)}
              onChange={(event) => setLicenseChecked((old) => ({ ...old, [need.id]: event.target.checked }))} />
              {zh ? '已在来源页核对使用许可与署名要求' : 'Checked the source license and credit requirements'}</label>
            <Button size="sm" disabled={disabled || busy || !canReview || !(selected[need.id] ?? choice?.candidateUrl)
              || !(licenseChecked[need.id] ?? (selected[need.id] ? false : choice?.licenseChecked ?? false))}
              onClick={() => void decide({ requestId, needId: need.id, action: 'reference',
                candidateUrl: selected[need.id] ?? choice?.candidateUrl, licenseChecked: true })}>
                {zh ? '保存参考' : 'Save reference'}</Button></> : <p>{unavailable
            ? (zh ? '素材库暂不可用或没有匹配结果。' : 'Source unavailable or no matches.')
            : libraryMatches.length ? (zh ? '已找到库内素材。' : 'Found reusable media.') : (zh ? '没有匹配结果。' : 'No matches.')}</p>}
          {need.method === 'search' && !pending && <div className="ms-row-actions">
            <Button size="sm" variant="ghost" disabled={disabled || busy || !canReview} onClick={() => void retryNeed(need)}>
              {zh ? '重新搜索' : 'Search again'}</Button>
            <Button size="sm" variant="ghost" disabled={disabled || busy || !canReview} onClick={() => void decide({ requestId, needId: need.id, action: 'user' })}>
              {zh ? '改为我提供' : 'I will provide this'}</Button>
          </div>}
          {choiceErrorId === need.id && <p className="ms-inline-error" role="alert">{zh ? '此项未能保存，请重试。' : 'Could not save this item. Retry.'}</p>}
        </article>;
      })}</div>
      </div>
      <div hidden={current !== 'inputs'}>
        <div className="cw-material-search-items">
        {!needsUser.length && <p>{zh ? '本次没有需要补充的素材。' : 'No materials to supply.'}</p>}
        {needsUser.map(({ need }) => {
          const choice = latest.get(need.id);
          const supplied = choice?.action === 'provided';
          const expanded = inputId === need.id;
          const noteOnly = supplied && !choice.fileVersionId && !choice.fileVersionIds?.length;
          return <article key={need.id}>
            <header><strong>{need.shot} · {names[need.type][zh ? 0 : 1]}</strong>
              <span>{noteOnly ? (zh ? '方案已记录' : 'Plan saved')
                : supplied ? (zh ? '已提供' : 'Supplied') : (zh ? '待补充' : 'Missing')}</span></header>
            {!noteOnly && <p>{need.description}</p>}
            {supplied && choice.note && <details className="cw-material-details">
              <summary>{zh ? '查看已保存的素材说明' : 'View saved material notes'}</summary>
              <p className="cw-draft-review-note">{choice.note}</p>
            </details>}
            {onUpload && <Button size="sm" aria-expanded={expanded} onClick={() => setInputId(expanded ? undefined : need.id)}>
              {supplied ? (zh ? '更新素材' : 'Update material') : (zh ? '添加素材' : 'Add material')}
            </Button>}
            {expanded && <div className="ms-field">
              <label className="ms-field">
                <span>{zh ? '上传文件' : 'Upload file'}</span>
                <input type="file" disabled={disabled || busy || !canReview}
                  onChange={event => setFiles(old => ({ ...old, [need.id]: event.target.files?.[0] }))}/>
              </label>
              <label className="ms-field">
                <span>{zh ? '素材链接或说明' : 'Material link or notes'}</span>
                <textarea className="ms-textarea" rows={2} value={notes[need.id] ?? latest.get(need.id)?.note ?? ''}
                  onChange={event => setNotes(old => ({ ...old, [need.id]: event.target.value }))}/>
              </label>
              <Button size="sm" variant="primary" disabled={disabled || busy || !canReview || (!files[need.id] && !(notes[need.id] ?? latest.get(need.id)?.note ?? '').trim())}
                onClick={() => void provide(need)}>{zh ? '保存素材' : 'Save material'}</Button>
            </div>}
          </article>;
        })}
        </div>
      </div>
      {onContinue && <Button size="sm" variant="primary" disabled={disabled || !ready} onClick={onContinue}>
        {zh ? '打开制作配置' : 'Open production setup'}</Button>}
    </>}
    {error && <p className="ms-inline-error" role="alert">{error}</p>}
  </section>;
}
