'use client';

import Image from 'next/image';
import { Archive, Download, FileText, Film, Folder, Image as ImageIcon, Music, Plus, Search, Settings2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiRequest, getApiBaseUrl, getStoredAuthToken, listContentProjects } from '../../lib/api/client';
import { Button, Drawer, Input, Select } from '../../ui/primitives';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { creatorBase, creatorCommand, fetchProjectFile } from './creator-api';

type FileRef = {
  id: string;
  role: string;
  folder: string;
  file: { id: string; originProjectId: string; headVersionId: string; state: string; outputRole?: string };
  version: { id: string; filename: string; ordinal: number; contentType: string; byteSize: number };
};
type Library = { folders: string[]; refs: FileRef[]; conversationVideoVersionId: string | null };
type Preview = { url: string; name: string; type: string; text?: string };
type LibraryDialog = { kind: 'folder' } | { kind: 'upload'; replacement?: FileRef } | { kind: 'file'; id: string };

const fileGroups = [
  { id: 'output', title: ['成品与预览', 'Finals & previews'], roles: ['final_video', 'preview'] },
  { id: 'narration', title: ['口播与字幕', 'Narration & captions'], roles: ['script', 'narration_audio', 'subtitles', 'caption_timing'] },
  { id: 'production', title: ['分镜、工程与质检', 'Storyboard, project & QA'], roles: ['timeline', 'sources', 'qa_report', 'editable_project'] },
  { id: 'reference', title: ['参考拆解与资产样片', 'Reference analysis & reusable samples'], roles: [] },
  { id: 'materials', title: ['项目素材', 'Project materials'], roles: [] }
] as const;

function filePlacement(ref: FileRef, currentVideo?: string | null) {
  if (ref.version.id === currentVideo) return { group: 'output', order: -1 };
  const role = ref.file.outputRole ?? ref.role;
  if(role.startsWith('reference:')||ref.role.startsWith('reference_')||ref.role==='reusable_visual_bundle')return {group:'reference',order:0};
  for (const group of fileGroups) {
    const order = group.roles.findIndex(item => item === role || item === ref.role);
    if (order !== -1) return { group: group.id, order };
  }
  if (/^image_\d+$/u.test(role)) return { group: 'output', order: 2 };
  return { group: 'materials', order: 0 };
}

export function ProjectLibrary({ workspaceId, projectId, onChange, onOpenConversation }: {
  workspaceId: string; projectId: string; onChange: () => Promise<void>; onOpenConversation: () => void;
}) {
  const { locale } = useI18n();
  const tr = (zh: string, en: string) => locale === 'zh-CN' ? zh : en;
  const [data, setData] = useState<Library>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<LibraryDialog | null>(null);
  const [name, setName] = useState('');
  const [destinations, setDestinations] = useState<Array<{ id: string; title: string }>>([]);
  const [destination, setDestination] = useState('');
  const [selectedUpload, setSelectedUpload] = useState<File | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const uploadIntent = useRef<{ file: File; target: string; key: string } | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  const base = creatorBase(workspaceId, projectId) + '/library';

  useEffect(() => {
    let live = true;
    void apiRequest<Library>(base).then(library => { if (live) setData(library); })
      .catch(cause => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [base, loadAttempt]);
  useEffect(() => {
    if (dialog?.kind !== 'file') return;
    let live = true;
    void listContentProjects(workspaceId)
      .then(projects => { if (live) setDestinations(projects.filter(p => p.id !== projectId && p.status !== 'archived'
        && !!(p as { headRevisionId?: string }).headRevisionId)); })
      .catch(cause => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [dialog, projectId, workspaceId]);
  useEffect(() => {
    if (preview) previewRef.current?.scrollIntoView({ block: 'nearest' });
    return () => { if (preview) URL.revokeObjectURL(preview.url); };
  }, [preview]);

  async function act(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await run(); } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  async function change(body: Record<string, unknown>) {
    await creatorCommand(base + '/actions', body, crypto.randomUUID());
    setData(await apiRequest<Library>(base));
    await onChange();
  }

  const replacement = dialog?.kind === 'upload' ? dialog.replacement : undefined;
  async function upload() {
    if (!selectedUpload) return;
    const form = new FormData();
    form.append('file', selectedUpload, selectedUpload.name);
    form.append('filename', selectedUpload.name);
    if (replacement) {
      form.append('fileId', replacement.file.id);
      form.append('expectedHeadId', replacement.file.headVersionId);
    } else {
      form.append('folder', folder ?? '');
    }
    const target = replacement?.file.headVersionId ?? folder ?? '';
    if (uploadIntent.current?.file !== selectedUpload || uploadIntent.current.target !== target) {
      uploadIntent.current = { file: selectedUpload, target, key: crypto.randomUUID() };
    }
    const response = await fetch(getApiBaseUrl() + base + '/uploads', {
      method: 'POST', body: form, signal: AbortSignal.timeout(120000),
      headers: { Authorization: 'Bearer ' + getStoredAuthToken(), 'Idempotency-Key': uploadIntent.current.key }
    });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw Error(result?.message ?? tr('上传失败', 'Upload failed'));
    }
    setData(await apiRequest<Library>(base));
    await onChange();
    closeDialog();
    setQuery('');
    setArchived(false);
  }

  async function open(ref: FileRef, download = false) {
    const blob = await fetchProjectFile(workspaceId, {
      fileId: ref.file.id, versionId: ref.version.id, referenceId: ref.id,
    }).catch(() => { throw Error(tr('无法读取此版本', 'Unable to read this version')); });
    const type = ref.version.contentType;
    if (download) {
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = ref.version.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      return;
    }
    const text = (type.startsWith('text/') || ['application/json', 'application/x-subrip'].includes(type)) ? await blob.slice(0, 64000).text() : undefined;
    setPreview({ url: URL.createObjectURL(blob), name: ref.version.filename, type, text });
  }

  function closeDialog() {
    setDialog(null);
    setError('');
    setName('');
    setDestination('');
    setSelectedUpload(null);
    uploadIntent.current = null;
  }

  const refs = data?.refs ?? [];
  const byFile = new Map<string, FileRef[]>();
  for (const ref of refs) {
    const existing = byFile.get(ref.file.id) ?? [];
    if (!existing.some(version => version.version.id === ref.version.id)) existing.push(ref);
    byFile.set(ref.file.id, existing);
  }
  const fileRows = Array.from(byFile.values(), versions => {
    versions.sort((a, b) => b.version.ordinal - a.version.ordinal);
    return versions.find(ref => ref.version.id === chosen[ref.file.id]) ??
      versions.find(ref => ref.version.id === data?.conversationVideoVersionId) ?? versions[0];
  });
  const visibleRows = fileRows.filter(ref => (folder === null || ref.folder === folder)
    && (ref.file.originProjectId === projectId && ref.file.state === 'archived') === archived
    && (!query.trim() || byFile.get(ref.file.id)?.some(version => version.version.filename.toLowerCase().includes(query.trim().toLowerCase()))));
  const placedRows = visibleRows.map(ref => ({ ref, ...filePlacement(ref, data?.conversationVideoVersionId) }));
  const rowsByGroup = fileGroups.map(group => ({
    id: group.id,
    label: tr(group.title[0], group.title[1]),
    rows: placedRows.filter(row => row.group === group.id).sort((a, b) => a.order - b.order).map(row => row.ref)
  })).filter(group => group.rows.length);
  const selected = dialog?.kind === 'file' ? fileRows.find(ref => ref.file.id === dialog.id) : undefined;
  const selectedVersions = selected ? byFile.get(selected.file.id) ?? [] : [];
  const owned = selected?.file.originProjectId === projectId;
  const active = selected?.file.state === 'active';
  const pinned = selected?.version.id === data?.conversationVideoVersionId;
  const rootLabel = tr('根目录', 'Root');
  const folders = data?.folders ?? [];

  function selectFolder(path: string | null) {
    setFolder(path);
    setPreview(null);
    setQuery('');
  }

  return <section className="cw-library" aria-label={tr('项目文件', 'Project files')}>
    <header className="cw-library-heading">
      <label className="cw-library-search">
        <Search size={16} aria-hidden="true"/>
        <span className="ms-sr-only">{tr('搜索文件', 'Search files')}</span>
        <input className="ms-input" type="search" value={query} placeholder={tr('搜索文件', 'Search files')}
          onChange={event => setQuery(event.target.value)}/>
      </label>
      <div className="cw-library-actions">
        <Button size="sm" disabled={busy || !data} onClick={() => { setError(''); setDialog({ kind: 'folder' }); }}>
          <Plus size={16} aria-hidden="true"/>{tr('新建目录', 'New folder')}
        </Button>
        <Button size="sm" variant="primary" disabled={busy || !data || archived} onClick={() => { setError(''); setDialog({ kind: 'upload' }); }}>
          <Upload size={16} aria-hidden="true"/>{tr('上传文件', 'Upload file')}
        </Button>
      </div>
    </header>
    <div className="cw-library-toolbar">
      {!!folders.length && <div className="cw-library-folders" role="group" aria-label={tr('项目目录', 'Project folders')}>
        {[null, '', ...[...folders].sort((a, b) => a.localeCompare(b, locale, { numeric: true }))].map(path => <Button key={path === null ? 'all' : 'folder:' + path} size="sm" variant="ghost" className="cw-library-folder"
          title={path || undefined} aria-pressed={folder === path} onClick={() => selectFolder(path)}>
          {path && <Folder size={16} aria-hidden="true"/>}
          {path === null ? tr('所有文件', 'All files') : path || rootLabel}
        </Button>)}
      </div>}
      {!folders.length && data && <span className="cw-library-total">{tr(`${visibleRows.length} 个文件`, `${visibleRows.length} files`)}</span>}
      <Button size="sm" variant="ghost" className="cw-library-folder cw-library-archive" aria-pressed={archived}
        onClick={() => { setArchived(value => !value); setPreview(null); }}>
        <Archive size={16} aria-hidden="true"/>{tr('已归档', 'Archived')}
      </Button>
    </div>
    <p className="cw-library-upload-hint">
      {tr('支持上传参考图片、产品截图，或 MP3 / M4A / WAV 音频（可在确认制作时直接选作自定义背景音乐）。', 'Upload reference images, screenshots, or MP3 / M4A / WAV audio tracks (selectable as custom BGM before rendering).')}
    </p>
    {!dialog && error && <p className="ms-inline-error" role="alert">{error}</p>}
    {!data && (error ? <Button size="sm" onClick={() => { setError(''); setLoadAttempt(value => value + 1); }}>
      {tr('重试加载', 'Retry loading')}</Button> : <p role="status">{tr('正在加载文件…', 'Loading files…')}</p>)}
    {preview && <section className="cw-library-preview" ref={previewRef} aria-label={tr('文件预览', 'File preview')}>
      <header><h3>{preview.name}</h3><Button size="sm" variant="ghost" onClick={() => setPreview(null)}>
        {tr('关闭预览', 'Close preview')}</Button></header>
      {preview.type.startsWith('image/') ? <Image unoptimized src={preview.url} width={1440} height={1080} alt={preview.name}/>
        : preview.type.startsWith('video/') ? <video controls playsInline src={preview.url} aria-label={preview.name}/>
        : preview.type.startsWith('audio/') ? <audio controls src={preview.url} aria-label={preview.name}/>
        : preview.text !== undefined ? <pre>{preview.text}</pre>
        : <p>{tr('请下载此文件后查看。', 'Download this file to view it.')}</p>}
    </section>}
    {data && !visibleRows.length && <p className="cw-library-empty">{query.trim()
      ? tr('没有匹配的文件。', 'No matching files.')
      : archived ? tr('此处没有已归档文件。', 'There are no archived files here.')
      : tr('此处还没有文件。', 'There are no files here yet.')}</p>}
    {rowsByGroup.map(group => <section className="cw-library-group" key={group.id} aria-label={group.label}>
      <h3>{group.label}<span>{group.rows.length}</span></h3>
      <ul className="cw-library-list">
      {group.rows.map(ref => {
        const type = ref.version.contentType;
        const Icon = type.startsWith('video/') ? Film : type.startsWith('image/') ? ImageIcon : type.startsWith('audio/') ? Music : FileText;
        const bytes = ref.version.byteSize;
        const size = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
        const roleTag = (ref.file.outputRole ?? ref.role) === 'final_video' ? tr(' · 高清成片', ' · Final HD')
          : (ref.file.outputRole ?? ref.role) === 'preview' ? tr(' · 低码率预览', ' · Low-res preview')
          : (ref.file.outputRole ?? ref.role) === 'editable_project' ? tr(' · 工程归档', ' · Project archive')
          : '';
        const displayName = (ref.file.outputRole ?? ref.role) === 'narration_audio' && ref.version.filename === 'narration.mp3'
          ? tr('配音音频 (narration.mp3)', 'Narration audio (narration.mp3)')
          : ref.version.filename;
        return <li className="cw-library-row" key={ref.file.id} data-current={ref.version.id === data?.conversationVideoVersionId || undefined}>
          <button type="button" className="cw-library-file" disabled={busy} onClick={() => void act(() => open(ref))}>
            <span className="cw-library-file-icon"><Icon size={20} aria-hidden="true"/></span>
            <span className="cw-library-file-copy">
              <strong>{displayName}</strong>
              <small>{size} · v{ref.version.ordinal}{roleTag}{folder === null && ref.folder ? ` · ${ref.folder}` : ''}
                {ref.version.id === data?.conversationVideoVersionId ? tr(' · 对话中显示', ' · In conversation') : ''}
                {ref.file.originProjectId !== projectId ? tr(' · 共享', ' · Shared') : ''}</small>
            </span>
          </button>
          <div className="cw-library-actions">
            <Button size="icon" variant="ghost" disabled={busy} aria-label={tr('下载 ', 'Download ') + ref.version.filename}
              title={tr('下载', 'Download')} onClick={() => void act(() => open(ref, true))}><Download size={17} aria-hidden="true"/></Button>
            <Button size="icon" variant="ghost" disabled={busy} aria-label={tr('管理 ', 'Manage ') + ref.version.filename}
              title={tr('管理文件', 'Manage file')} onClick={() => { setError(''); setDialog({ kind: 'file', id: ref.file.id }); }}>
              <Settings2 size={17} aria-hidden="true"/>
            </Button>
          </div>
        </li>;
      })}
      </ul>
    </section>)}
    <Drawer isOpen={Boolean(dialog)} onClose={() => { if (!busy) closeDialog(); }}
      title={dialog?.kind === 'folder' ? tr('新建目录', 'New folder')
        : dialog?.kind === 'upload' ? (replacement ? tr('上传新版本', 'Upload new version') : tr('上传文件', 'Upload file'))
        : tr('管理文件', 'Manage file')}>
      <div className="cw-library-dialog">
        {error && <p className="ms-inline-error" role="alert">{error}</p>}
        {dialog?.kind === 'folder' && <form className="cw-library-dialog" onSubmit={event => {
          event.preventDefault();
          void act(async () => {
            const path = [folder, name.trim()].filter(Boolean).join('/');
            await change({ action: 'folder', path });
            selectFolder(path);
            setArchived(false);
            closeDialog();
          });
        }}>
          <p>{tr('位置', 'Location')} · {folder || rootLabel}</p>
          <Input label={tr('目录名称', 'Folder name')} value={name} maxLength={100} onChange={event => setName(event.target.value)}/>
          <Button size="sm" variant="primary" type="submit" isLoading={busy}
            disabled={!name.trim() || /[/\\]/.test(name)}>{tr('创建目录', 'Create folder')}</Button>
        </form>}
        {dialog?.kind === 'upload' && <form className="cw-library-dialog" onSubmit={event => { event.preventDefault(); void act(upload); }}>
          <p>{replacement?.version.filename ?? (tr('保存到', 'Save to') + ' · ' + (folder || rootLabel))}</p>
          <label className="ms-field">
            <span className="ms-field__label">{tr('选择文件（最大 32 MiB）', 'Choose file (up to 32 MiB)')}</span>
            <input className="ms-input" type="file" disabled={busy} onChange={event => setSelectedUpload(event.target.files?.[0] ?? null)}/>
          </label>
          <Button size="sm" variant="primary" type="submit" disabled={!selectedUpload} isLoading={busy}>
            {replacement ? tr('保存新版本', 'Save new version') : tr('上传文件', 'Upload file')}</Button>
        </form>}
        {selected && <>
          <h3>{selected.version.filename}</h3>
          {selectedVersions.length > 1 && <Select label={tr('文件版本', 'File version')} value={selected.version.id}
            onChange={event => setChosen(value => ({ ...value, [selected.file.id]: event.target.value }))}>
            {selectedVersions.map(ref => <option key={ref.id} value={ref.version.id}>v{ref.version.ordinal} · {ref.version.filename}</option>)}
          </Select>}
          {owned && active && <>
            <Select label={tr('移动到目录', 'Move to folder')} disabled={busy} value={selected.folder}
              onChange={event => void act(() => change({ action: 'move', fileId: selected.file.id, folder: event.target.value }))}>
              <option value="">{rootLabel}</option>{folders.map(path => <option key={path}>{path}</option>)}
            </Select>
            {destinations.length > 0 && <div className="cw-library-dialog">
              <Select label={tr('共享到项目', 'Share to project')} value={destination} onChange={event => setDestination(event.target.value)}>
                <option value="">{tr('选择项目', 'Choose a project')}</option>
                {destinations.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
              </Select>
              <Button size="sm" disabled={busy || !destination} onClick={() => void act(async () => {
                await change({ action: 'share', versionId: selected.version.id, destinationId: destination });
                closeDialog();
              })}>{tr('共享此版本', 'Share this version')}</Button>
            </div>}
          </>}
          <div className="cw-library-actions">
            {active && /^(image|video|audio)\//.test(selected.version.contentType) && <Button size="sm" disabled={busy}
              onClick={() => void act(async () => { await change({ action: 'save_asset', versionId: selected.version.id }); closeDialog(); })}>
              {tr('收录到资产库', 'Save to asset library')}
            </Button>}
            {owned && active && <>
              {selected.version.contentType === 'video/mp4' && <Button size="sm" variant={pinned ? 'secondary' : 'primary'} disabled={busy}
                onClick={() => void act(async () => {
                  await change({ action: 'conversation_video', versionId: selected.version.id, visible: !pinned });
                  closeDialog();
                  if (!pinned) onOpenConversation();
                })}>{pinned ? tr('从对话移除', 'Remove from conversation') : tr('显示在项目对话', 'Show in project conversation')}</Button>}
              {selected.version.contentType === 'video/mp4' && <Button size="sm" disabled={busy}
                onClick={() => void act(async () => { await change({ action: 'promote_final', versionId: selected.version.id }); closeDialog(); })}>
                {tr('设为成片候选', 'Set as final candidate')}</Button>}
              <Button size="sm" disabled={busy} onClick={() => { setError(''); setDialog({ kind: 'upload', replacement: selected }); }}>
                {tr('上传新版本', 'Upload new version')}</Button>
              <Button size="sm" disabled={busy} onClick={() => void act(async () => {
                await change({ action: 'archive', fileId: selected.file.id }); closeDialog();
              })}>{tr('归档', 'Archive')}</Button>
            </>}
            {owned && !active && <>
              <Button size="sm" disabled={busy} onClick={() => void act(async () => {
                await change({ action: 'restore', fileId: selected.file.id }); closeDialog();
              })}>{tr('恢复', 'Restore')}</Button>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => {
                if (window.confirm(tr('确认删除此归档文件？仍被共享的版本会受到保护。', 'Delete this archived file? Shared versions are protected.'))) {
                  void act(async () => { await change({ action: 'delete', confirmation: 'DELETE_ARCHIVED_FILE', fileId: selected.file.id }); closeDialog(); });
                }
              }}>{tr('删除归档文件', 'Delete archived file')}</Button>
            </>}
            {!owned && <Button size="sm" disabled={busy} onClick={() => void act(async () => {
              await change({ action: 'unlink', referenceId: selected.id }); closeDialog();
            })}>{tr('移除共享引用', 'Remove shared reference')}</Button>}
          </div>
        </>}
      </div>
    </Drawer>
  </section>;
}
