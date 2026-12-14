'use client';

import { useEffect, useState } from 'react';
import { ApiError, recordManualHandoff, type PublishJobRecord } from '../../lib/api/client';
import { getMaxSocialDesktop, type PublishingBrowserAccount, type PublishingBrowserStatus } from '../../lib/desktop/client';
import { t } from '../../lib/i18n';
import { Button, Input } from '../../ui/primitives';

function useBrowserStatus({ workspaceId, channelId, platform }: PublishingBrowserAccount) {
  const [available, setAvailable] = useState<boolean>();
  const [status, setStatus] = useState<PublishingBrowserStatus['state']>();
  useEffect(() => {
    const browser = getMaxSocialDesktop()?.publishingBrowser;
    setAvailable(Boolean(browser));
    if (!browser) return;
    let active = true;
    const refresh = () => void browser.status({ workspaceId, channelId, platform }).then(({ state }) => {
      if (active) setStatus(state);
    }).catch(() => {
      if (active) setStatus(undefined);
    });
    refresh();
    window.addEventListener('focus', refresh);
    const interval = window.setInterval(refresh, 2000);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.clearInterval(interval);
    };
  }, [workspaceId, channelId, platform]);
  return { available, status, setStatus };
}

export function PublishingBrowserLogin({ account, summary = false }: { account: PublishingBrowserAccount; summary?: boolean }) {
  const { available, status, setStatus } = useBrowserStatus(account);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (available === undefined) return null;
  if (!available) return summary ? null : <p className="ms-settings-device-caption">{t('publishing.browser.desktopRequired')}</p>;
  const statusLabel = t(status === 'confirmed' ? 'publishing.browser.confirmed'
    : status === 'login_pending' ? 'publishing.browser.loginPending' : 'publishing.browser.firstLogin');
  if (summary) return status ? <span className="ms-settings-device-caption">{statusLabel}</span> : null;

  async function update(action: 'login' | 'confirm') {
    const browser = getMaxSocialDesktop()?.publishingBrowser;
    if (!browser || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await (action === 'login' ? browser.open(account, 'login') : browser.confirm(account));
      setStatus(result.state);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      setError(message.includes('Install Google Chrome')
        ? t('publishing.browser.chromeRequired') : t('publishing.browser.openError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ms-settings-rpa-strip">
      <div className="ms-settings-rpa-strip__info">
        <span className="ms-settings-rpa-strip__title">
          <i aria-hidden="true" data-state={status ?? 'not_opened'} />
          <strong>应用内独立浏览器</strong>
        </span>
        <span className="ms-settings-device-caption" role="status">
          {statusLabel}
        </span>
      </div>
      <div className="ms-row-actions">
        <Button size="sm" variant={status === 'confirmed' ? 'secondary' : 'primary'} disabled={busy} onClick={() => void update('login')}>
          {t(status === 'confirmed' ? 'publishing.browser.relogin' : 'publishing.browser.openLogin')}
        </Button>
        {status === 'login_pending' ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => void update('confirm')}>
          {t('publishing.browser.confirmLogin')}
        </Button> : null}
      </div>
      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
    </div>
  );
}

export function BrowserHandoffActions({ account, job, onUpdated }: {
  account: PublishingBrowserAccount;
  job: { id: string; nativeUrl: string | null; status: PublishJobRecord['status']; releaseUrl: string | null };
  onUpdated: (job: PublishJobRecord) => void;
}) {
  const { available, status } = useBrowserStatus(account);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [releaseUrl, setReleaseUrl] = useState('');
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const canStart = ['scheduled', 'publishing', 'failed'].includes(job.status);
  const canRecord = job.status === 'publishing';

  async function record(action: 'start' | 'published', openDesktop = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (openDesktop) {
        const browser = getMaxSocialDesktop()?.publishingBrowser;
        if (!browser) throw new Error(t('publishing.browser.openError'));
        await browser.open(account, 'publish');
      }
      const result = await recordManualHandoff(account.workspaceId, job.id, action === 'start'
        ? { action, note: t('publishing.browser.startedNote') }
        : { action, note: t('publishing.browser.publishedNote'), releaseUrl });
      onUpdated(result);
      if (action === 'published') setEvidenceOpen(false);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '';
      setError(caught instanceof ApiError ? message : message.includes('Install Google Chrome')
        ? t('publishing.browser.chromeRequired') : t('publishing.browser.openError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="ms-row-actions">
        {canStart && (available ? status === 'confirmed' ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void record('start', true)}>
            {t('publishing.browser.openWindow')}
          </Button>
        ) : <a href="/settings#channels">{t('publishing.browser.loginRequired')}</a> : available === false && job.nativeUrl ? (
          <a href={job.nativeUrl} target="_blank" rel="noopener noreferrer" onClick={() => void record('start')}>
            {t('publishing.workspace.openPlatform')}
          </a>
        ) : null)}
        {canRecord ? <Button size="sm" disabled={busy} onClick={() => setEvidenceOpen((value) => !value)}>
          {t('publishing.browser.addEvidence')}
        </Button> : null}
        {job.releaseUrl ? <a href={job.releaseUrl} target="_blank" rel="noopener noreferrer">{t('publishing.browser.openResult')}</a> : null}
      </div>
      {canRecord && evidenceOpen ? (
        <form className="ms-external-publishing__section" onSubmit={(event) => { event.preventDefault(); void record('published'); }}>
          <Input label={t('publishing.browser.workLink')} name={`external-handoff-link-${job.id}`} type="url" required maxLength={2000}
            value={releaseUrl} onChange={(event) => setReleaseUrl(event.target.value)} />
          <div className="ms-row-actions">
            <Button type="submit" size="sm" variant="primary" disabled={busy || !releaseUrl.trim()}>
              {t('publishing.browser.recordPublished')}
            </Button>
          </div>
        </form>
      ) : null}
      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
    </>
  );
}
