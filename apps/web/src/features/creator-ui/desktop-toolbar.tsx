'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTheme } from '../../design/themes/theme-provider';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { NotificationPopover } from './notification-popover';

type Direction = 'back' | 'forward';

type PageNavigation = EventTarget & {
  canGoBack: boolean;
  canGoForward: boolean;
  back(): { finished: Promise<unknown> };
  forward(): { finished: Promise<unknown> };
};

function getPageNavigation() {
  return (window as Window & { navigation?: PageNavigation }).navigation;
}

export function ToolbarIcon({ name }: { name: string }) {
  return <span className="cw-desktop-glyph" aria-hidden="true"
    style={{ '--cw-glyph': 'url(/desktop-toolbar/' + name + '.svg)' } as CSSProperties} />;
}

export function ToolbarActions({ assistant, children }: { assistant?: ReactNode; children?: ReactNode }) {
  const { locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const chinese = locale === 'zh-CN';
  const light = theme === 'light';
  const themeLabel = light
    ? (chinese ? '切换到暗色' : 'Switch to dark theme')
    : (chinese ? '切换到亮色' : 'Switch to light theme');

  return <div className="cw-desktop-toolbar-actions">
    {children}
    <NotificationPopover />
    <button type="button" aria-label={themeLabel} title={themeLabel} onClick={() => setTheme(light ? 'dark' : 'light')}>
      <ToolbarIcon name={light ? 'moon' : 'sun'} />
    </button>
    <button type="button" className="cw-desktop-language" aria-label={chinese ? 'Switch to English' : '切换到中文'}
      onClick={() => setLocale(chinese ? 'en-US' : 'zh-CN')}>{chinese ? 'EN' : '中文'}</button>
    {assistant}
  </div>;
}

export function DesktopToolbar({ label, tabIcon, sidebarOpen, onToggleSidebar, assistant, children }: {
  assistant?: ReactNode;
  label: string;
  tabIcon: ReactNode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  children?: ReactNode;
}) {
  const { locale } = useI18n();
  const [history, setHistory] = useState({ back: false, forward: false });
  const chinese = locale === 'zh-CN';
  const sidebarLabel = sidebarOpen
    ? (chinese ? '折叠侧栏' : 'Collapse sidebar')
    : (chinese ? '展开侧栏' : 'Expand sidebar');

  useEffect(() => {
    const navigation = getPageNavigation();
    if (!navigation) return;
    let frame = 0;
    const update = () => {
      const next = { back: navigation.canGoBack, forward: navigation.canGoForward };
      setHistory(current => current.back === next.back && current.forward === next.forward ? current : next);
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    navigation.addEventListener('currententrychange', scheduleUpdate);
    return () => {
      cancelAnimationFrame(frame);
      navigation.removeEventListener('currententrychange', scheduleUpdate);
    };
  }, []);

  function navigate(direction: Direction) {
    const navigation = getPageNavigation();
    if (!navigation || !(direction === 'back' ? navigation.canGoBack : navigation.canGoForward)) return;
    void navigation[direction]().finished.catch(() => {});
  }

  return <header className="cw-desktop-toolbar" aria-label={chinese ? '系统工具栏' : 'System toolbar'}>
    <div className="cw-desktop-toolbar-leading">
      <div className="cw-desktop-navigation">
        {(['back', 'forward'] as const).map(direction => {
          const title = direction === 'back' ? (chinese ? '后退' : 'Back') : (chinese ? '前进' : 'Forward');
          return <button key={direction} type="button" aria-label={title} title={title}
            disabled={!history[direction]} onClick={() => navigate(direction)}><ToolbarIcon name={direction} /></button>;
        })}
        <button type="button" aria-label={sidebarLabel} title={sidebarLabel} aria-controls="cw-desktop-sidebar"
          aria-expanded={sidebarOpen} onClick={onToggleSidebar}><ToolbarIcon name="sidebar" /></button>
      </div>
      <div className="cw-desktop-tab" title={label}>{tabIcon}<strong>{label}</strong></div>
    </div>
    <ToolbarActions assistant={assistant}>{children}</ToolbarActions>
  </header>;
}
