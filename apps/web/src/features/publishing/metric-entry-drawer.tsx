'use client';

import { useState, type FormEvent } from 'react';
import { createPublishMetricSnapshot, type PublishJobRecord } from '../../lib/api/client';
import { Button, Drawer, Input } from '../../ui/primitives';
import { checkpointLabel, isVideoPlatform, platformOf, suggestedObservationTime, type CheckpointKey } from './review-checkpoints';
import { engagementHint, platformName } from './review-labels';

const pad = (value: number) => String(value).padStart(2, '0');
const toLocalInput = (time: number) => { const date = new Date(time); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; };
const fields = ['impressions', 'engagements', 'comments', 'shares', 'saves', 'clicks'] as const;
type Field = typeof fields[number];

export type MetricEntryTarget = { job: PublishJobRecord; checkpoint: CheckpointKey | null; title: string };

export function MetricEntryDrawer({ workspaceId, target, zh, onClose, onSaved }: {
  workspaceId: string; target: MetricEntryTarget | null; zh: boolean; onClose: () => void; onSaved: (message: string) => void;
}) {
  if (!target) return null;
  return <MetricEntryForm key={`${target.job.id}:${target.checkpoint}`} workspaceId={workspaceId} target={target} zh={zh} onClose={onClose} onSaved={onSaved} />;
}

function MetricEntryForm({ workspaceId, target, zh, onClose, onSaved }: {
  workspaceId: string; target: MetricEntryTarget; zh: boolean; onClose: () => void; onSaved: (message: string) => void;
}) {
  const text = (cn: string, en: string) => zh ? cn : en;
  const { job, checkpoint, title } = target;
  const platform = platformOf(job);
  const [observedAt, setObservedAt] = useState(() => toLocalInput(suggestedObservationTime(job, checkpoint)));
  const [values, setValues] = useState<Record<Field, string>>({ impressions: '', engagements: '', comments: '', shares: '', saves: '', clicks: '' });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const linked = Boolean(job.releaseUrl || job.externalId);
  const labels: Record<Field, string> = {
    impressions: isVideoPlatform(platform) ? text('播放 / 曝光', 'Views / impressions') : text('曝光', 'Impressions'),
    engagements: text('互动总数', 'Total engagements'), comments: text('评论', 'Comments'), shares: text('分享', 'Shares'),
    saves: text('收藏', 'Saves'), clicks: text('点击', 'Clicks')
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const numbers = Object.fromEntries(fields.map((key) => [key, values[key].trim() === '' ? 0 : Number(values[key])])) as Record<Field, number>;
    const time = new Date(observedAt).getTime();
    if (fields.some((key) => !Number.isInteger(numbers[key]) || numbers[key] < 0)) return setError(text('数值需为不小于 0 的整数。', 'Values must be whole numbers ≥ 0.'));
    if (!numbers.impressions) return setError(text(`请填写「${labels.impressions}」。`, `Enter ${labels.impressions}.`));
    if (values.engagements.trim() === '') return setError(text('请填写互动总数（没有互动填 0）。', 'Enter total engagements (0 if none).'));
    if (!Number.isFinite(time) || time > Date.now()) return setError(text('观察时间不能晚于现在。', 'Observation time cannot be in the future.'));
    if (job.publishedAt && time < Date.parse(job.publishedAt)) return setError(text('观察时间不能早于发布时间。', 'Observation time cannot be before publication.'));
    setBusy(true); setError('');
    try {
      await createPublishMetricSnapshot(workspaceId, job.id, { ...numbers, snapshotAt: new Date(time).toISOString(), source: 'manual', note: note.trim() || undefined });
      onSaved(text(`已保存 ${platformName(platform, zh)} ${checkpoint ? checkpointLabel(checkpoint, zh) + ' ' : ''}观察`, `Saved ${platformName(platform, zh)} ${checkpoint ? checkpointLabel(checkpoint, zh) + ' ' : ''}observation`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text('保存失败', 'Save failed'));
    } finally { setBusy(false); }
  }

  return <Drawer isOpen onClose={onClose} className="cw-metric-drawer"
    title={checkpoint ? text(`录入 ${checkpointLabel(checkpoint, zh)} 指标`, `Record ${checkpointLabel(checkpoint, zh)} metrics`) : text('录入指标', 'Record metrics')}
    description={`${title} · ${platformName(platform, zh)} · ${job.targetAccount || job.channel?.accountName || text('未标注账号', 'Unknown account')}`}>
    {!linked ? <p className="cw-analytics-guidance">{text('这条发布还没有平台链接或作品 ID。先在「我的发布」补齐发布证据，再录入指标。', 'This post has no platform URL or ID yet. Add release evidence in My Publishing first.')}</p> :
    <form className="cw-metric-form" onSubmit={submit} noValidate>
      <Input label={text('观察时间', 'Observed at')} name="metric-observed-at" type="datetime-local" value={observedAt} onChange={(event) => setObservedAt(event.target.value)} required />
      <div className="cw-metric-form__grid">
        {fields.map((key) => <Input key={key} label={labels[key]} name={`metric-${key}`} inputMode="numeric" min={0} value={values[key]} placeholder="—"
          onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value.replace(/[,\s]/g, '') }))} required={key === 'impressions' || key === 'engagements'} />)}
      </div>
      <p className="cw-metric-form__hint">{text(`互动总数 = ${engagementHint(platform, zh)}。数值为发布至今的累计值；不同平台的互动率不直接相加。`, `Engagements = ${engagementHint(platform, zh)}. Values are cumulative since publication; rates are not summed across platforms.`)}</p>
      <label className="ms-field"><span className="ms-field__label">{text('备注（可选）', 'Note (optional)')}</span>
        <textarea className="ms-textarea" rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder={text('例如：被推荐到热门页', 'e.g. featured on the trending page')} /></label>
      {error && <p className="ms-field__error" role="alert">{error}</p>}
      <footer className="cw-metric-form__footer">
        <small>{text('来源：手工录入（运营填报，未经平台核验）', 'Source: manual entry (operator-reported, not platform-verified)')}</small>
        <Button type="submit" variant="primary" disabled={busy}>{busy ? text('正在保存…', 'Saving…') : text('保存观察', 'Save observation')}</Button>
      </footer>
    </form>}
  </Drawer>;
}
