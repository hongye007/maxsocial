'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { appInfo, buildDownloadUrl, hasNewBuild, hasNewDesktopVersion, readAppInfo, type AppInfo } from '../../lib/app-info';
import { getMaxSocialDesktop } from '../../lib/desktop/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button } from '../../ui/primitives';

type UpdateState = { status: 'idle' | 'checking' | 'current' | 'available' | 'error'; latest?: AppInfo };
const UpdateContext = createContext<{ state: UpdateState; check: () => Promise<void> } | null>(null);

export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  const activeRequest = useRef<AbortController | null>(null);
  const check = useCallback(async () => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    setState(previous => ({ ...previous, status: 'checking' }));
    try {
      const response = await fetch('/api/app-info', { cache: 'no-store', signal: controller.signal });
      const latest = response.ok ? readAppInfo(await response.json()) : null;
      if (!latest) throw new Error('Invalid app information');
      setState({ status: hasNewBuild(appInfo, latest) ? 'available' : 'current', latest });
    } catch {
      setState(previous => ({ ...previous, status: 'error' }));
    } finally {
      window.clearTimeout(timeout);
      activeRequest.current = null;
    }
  }, []);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void check(); };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      activeRequest.current?.abort();
    };
  }, [check]);
  return <UpdateContext.Provider value={{ state, check }}>{children}</UpdateContext.Provider>;
}

export function useAppUpdate() {
  const context = useContext(UpdateContext);
  if (!context) throw new Error('AppUpdateProvider is required');
  return context;
}

export function AppVersionFooter() {
  const { t, locale } = useI18n();
  const { state } = useAppUpdate();
  const [desktopVersion, setDesktopVersion] = useState<string>();
  useEffect(() => { setDesktopVersion(getMaxSocialDesktop()?.version); }, []);
  const latestVersion = state.latest?.version ?? appInfo.version;
  const desktopAvailable = hasNewDesktopVersion(desktopVersion, latestVersion);
  const available = state.latest && hasNewBuild(appInfo, state.latest);
  const shownVersion = desktopVersion ?? appInfo.version;
  const hasUpdate = Boolean(desktopAvailable || available);
  return <div className="cw-app-version">
    <Link
      href="/settings#about"
      title={`${t('settings.about.title')} · v${shownVersion}`}
      aria-label={`${t('settings.about.title')} · v${shownVersion}`}
      style={{ whiteSpace: 'nowrap', overflow: 'visible', textOverflow: 'clip', fontVariantNumeric: 'tabular-nums' }}
    >
      <span>v{shownVersion}</span>
    </Link>
    {desktopAvailable ? <a className="ms-button ms-button--ghost ms-button--sm cw-app-version-update" href={buildDownloadUrl(`MaxSocial-${encodeURIComponent(latestVersion)}-arm64.dmg`)} title={locale === 'zh-CN' ? `下载新版桌面端 v${latestVersion}` : `Download Desktop v${latestVersion}`}>
      <span><ArrowUpRight aria-hidden="true" />{t('settings.about.update')}</span>
    </a> : available ? <Button className="cw-app-version-update" size="sm" variant="ghost" onClick={() => window.location.reload()} title={t('settings.about.reloadHint')}>
      <ArrowUpRight aria-hidden="true" />{t('settings.about.update')}
    </Button> : null}
  </div>;
}
