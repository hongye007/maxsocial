'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, RefreshCw } from 'lucide-react';
import { appInfo, buildDownloadUrl, hasNewBuild, hasNewDesktopVersion } from '../../lib/app-info';
import { getMaxSocialDesktop } from '../../lib/desktop/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button } from '../../ui/primitives';
import { useAppUpdate } from './app-update-provider';

export function AboutSettings() {
  const { t, locale } = useI18n();
  const zh = locale === 'zh-CN';
  const { state, check } = useAppUpdate();
  const [desktopVersion, setDesktopVersion] = useState<string>();
  useEffect(() => { setDesktopVersion(getMaxSocialDesktop()?.version); }, []);
  const latestVersion = state.latest?.version ?? appInfo.version;
  const desktopAvailable = hasNewDesktopVersion(desktopVersion, latestVersion);
  const available = state.latest && hasNewBuild(appInfo, state.latest);
  const dmgDownloadHref = buildDownloadUrl(`MaxSocial-${encodeURIComponent(latestVersion)}-arm64.dmg`);
  const statusText = desktopAvailable
    ? (zh ? `发现新版桌面客户端 v${latestVersion}（当前安装 v${desktopVersion}）。` : `Desktop update v${latestVersion} is available (installed v${desktopVersion}).`)
    : available
      ? t('settings.about.available')
      : state.status === 'current'
        ? t('settings.about.current')
        : state.status === 'error'
          ? t('settings.about.failed')
          : t('settings.about.checking');
  const hintText = desktopAvailable
    ? (zh ? '下载新版 DMG 覆盖安装后，完全退出（Cmd + Q）并重新打开即可生效。' : 'Download the new DMG, replace the app, then fully quit (Cmd + Q) and reopen.')
    : t('settings.about.updateHint');
  const handleCheckUpdates = async () => {
    await check();
    const updater = (getMaxSocialDesktop() as { updater?: { check?: (interactive?: boolean) => Promise<unknown> } } | null)?.updater;
    if (updater?.check) {
      await updater.check(true).catch(() => undefined);
    }
  };
  return <section className="cw-settings-about" aria-label={t('settings.about.title')}>
    <div className="cw-about-brand"><img src="/maxsocial-icon.png?v=2" width={48} height={48} alt="" />
      <div><h2>MaxSocial</h2><p>{t('settings.about.tagline')}</p></div>
    </div>
    <dl className="cw-about-details">
      <div>
        <dt>{desktopVersion ? (zh ? '客户端版本' : 'Desktop version') : t('settings.about.version')}</dt>
        <dd>
          v{desktopVersion ?? appInfo.version}
          {!desktopVersion && appInfo.version === '0.0.0' ? <span>{t('settings.about.development')}</span> : null}
          {desktopVersion && appInfo.version !== desktopVersion ? (
            <span style={{ marginLeft: 8, fontSize: 12, opacity: 0.7 }}>
              {zh ? `云端 v${appInfo.version}` : `Cloud v${appInfo.version}`}
            </span>
          ) : null}
        </dd>
      </div>
      <div><dt>{t('settings.about.platform')}</dt><dd>{desktopVersion ? (zh ? 'macOS 桌面端' : 'macOS Desktop') : (zh ? 'Web 浏览器' : 'Web Browser')}</dd></div>
      <div><dt>{t('settings.about.build')}</dt><dd className="cw-about-code">{appInfo.buildId}</dd></div>
      {appInfo.commit ? <div><dt>{t('settings.about.commit')}</dt><dd className="cw-about-code">{appInfo.commit}</dd></div> : null}
      {appInfo.builtAt ? <div><dt>{t('settings.about.builtAt')}</dt><dd>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(appInfo.builtAt))}</dd></div> : null}
    </dl>
    <div className="cw-about-updates">
      <div className="cw-about-updates-copy">
        <div className="cw-about-updates-head">
          <h3>{t('settings.about.updates')}</h3>
          {desktopAvailable ? <span className="cw-about-update-badge">v{latestVersion}</span> : null}
        </div>
        <p role="status">{statusText}</p>
        <small>{hintText}</small>
      </div>
      <div className="cw-about-updates-actions">
        <Button variant="secondary" isLoading={state.status === 'checking'} onClick={() => void handleCheckUpdates()}><RefreshCw aria-hidden="true" />{t('settings.about.check')}</Button>
        {desktopAvailable ? <a className="ms-button ms-button--primary ms-button--md" href={dmgDownloadHref}><span><Download aria-hidden="true" />{zh ? `下载 v${latestVersion}` : `Download v${latestVersion}`}</span></a>
          : available ? <Button variant="primary" onClick={() => window.location.reload()} title={t('settings.about.reloadHint')}><ArrowUpRight aria-hidden="true" />{t('settings.about.reload')}</Button>
          : null}
      </div>
    </div>
  </section>;
}
