'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, MessageSquareText, Send } from 'lucide-react';
import type { ProductFeedbackInput, ProductFeedbackRecord } from '@maxsocial/shared';
import { createProductFeedback, listProductFeedback } from '../../lib/api/client';
import { appInfo } from '../../lib/app-info';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Skeleton } from '../../ui/primitives';

export function FeedbackSettings({ workspaceId }: { workspaceId: string }) {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<ProductFeedbackInput['category']>('problem');
  const [content, setContent] = useState('');
  const [items, setItems] = useState<ProductFeedbackRecord[]>();
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    let active = true;
    setLoadError(false);
    void listProductFeedback(workspaceId).then(result => { if (active) setItems(result); })
      .catch(() => { if (active) setLoadError(true); });
    return () => { active = false; };
  }, [workspaceId, attempt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || content.trim().length < 5) return;
    savingRef.current = true;
    setSaving(true); setError(''); setSaved(false);
    try {
      const result = await createProductFeedback(workspaceId, { category, content: content.trim(), appVersion: appInfo.version, buildId: appInfo.buildId });
      setItems(previous => [result, ...(previous ?? [])].slice(0, 20));
      setContent(''); setSaved(true); inputRef.current?.focus();
    } catch {
      setError(t('settings.feedback.failed'));
    } finally { setSaving(false); savingRef.current = false; }
  }
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return <section className="cw-settings-support" aria-label={t('settings.nav.feedback')}>
    <form className="cw-feedback-form" onSubmit={event => void submit(event)}>
      <fieldset className="cw-feedback-types" disabled={saving}>
        <legend>{t('settings.feedback.type')}</legend>
        {(['problem', 'suggestion', 'other'] as const).map(value => <label key={value} className="cw-feedback-type">
          <input type="radio" name="feedback-category" value={value} checked={category === value} onChange={() => setCategory(value)} />
          <span>{t(`settings.feedback.${value}`)}</span>
        </label>)}
      </fieldset>
      <label className="ms-field">
        <span className="ms-field__label">{t('settings.feedback.content')}</span>
        <textarea ref={inputRef} id="feedback-content" className="ms-input ms-textarea cw-feedback-content" required minLength={5} maxLength={5000}
          rows={7} value={content} disabled={saving} placeholder={t('settings.feedback.placeholder')}
          aria-describedby="feedback-note" onChange={event => { setContent(event.target.value); setSaved(false); }} />
      </label>
      <div className="cw-feedback-submit">
        <p id="feedback-note">{t('settings.feedback.note')}<span>v{appInfo.version} · {content.length} / 5000</span></p>
        <Button type="submit" variant="primary" isLoading={saving} disabled={content.trim().length < 5}><Send aria-hidden="true" />{t('settings.feedback.submit')}</Button>
      </div>
      {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
      {saved ? <p className="cw-feedback-success" role="status"><Check aria-hidden="true" />{t('settings.feedback.saved')}</p> : null}
    </form>
    <div className="cw-feedback-history">
      <header><h2>{t('settings.feedback.history')}</h2><span>{t('settings.feedback.historyHint')}</span></header>
      {loadError ? <div className="cw-settings-inline-error" role="alert"><p>{t('settings.feedback.loadFailed')}</p><Button size="sm" onClick={() => setAttempt(value => value + 1)}>{t('common.refresh')}</Button></div>
        : !items ? <Skeleton /> : !items.length ? <div className="cw-settings-quiet-empty"><MessageSquareText aria-hidden="true" /><p>{t('settings.feedback.empty')}</p></div>
        : <ul>{items.map(item => <li key={item.id}>
          <header><Badge tone="neutral">{t(`settings.feedback.${item.category}`)}</Badge><time dateTime={item.createdAt}>{format.format(new Date(item.createdAt))}</time></header>
          <p>{item.content}</p><small>{t('settings.feedback.recorded')} · v{item.appVersion}</small>
        </li>)}</ul>}
    </div>
  </section>;
}
