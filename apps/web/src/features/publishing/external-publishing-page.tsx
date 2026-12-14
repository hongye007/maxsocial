'use client';

import { useEffect, useState } from 'react';
import { checkExternalPublishContent, diagnoseExternalPublish, externalPublishVideoSchema, externalPublishHashtags, formatExternalPublishBody, externalPublishPlatformSchema, externalPublishRequirements, externalPublishUploadMaxBytes, type ExternalPublishDraft, type ExternalPublishPlatform, type ExternalPublishVideo } from '@maxsocial/shared';
import {
  ApiError, confirmExternalPublishDraft, fetchExternalPublishAsset, getCurrentUser, getExternalPublishDraft,
  getStoredWorkspaceId, listChannels, listExternalPublishPackages, runFacebookReelTask, runYouTubeTask, saveExternalPublishDraft, uploadExternalPublishAsset,
  type ChannelRecord, type ExternalPublishAssetRecord, type ExternalPublishPackageRecord
} from '../../lib/api/client';
import { isPublishingBrowserPlatform } from '../../lib/desktop/client';
import { PublishDiagnostics } from './external-publish-diagnostics';
import { BrowserHandoffActions } from './publishing-browser-handoff';
import { t } from '../../lib/i18n';
import { PageHeader } from '../../ui/patterns';
import { Badge, Button, EmptyState, Input, Panel, Select, Skeleton } from '../../ui/primitives';

type Target = NonNullable<ExternalPublishDraft['targets'][ExternalPublishPlatform]>;
type Media = File | ExternalPublishAssetRecord;
type Draft = Omit<ExternalPublishDraft, 'assetIds' | 'coverAssetId'> & { files: Media[]; cover?: Media };
type LocalDraft = Draft & { revision?: number };
const emptyDraft: Draft = { title: '', body: '', hashtags: '', files: [], targets: {} };
const emptyTarget: Target = { channelId: '', visibility: 'private', madeForKids: '' };
const names: Record<ExternalPublishPlatform, string> = {
  youtube: 'YouTube', facebook_page: 'Facebook Page', x: 'X', tiktok: 'TikTok',
  douyin: 'Douyin', xiaohongshu: 'Xiaohongshu'
};

function platformName(platform: ExternalPublishPlatform) {
  if (platform === 'douyin' || platform === 'xiaohongshu') return t(`channels.platform.${platform}`);
  return names[platform];
}

async function accessDraft(key: string): Promise<LocalDraft | undefined> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('maxsocial-external-publishing', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', 'readonly');
      const store = transaction.objectStore('drafts');
      const request = store.get(key);
      transaction.oncomplete = () => resolve(request.result as LocalDraft | undefined);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

function mediaName(file: Media) {
  return file instanceof File ? file.name : file.filename;
}

function mediaType(file: Media) {
  return file instanceof File ? file.type : file.contentType;
}

function MediaPreview({ file, workspaceId, onVideoMetadata }: {
  file: Media; workspaceId: string; onVideoMetadata?: (file: Media, metadata?: ExternalPublishVideo) => void;
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let objectUrl = '';
    setUrl('');
    setFailed(false);
    const load = file instanceof File ? Promise.resolve(file) : fetchExternalPublishAsset(workspaceId, file.id, abort.signal);
    void load.then((blob) => {
      if (abort.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => {
      abort.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file, workspaceId]);
  if (failed) return <p role="status">{t('publishing.external.mediaError')}</p>;
  if (!url) return null;
  return mediaType(file).startsWith('video/')
    ? <video controls preload="metadata" src={url} aria-label={mediaName(file)}
      onLoadedMetadata={(event) => {
        const node = event.currentTarget;
        onVideoMetadata?.(file, externalPublishVideoSchema.safeParse({
          width: node.videoWidth, height: node.videoHeight, duration: node.duration
        }).data);
      }}
      onError={() => onVideoMetadata?.(file)} />
    : <img src={url} alt={mediaName(file)} />;
}

export function ExternalPublishingPage() {
  const [session, setSession] = useState<{ workspaceId: string; channels: ChannelRecord[]; revision: number }>();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [localVideo, setLocalVideo] = useState<{ file: Media; metadata?: ExternalPublishVideo }>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checked, setChecked] = useState(false);
  const [previewPlatform, setPreviewPlatform] = useState<ExternalPublishPlatform>();
  const [dirty, setDirty] = useState(false);
  const [packages, setPackages] = useState<ExternalPublishPackageRecord[]>([]);
  const [confirmedId, setConfirmedId] = useState('');
  const [busyJobId, setBusyJobId] = useState('');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const profile = await getCurrentUser();
        const activeWorkspaceId = getStoredWorkspaceId();
        const workspaceId = profile.workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.id
          ?? profile.workspaces[0]?.id;
        if (!workspaceId) throw new Error(t('publishing.error.noWorkspace'));
        const key = JSON.stringify([profile.user.id, workspaceId]);
        const [channels, { record }, priorPackages] = await Promise.all([
          listChannels(workspaceId),
          getExternalPublishDraft(workspaceId),
          listExternalPublishPackages(workspaceId)
        ]);
        if (cancelled) return;
        const needsLocalMedia = !record || (!record.media.length && !record.cover);
        const previous = needsLocalMedia ? await accessDraft(key).catch(() => undefined) : undefined;
        if (cancelled) return;
        if (record) {
          const legacy = previous?.revision === record.revision ? previous : undefined;
          setDraft({ ...record.draft, files: legacy?.files ?? record.media, cover: legacy?.cover ?? record.cover });
          setDirty(Boolean(legacy?.files.length || legacy?.cover));
        } else if (previous) {
          setDraft(previous);
          setDirty(true);
        }
        setPackages(priorPackages);
        setSession({ workspaceId, channels, revision: record?.revision ?? 0 });
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : t('publishing.error.loadFailed'));
          setLoadFailed(true);
        }
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  function update(change: Partial<Draft>) {
    setDraft((previous) => ({ ...previous, ...change }));
    setChecked(false);
    setDirty(true);
    setConfirmedId('');
    setNotice('');
    setError('');
  }

  function importFiles(files: File[]) {
    if (!files.length) return;
    const videos = files.filter((file) => file.type.startsWith('video/'));
    if (files.length > 10 || files.some((file) => !file.size || (file.type !== 'video/mp4' && file.size > externalPublishUploadMaxBytes) || !['video/mp4', 'image/png', 'image/jpeg'].includes(file.type))
      || (videos.length ? files.length !== 1 : files.some((file) => !file.type.startsWith('image/')))) {
      setError(t('publishing.external.invalidFiles'));
      return;
    }
    update({ files, cover: videos.length ? draft.cover : undefined });
  }

  async function saveDraft(confirm = false) {
    if (!session || saving) return;
    if (oversizedVideo || tooLongForWorkspace) {
      setError(t(oversizedVideo ? 'publishing.diagnostics.saveSize' : 'publishing.diagnostics.saveDuration'));
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      let revision = session.revision;
      if (dirty || !revision) {
        const { files, cover, title, body, hashtags, targets } = draft;
        const store = (file: Media) => file instanceof File ? uploadExternalPublishAsset(session.workspaceId, file) : file;
        const stored = [];
        for (const file of files) stored.push(await store(file));
        const storedCover = cover ? await store(cover) : undefined;
        const result = await saveExternalPublishDraft(session.workspaceId, {
          revision,
          draft: { title, body, hashtags, targets, assetIds: stored.map(({ id }) => id), coverAssetId: storedCover?.id }
        });
        revision = result.revision;
        setSession({ ...session, revision });
        setDraft({ title, body, hashtags, targets, files: stored, cover: storedCover });
        setDirty(false);
      }
      if (confirm) {
        const pkg = await confirmExternalPublishDraft(session.workspaceId, revision);
        setPackages((previous) => [pkg, ...previous.filter((item) => item.id !== pkg.id)]);
        setConfirmedId(pkg.id);
        setNotice(t('publishing.external.confirmed'));
      } else {
        setNotice(t('publishing.external.saved'));
      }
    } catch (caught) {
      setError(caught instanceof ApiError && caught.status === 409
        ? t('publishing.external.draftConflict')
        : caught instanceof ApiError ? caught.message : t('publishing.external.saveError'));
    } finally {
      setSaving(false);
    }
  }

  async function runYouTube(jobId: string, action: 'upload' | 'check', account: string, visibility: 'private' | 'unlisted' | 'public') {
    if (!session || busyJobId) return;
    if (action === 'upload' && !window.confirm(
      `${t('publishing.external.youtubeConfirm')}\n${account} · ${t(`publishing.external.${visibility}`)}`
    )) return;
    setBusyJobId(jobId);
    setError('');
    try {
      const result = await runYouTubeTask(session.workspaceId, jobId, action);
      setPackages((previous) => previous.map((pkg) => ({
        ...pkg,
        jobs: pkg.jobs.map((job) => job.id === jobId ? {
          ...job, status: result.status, externalId: result.externalId, releaseUrl: result.releaseUrl,
          youtubeUpload: { phase: result.phase, visibility: result.visibility }
        } : job)
      })));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('publishing.external.youtubeError'));
    } finally {
      setBusyJobId('');
    }
  }

  async function runFacebook(jobId: string, action: 'publish' | 'check', account: string) {
    if (!session || busyJobId) return;
    if (action === 'publish' && !window.confirm(`${t('publishing.external.facebookConfirm')}\n${account}`)) return;
    setBusyJobId(jobId);
    setError('');
    try {
      const result = await runFacebookReelTask(session.workspaceId, jobId, action);
      setPackages((previous) => previous.map((pkg) => ({
        ...pkg,
        jobs: pkg.jobs.map((job) => job.id === jobId ? {
          ...job, status: result.status, externalId: result.externalId, releaseUrl: result.releaseUrl,
          facebookReel: { phase: result.phase }
        } : job)
      })));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('publishing.external.facebookError'));
      // The upload might have reached Meta even when the browser loses the response.
      await listExternalPublishPackages(session.workspaceId).then(setPackages).catch(() => {});
    } finally {
      setBusyJobId('');
    }
  }

  async function downloadAsset(asset: ExternalPublishAssetRecord) {
    if (!session) return;
    try {
      const blob = await fetchExternalPublishAsset(session.workspaceId, asset.id, AbortSignal.timeout(120_000));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = asset.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(t('publishing.external.mediaError'));
    }
  }

  const platforms = externalPublishPlatformSchema.options;
  const kind = draft.files.length === 0 ? 'text' : mediaType(draft.files[0]).startsWith('video/') ? 'video' : 'images';
  const videoFile = kind === 'video' ? draft.files[0] : undefined;
  const storedVideo = videoFile && !(videoFile instanceof File) ? videoFile.videoMetadata : undefined;
  const metadata = storedVideo ?? (localVideo && localVideo.file === videoFile ? localVideo.metadata : undefined);
  const video = videoFile ? { bytes: videoFile instanceof File ? videoFile.size : videoFile.byteSize, metadata } : undefined;
  const metadataError = Boolean(localVideo && localVideo.file === videoFile && !metadata);
  const oversizedVideo = Boolean(video && video.bytes > externalPublishUploadMaxBytes);
  const tooLongForWorkspace = Boolean(metadata && metadata.duration > 3600);
  const hashtags = externalPublishHashtags(draft.hashtags);
  const targets = platforms.flatMap((platform) => {
    const target = draft.targets[platform];
    if (!target) return [];
    const accounts = session?.channels.filter((channel) => channel.platform === platform && channel.authStatus !== 'disabled') ?? [];
    const account = accounts.find((channel) => channel.id === target.channelId);
    const delivery = externalPublishRequirements[platform].delivery;
    const accountReady = Boolean(account && (delivery === 'browser' || account.authStatus !== 'reconnect_required'));
    const body = target.body ?? draft.body;
    const issues = checkExternalPublishContent(platform, { kind, title: draft.title, body, hashtags });
    const finalBody = formatExternalPublishBody(body, hashtags);
    const diagnostics = diagnoseExternalPublish(platform, { title: draft.title, body: finalBody, video });
    const blocked = diagnostics.some(({ state }) => state === 'blocked');
    const warning = diagnostics.some(({ state }) => state === 'warning');
    const ready = accountReady && !issues.length && !blocked && !oversizedVideo && !tooLongForWorkspace
      && (platform !== 'youtube' || target.madeForKids !== '');
    return [{ platform, target, accounts, account, accountReady, issues, delivery, ready, finalBody, diagnostics, blocked, warning }];
  });
  const canConfirm = targets.length > 0 && targets.every(({ ready }) => ready);
  const preview = targets.find(({ platform }) => platform === previewPlatform) ?? targets[0];

  if (!session) return loadFailed
    ? <EmptyState title={t('publishing.error.title')} description={error} />
    : <Skeleton />;

  return (
    <div className="ms-external-publishing">
      <PageHeader title={t('publishing.external.new')} description={t('publishing.external.description')}
        actions={<div className="ms-row-actions">
          {packages.length ? <a href="#external-packages">{t('publishing.external.packages')}</a> : null}
          <Button isLoading={saving} onClick={() => void saveDraft()}>{t('publishing.external.save')}</Button>
        </div>} />
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      <div className="ms-external-publishing__columns" inert={saving} aria-busy={saving}>
        <Panel className="ms-external-publishing__section" aria-labelledby="external-content">
          <h2 id="external-content">{t('publishing.external.content')}</h2>
          <div className="ms-external-publishing__drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            event.preventDefault();
            importFiles(Array.from(event.dataTransfer.files));
          }}>
            <Input label={t('publishing.external.files')} type="file" accept="image/png,image/jpeg,video/mp4" multiple
              onChange={(event) => {
                importFiles(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = '';
              }} />
          </div>
          {draft.files.map((file, index) => (
            <div className="ms-external-publishing__media" key={`${mediaName(file)}:${index}`}>
              <MediaPreview file={file} workspaceId={session.workspaceId} onVideoMetadata={(source, media) => setLocalVideo({ file: source, metadata: media })} />
              <span>{mediaName(file)}</span>
              <Button size="sm" onClick={() => update({ files: draft.files.filter((_, position) => position !== index), cover: undefined })}>
                {t('publishing.external.remove')}
              </Button>
            </div>
          ))}
          {oversizedVideo || tooLongForWorkspace ? <p role="alert">{t(oversizedVideo ? 'publishing.diagnostics.saveSize' : 'publishing.diagnostics.saveDuration')}</p> : null}
          {kind === 'video' ? (
            <>
              <Input label={t('publishing.external.cover')} type="file" accept="image/png,image/jpeg" onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (!file) return;
                if (!file.size || file.size > externalPublishUploadMaxBytes || !['image/png', 'image/jpeg'].includes(file.type)) {
                  setError(t('publishing.external.invalidCover'));
                  return;
                }
                update({ cover: file });
              }} />
              {draft.cover ? (
                <div className="ms-external-publishing__media">
                  <MediaPreview file={draft.cover} workspaceId={session.workspaceId} />
                  <span>{mediaName(draft.cover)}</span>
                  <Button size="sm" onClick={() => update({ cover: undefined })}>{t('publishing.external.remove')}</Button>
                </div>
              ) : null}
            </>
          ) : null}
          <Input label={t('publishing.external.title')} value={draft.title} onChange={(event) => update({ title: event.target.value })} />
          <label className="ms-field">
            <span className="ms-field__label" id="external-body-label">{t('publishing.external.body')}</span>
            <textarea aria-labelledby="external-body-label" className="ms-input" rows={6} value={draft.body} onChange={(event) => update({ body: event.target.value })} />
          </label>
          <Input label={t('publishing.external.tags')} value={draft.hashtags} onChange={(event) => update({ hashtags: event.target.value })} />
        </Panel>
        <div className="ms-external-publishing__section">
          <Panel className="ms-external-publishing__section" aria-labelledby="external-targets">
            <h2 id="external-targets">{t('publishing.external.targets')}</h2>
            <Select label={t('publishing.external.add')} value="" onChange={(event) => {
              const parsed = externalPublishPlatformSchema.safeParse(event.target.value);
              if (parsed.success) update({ targets: { ...draft.targets, [parsed.data]: emptyTarget } });
            }}>
              <option value="">{t('publishing.external.choose')}</option>
              {platforms.filter((platform) => !draft.targets[platform]).map((platform) => <option key={platform} value={platform}>{platformName(platform)}</option>)}
            </Select>
            {targets.map(({ platform, target, accounts, account, accountReady, issues, delivery, ready, diagnostics, blocked, warning }) => {
              const changeTarget = (change: Partial<Target>) => update({ targets: { ...draft.targets, [platform]: { ...target, ...change } } });
              return (
                <fieldset className="ms-external-publishing__section ms-external-publishing__target" key={platform}>
                  <legend>{platformName(platform)} · {t(delivery === 'api' ? 'publishing.external.api' : 'publishing.external.browser')}</legend>
                  <div className="ms-row-actions">
                    <Badge tone={ready ? 'success' : 'warning'}>{t(ready ? 'publishing.external.taskEligible' : 'publishing.external.targetIncomplete')}</Badge>
                  {diagnostics.length ? <a href="#external-preview" onClick={() => setPreviewPlatform(platform)}>
                    {t(blocked ? 'publishing.diagnostics.seeBlocked' : warning ? 'publishing.diagnostics.seeWarning' : 'publishing.diagnostics.see')}
                  </a> : null}
                    {delivery === 'api' && accountReady && account?.authStatus !== 'connected'
                      ? <a href="/settings#channels" target="_blank" rel="noopener noreferrer">{t('publishing.external.authorizeBeforeDelivery')}</a> : null}
                  </div>
                  <Select label={t('publishing.external.account')} value={account?.id ?? ''}
                    error={checked && !accountReady ? t('publishing.external.accountRequired') : undefined}
                    onChange={(event) => changeTarget({ channelId: event.target.value })}>
                    <option value="">{t('publishing.external.choose')}</option>
                    {accounts.map((channel) => <option key={channel.id} value={channel.id}>{channel.accountName}{channel.accountHandle ? ` · ${channel.accountHandle}` : ''}</option>)}
                  </Select>
                  {!accountReady ? <a href="/settings#channels" target="_blank" rel="noopener noreferrer">{t('publishing.external.manageAccounts')}</a> : null}
                  <label className="ms-field">
                    <span className="ms-field__label" id={`external-${platform}-body-label`}>{t('publishing.external.targetBody')}</span>
                    <span className="ms-external-publishing__hint">{t(target.body === undefined ? 'publishing.external.copyInherited' : 'publishing.external.copyCustomized')}</span>
                    <textarea aria-labelledby={`external-${platform}-body-label`} className="ms-input" rows={3} value={target.body ?? draft.body} onChange={(event) => changeTarget({ body: event.target.value })} />
                  </label>
                  {target.body !== undefined ? <Button size="sm" onClick={() => changeTarget({ body: undefined })}>{t('publishing.external.inherit')}</Button> : null}
                  {platform === 'youtube' ? (
                    <>
                      <Select label={t('publishing.external.visibility')} value={target.visibility} onChange={(event) => changeTarget({ visibility: event.target.value as Target['visibility'] })}>
                        <option value="private">{t('publishing.external.private')}</option>
                        <option value="unlisted">{t('publishing.external.unlisted')}</option>
                        <option value="public">{t('publishing.external.public')}</option>
                      </Select>
                      <Select label={t('publishing.external.kids')} value={target.madeForKids} onChange={(event) => changeTarget({ madeForKids: event.target.value as Target['madeForKids'] })}
                        error={checked && !target.madeForKids ? t('publishing.external.kidsRequired') : undefined}>
                        <option value="">{t('publishing.external.choose')}</option>
                        <option value="yes">{t('publishing.external.yes')}</option>
                        <option value="no">{t('publishing.external.no')}</option>
                      </Select>
                    </>
                  ) : null}
                  {checked && issues.length > 0 ? <ul>{issues.map((issue) => <li key={issue}>{t(`publishing.external.issue.${issue}`)}</li>)}</ul> : null}
                  {checked && ready ? <p role="status">{t('publishing.external.checked')}</p> : null}
                  <Button size="sm" variant="ghost" onClick={() => update({ targets: { ...draft.targets, [platform]: undefined } })}>{t('publishing.external.remove')}</Button>
                </fieldset>
              );
            })}
            {!targets.length ? <p className="ms-external-publishing__hint">{t('publishing.external.addTargetHint')}</p> : null}
          </Panel>
          {preview ? (
            <Panel className="ms-external-publishing__section" aria-labelledby="external-preview">
              <div className="ms-external-publishing__heading">
                <h2 id="external-preview">{t('publishing.external.preview')}</h2>
                <Badge tone={canConfirm ? 'success' : 'warning'}>{t(canConfirm ? 'publishing.external.taskEligible' : 'publishing.external.targetIncomplete')}</Badge>
              </div>
              {targets.length > 1 ? (
                <Select label={t('publishing.external.previewPlatform')} value={preview.platform}
                  onChange={(event) => setPreviewPlatform(externalPublishPlatformSchema.parse(event.target.value))}>
                  {targets.map(({ platform }) => <option key={platform} value={platform}>{platformName(platform)}</option>)}
                </Select>
              ) : null}
              <dl className="ms-external-publishing__preview">
                <div><dt>{t('publishing.external.account')}</dt><dd>{preview.account?.accountName ?? t('publishing.external.accountRequired')}</dd></div>
                <div><dt>{t('publishing.external.deliveryMode')}</dt><dd>{t(preview.delivery === 'api' ? 'publishing.external.api' : 'publishing.external.browser')}</dd></div>
                {preview.platform === 'youtube' ? <div><dt>{t('publishing.external.visibility')}</dt><dd>{t(`publishing.external.${preview.target.visibility}`)}</dd></div> : null}
              </dl>
              <div className="ms-external-publishing__preview-copy">
                {draft.title.trim() ? <strong>{draft.title.trim()}</strong> : null}
                {preview.finalBody ? <p className="ms-external-publishing__copy">{preview.finalBody}</p> : null}
                {draft.files.length ? <ul>{draft.files.map((file, index) => <li key={index}>{mediaName(file)}</li>)}</ul> : null}
                {!draft.title.trim() && !preview.finalBody && !draft.files.length ? <p>{t('publishing.external.emptyPreview')}</p> : null}
              </div>
              <PublishDiagnostics items={preview.diagnostics} metadataError={metadataError} />
              <p className="ms-external-publishing__hint">{t('publishing.external.confirmHelp')}</p>
              <div className="ms-row-actions">
                <Button variant={checked && canConfirm ? 'secondary' : 'primary'} onClick={() => setChecked(true)}>{t('publishing.external.check')}</Button>
                {checked && canConfirm ? <Button variant="primary" isLoading={saving} disabled={Boolean(confirmedId)} onClick={() => void saveDraft(true)}>
                  {t('publishing.external.confirm')}
                </Button> : null}
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
      {packages.length ? (
        <Panel className="ms-external-publishing__section" id="external-packages" aria-labelledby="external-packages-title">
          <h2 id="external-packages-title">{t('publishing.external.packages')}</h2>
          {packages.map((pkg) => (
            <details key={pkg.id} open={pkg.id === confirmedId || undefined}>
              <summary>{pkg.title} · {new Date(pkg.createdAt).toLocaleString()}</summary>
              <div className="ms-external-publishing__section">
                {pkg.packageItems.map((item) => {
                  const job = pkg.jobs.find((candidate) => candidate.platform === item.platform);
                  const platform = externalPublishPlatformSchema.parse(item.platform);
                  const phase = job?.youtubeUpload?.phase;
                  const browserHandoff = isPublishingBrowserPlatform(platform) && job?.provider === 'external_browser_handoff';
                  const browserState = job?.status === 'published' ? 'publishing.browser.recorded'
                    : job?.status === 'publishing' ? 'publishing.browser.inProgress' : 'publishing.external.taskReady';
                  const facebookPhase = job?.facebookReel?.phase;
                  const facebookChannel = platform === 'facebook_page'
                    ? session.channels.find((channel) => channel.id === item.channelId && channel.authStatus === 'connected')
                    : undefined;
                  const facebookState = facebookPhase === 'complete' ? 'facebookComplete'
                    : facebookPhase === 'failed' ? 'facebookFailed'
                    : facebookPhase === 'finishing' || facebookPhase === 'transferring' ? 'facebookUnconfirmed'
                    : facebookPhase === 'processing' ? 'facebookProcessing'
                    : facebookPhase === 'uploaded' ? 'facebookUploaded'
                    : 'taskReady';
                  const actualVisibility = job?.youtubeUpload?.visibility;
                  const requestedVisibility = item.options?.visibility ?? 'private';
                  const youtubeState = phase === 'complete' ? 'youtubeComplete'
                    : phase === 'unknown' ? 'youtubeUnknown'
                    : phase === 'visibility_mismatch' ? 'youtubeVisibilityMismatch'
                    : phase === 'failed' ? 'youtubeFailed'
                    : phase === 'processing' ? 'youtubeProcessing'
                    : phase === 'resume_required' || phase === 'uploading' ? 'youtubeResumeNeeded'
                    : 'taskReady';
                  return (
                    <section key={platform} className="ms-external-publishing__target ms-external-publishing__section">
                      <h3>{platformName(platform)} · {item.account}</h3>
                      <p role="status">{t(platform === 'youtube' ? `publishing.external.${youtubeState}` : platform === 'facebook_page' ? `publishing.external.${facebookState}` : browserHandoff ? browserState : 'publishing.external.taskReady')}
                        {actualVisibility === 'private' || actualVisibility === 'unlisted' || actualVisibility === 'public'
                          ? ` · ${t(`publishing.external.${actualVisibility}`)}` : ''}
                      </p>
                      {platform === 'youtube' && job ? (
                        <div className="ms-row-actions">
                          {!job.externalId && phase !== 'unknown' && ['scheduled', 'publishing'].includes(job.status) ? (
                            <Button size="sm" variant="primary" disabled={Boolean(busyJobId)} isLoading={busyJobId === job.id}
                              onClick={() => void runYouTube(job.id, 'upload', item.account, requestedVisibility)}>
                              {t(job.status === 'publishing' ? 'publishing.external.youtubeResume' : 'publishing.external.youtubeUpload')}
                            </Button>
                          ) : null}
                          {job.status === 'publishing' ? (
                            <Button size="sm" disabled={Boolean(busyJobId)} onClick={() => void runYouTube(job.id, 'check', item.account, requestedVisibility)}>
                              {t('publishing.external.youtubeCheck')}
                            </Button>
                          ) : null}
                          {job.releaseUrl ? <a href={job.releaseUrl} target="_blank" rel="noopener noreferrer">{t('publishing.external.youtubeOpen')}</a> : null}
                        </div>
                      ) : null}
                      {platform === 'facebook_page' && job ? (
                        <div className="ms-row-actions">
                          {facebookChannel && (!facebookPhase || ['ready', 'initialized', 'uploaded'].includes(facebookPhase))
                            && ['scheduled', 'publishing'].includes(job.status) ? (
                            <Button size="sm" variant="primary" disabled={Boolean(busyJobId)} isLoading={busyJobId === job.id}
                              onClick={() => void runFacebook(job.id, 'publish', `${facebookChannel.accountName} · ${facebookChannel.accountHandle ?? ''}`)}>
                              {t('publishing.external.facebookPublish')}
                            </Button>
                          ) : null}
                          {!facebookChannel && job.status === 'scheduled' ? <a href="/settings#channels">{t('publishing.external.manageAccounts')}</a> : null}
                          {job.status === 'publishing' ? (
                            <Button size="sm" disabled={Boolean(busyJobId)} onClick={() => void runFacebook(job.id, 'check', item.account)}>
                              {t('publishing.external.facebookCheck')}
                            </Button>
                          ) : null}
                          {job.releaseUrl ? <a href={job.releaseUrl} target="_blank" rel="noopener noreferrer">{t('publishing.external.facebookOpen')}</a> : null}
                        </div>
                      ) : null}
                      {item.title ? <p>{item.title}</p> : null}
                      {item.body ? <p className="ms-external-publishing__copy">{item.body}</p> : null}
                      {item.body ? <Button size="sm" onClick={() => {
                        void navigator.clipboard.writeText(item.body).then(() => setNotice(t('publishing.external.copied')))
                          .catch(() => setError(t('publishing.external.copyError')));
                      }}>{t('publishing.external.copy')}</Button> : null}
                      {[...item.media, ...(item.cover ? [item.cover] : [])].map((asset) => (
                        <Button key={asset.id} size="sm" onClick={() => void downloadAsset(asset)}>{asset.filename}</Button>
                      ))}
                      {browserHandoff && job ? <BrowserHandoffActions
                        account={{ workspaceId: session.workspaceId, channelId: item.channelId, platform }}
                        job={job} onUpdated={(updated) => setPackages((previous) => previous.map((entry) => ({
                          ...entry,
                          jobs: entry.jobs.map((candidate) => candidate.id === updated.id
                            ? { ...candidate, status: updated.status, releaseUrl: updated.releaseUrl }
                            : candidate)
                        })))} />
                        : job?.nativeUrl ? <a href={job.nativeUrl} target="_blank" rel="noopener noreferrer">{t('publishing.workspace.openPlatform')}</a> : null}
                    </section>
                  );
                })}
              </div>
            </details>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
