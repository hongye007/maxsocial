'use client';

import { useEffect, useRef, useState } from 'react';
import { exportOfflineHandoff, fetchOfflineHandoff, fetchProductionAsset, getManualHandoff, prepareManualHandoff, recordManualHandoff } from '../../lib/api/client';
import type { ManualHandoffRecord } from '../../lib/api/client';
import { t } from '../../lib/i18n';
import { Button } from '../../ui/primitives/button';
import { Input } from '../../ui/primitives/input';
import { Select } from '../../ui/primitives/select';

type Target = ManualHandoffRecord['targets'][number];

export function WorkHandoffPanel({ workspaceId, packageId }: { workspaceId: string; packageId: string }) {
  const [data, setData] = useState<ManualHandoffRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const starting = useRef(false);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try { const result = await getManualHandoff(workspaceId, packageId); if (!disposed) { setData(result); setCheckError(null); } }
      catch (caught) { if (!disposed) setCheckError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
      finally { if (!disposed) timer = setTimeout(() => { void load(); }, 3000); }
    }
    void load();
    return () => { disposed = true; clearTimeout(timer); };
  }, [workspaceId, packageId, refresh]);
  const selected = (target: Target) => target.job?.channelId ?? selections[target.platform] ?? target.channels[0]?.id ?? '';
  async function prepare() {
    if (!data || starting.current) return;
    starting.current = true; setSaving(true); setError(null);
    try { setData(await prepareManualHandoff(workspaceId, packageId, data.targets.map((target) => ({ platform: target.platform, channelId: selected(target) })))); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { starting.current = false; setSaving(false); setRefresh((value) => value + 1); }
  }
  const exportIntent = useRef<string | null>(null);
  useEffect(() => { exportIntent.current = null; }, [workspaceId, packageId]);
  async function exportBundle() {
    if (starting.current) return;
    starting.current = true; setSaving(true); setError(null);
    try {
      exportIntent.current ??= crypto.randomUUID();
      await exportOfflineHandoff(workspaceId, packageId, exportIntent.current);
      exportIntent.current = null; setRefresh((value) => value + 1);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { starting.current = false; setSaving(false); }
  }
  async function downloadBundle(exportId: string, filename: string) {
    if (starting.current) return;
    starting.current = true; setSaving(true); setError(null);
    try {
      const url = URL.createObjectURL(await fetchOfflineHandoff(workspaceId, exportId));
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { starting.current = false; setSaving(false); }
  }
  return <section id={`work-manual-handoff-${packageId}`} className="ms-work-detail__block" aria-label={t('handoff.title')}>
    <h3>{t('handoff.title')}</h3>
    <p>{t('handoff.boundary')}</p>
    {data ? <>
      <Button variant="secondary" disabled={saving || Boolean(checkError) || !data.snapshotCurrent || !data.canManage || data.packageStatus !== 'ready'} onClick={() => { void exportBundle(); }}>{t('handoff.offlineExport')}</Button>
      <p>{t('handoff.offlineHelp')}</p>
      {data.offlineExports?.length ? <details><summary>{t('handoff.offlineHistory')} ({data.offlineExports.length})</summary>
        {data.offlineExports.map((entry) => <div key={entry.exportId} className="ms-work-detail__block">
          <Button variant="secondary" aria-label={`${t('handoff.offlineDownload')} ${entry.exportId}`} disabled={saving} onClick={() => { void downloadBundle(entry.exportId, entry.filename); }}>{t('handoff.offlineDownload')} {entry.exportId.slice(0, 8)}</Button>
          <p>{entry.createdAt} · {entry.byteSize} bytes</p>
          <label className="ms-field"><span className="ms-field__label">{t('handoff.offlineChecksum')}</span><textarea className="ms-input" readOnly rows={2} value={entry.manifestSha256} /></label>
        </div>)}
      </details> : null}
      {!data.snapshotCurrent ? <p role="alert">{t('workReview.stalePackage')}</p> : null}
      <p role="status" aria-label={t('handoff.overall')}>{data.complete ? t('handoff.complete') : t('handoff.incomplete')}</p>
      {data.targets.map((target) => <HandoffTarget key={target.platform} target={target} projectId={data.projectId} workspaceId={workspaceId}
        current={data.snapshotCurrent} canCancel={data.canManage && !checkError} canManage={data.canManage && data.packageStatus === 'ready' && !checkError} selected={selected(target)} onSelect={(value) => setSelections((current) => ({ ...current, [target.platform]: value }))}
        onChanged={() => setRefresh((value) => value + 1)} />)}
      {data.targets.some((target) => !target.job) ? <Button variant="primary" disabled={saving || Boolean(checkError) || !data.snapshotCurrent || !data.canManage || data.packageStatus !== 'ready' || data.targets.some((target) => !target.item || !selected(target))} onClick={() => { void prepare(); }}>{t('handoff.prepare')}</Button> : null}
    </> : <p>{t('common.loading')}</p>}
    {error || checkError ? <p role="alert" className="ms-inline-error">{error || checkError}</p> : null}
  </section>;
}

function HandoffTarget({ target, workspaceId, projectId, current, canCancel, canManage, selected, onSelect, onChanged }: {
  target: Target; workspaceId: string; projectId: string; current: boolean; canCancel: boolean; canManage: boolean; selected: string;
  onSelect: (value: string) => void; onChanged: () => void;
}) {
  const [note, setNote] = useState('');
  const [releaseUrl, setReleaseUrl] = useState('');
  const [externalId, setExternalId] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const urls = useRef<string[]>([]);
  useEffect(() => () => { urls.current.forEach((url) => URL.revokeObjectURL(url)); }, []);
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice(t('handoff.copied')); setError(null); }
    catch { setError(t('handoff.copyFailed')); }
  }
  async function download(assetId: string, filename: string) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      const blob = await fetchProductionAsset(workspaceId, projectId, assetId);
      const url = URL.createObjectURL(blob); urls.current.push(url);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
      setTimeout(() => { URL.revokeObjectURL(url); urls.current = urls.current.filter((entry) => entry !== url); }, 5000);
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function record(action: 'start' | 'failed' | 'published' | 'cancel') {
    if (!target.job || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      await recordManualHandoff(workspaceId, target.job.id, { action, note: note.trim(),
        ...(action === 'published' ? { releaseUrl: releaseUrl.trim(), ...(externalId.trim() ? { externalId: externalId.trim() } : {}) } : {}),
        ...(action === 'failed' ? { failureReason: failureReason.trim() } : {}) });
      onChanged();
    } catch (caught) { setError(caught instanceof Error ? caught.message : t('handoff.loadFailed')); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const nativeUrl = target.job?.nativeUrl ?? target.channels.find((channel) => channel.id === selected)?.nativeUrl;
  return <article className="ms-work-detail__block" aria-label={`${t('handoff.platform')} ${target.platform}`}>
    <h3>{target.platform}</h3>
    <Select label={t('handoff.account')} name={`handoffAccount-${target.platform}`} value={selected} disabled={!canManage || Boolean(target.job)} onChange={(event) => onSelect(event.target.value)}>
      <option value="">{t('handoff.selectAccount')}</option>
      {target.channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.accountName} {channel.accountHandle}</option>)}
    </Select>
    {target.job?.targetAccount ? <p>{target.job.targetAccount}</p> : null}
    {target.item ? <>
      <label className="ms-field"><span className="ms-field__label">{t('handoff.copyTitle')}</span><textarea className="ms-input" readOnly rows={2} value={target.item.title} /></label>
      <Button variant="secondary" disabled={!current} onClick={() => { void copy(target.item!.title); }}>{t('handoff.copyTitle')}</Button>
      <label className="ms-field"><span className="ms-field__label">{t('handoff.copyBody')}</span><textarea className="ms-input" readOnly rows={5} value={target.item.body} /></label>
      <Button variant="secondary" disabled={!current} onClick={() => { void copy(target.item!.body); }}>{t('handoff.copyBody')}</Button>
      {target.item.media.map((media) => <Button key={media.assetId} variant="secondary" disabled={busy} onClick={() => { void download(media.assetId, media.filename); }}>{t('handoff.download')} {media.filename}</Button>)}
      <ul>{target.item.manualChecklist.map((entry) => <li key={entry}>{entry}</li>)}</ul>
    </> : <p role="alert">{t('handoff.missingCopy')}</p>}
    {nativeUrl ? current ? <a href={nativeUrl} target="_blank" rel="noopener noreferrer">{t('handoff.native')}</a> : <p>{t('workReview.staleNative')}</p> : <p>{t('handoff.missingNative')}</p>}
    {target.job ? <>
      <p role="status" aria-label={t('handoff.status')}>{t(`handoff.status.${target.job.status}`)}</p>
      {target.job.failureReason ? <p className="ms-inline-error">{target.job.failureReason}</p> : null}
      {target.job.releaseUrl ? <p>{t('handoff.reportedEvidence')} <a href={target.job.releaseUrl} target="_blank" rel="noopener noreferrer">{target.job.releaseUrl}</a> · {target.job.externalId}</p> : null}
      {target.job.manualNote ? <p>{target.job.manualNote}</p> : null}
      <Input label={t('handoff.note')} name={`handoffNote-${target.platform}`} value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} disabled={busy || (!canManage && !canCancel)} />
      {['scheduled', 'failed'].includes(target.job.status) ? <Button variant="secondary" disabled={busy || !canCancel || !note.trim()} onClick={() => { void record('cancel'); }}>{t('workReview.cancelHandoff')}</Button> : null}
      {['scheduled', 'failed'].includes(target.job.status) ? <Button variant="secondary" disabled={busy || !current || !canManage || !note.trim()} onClick={() => { void record('start'); }}>{t('handoff.start')}</Button> : null}
      {target.job.status === 'publishing' || target.job.status === 'published' ? <>
        <Input label={t('handoff.releaseUrl')} name={`handoffUrl-${target.platform}`} value={releaseUrl} type="url" onChange={(event) => setReleaseUrl(event.target.value)} disabled={busy || !canManage} />
        <Input label={t('handoff.externalId')} name={`handoffId-${target.platform}`} value={externalId} maxLength={240} onChange={(event) => setExternalId(event.target.value)} disabled={busy || !canManage} />
        <Button variant="primary" disabled={busy || !canManage || !note.trim() || !/^https?:\/\//i.test(releaseUrl.trim())} onClick={() => { void record('published'); }}>{t('handoff.record')}</Button>
      </> : null}
      {target.job.status === 'publishing' ? <>
        <Input label={t('handoff.failureReason')} name={`handoffFailure-${target.platform}`} value={failureReason} maxLength={1000} onChange={(event) => setFailureReason(event.target.value)} disabled={busy || !canManage} />
        <Button variant="secondary" disabled={busy || !canManage || !note.trim() || !failureReason.trim()} onClick={() => { void record('failed'); }}>{t('handoff.fail')}</Button>
      </> : null}
    </> : <p>{t('handoff.notPrepared')}</p>}
    {notice ? <p role="status">{notice}</p> : null}
    {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
  </article>;
}
