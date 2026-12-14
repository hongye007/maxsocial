'use client';

import { localCliModelPattern, localCliProviderIds } from '@maxsocial/shared';
import { Check, ChevronDown, ChevronRight, Copy, Cpu, Info, MessageSquareText, Search, ShieldCheck } from 'lucide-react';
import { FeedbackSettings } from './feedback-settings';
import { AboutSettings } from './about-settings';
import { CreationChannelSettings, type CreationTab } from './creation-channel-settings';
import { GpuSettings } from './gpu-settings';
import { SearchSettings } from './search-settings';
import { StorageSettings } from './storage-settings';
import { RenderPerformanceSettings } from './render-performance-settings';
import {AppearancePreferences} from './appearance-preferences';
import {useI18n} from '../../lib/i18n/i18n-provider';
import { useEffect, useState } from 'react';
import type { ComponentProps, FormEvent } from 'react';

import {
  ApiError,
  createChannel,
  createRuntimePairingCode,
  getApiBaseUrl,
  getLocalRuntimeReadiness,
  getStoredAuthToken,
  getNotificationPreferences,
  getPersonalCaptureToken,
  rotatePersonalCaptureToken,
  type PersonalMobileCaptureTokenRecord,
  getCurrentUser,
  getStoredWorkspaceId,
  getYouTubeOAuthSettings,
  saveYouTubeOAuthSettings,
  beginYouTubeAuthorization,
  beginFacebookPageAuthorization,
  connectAuthorizedFacebookPage,
  loadAuthorizedFacebookPages,
  listChannels,
  listChannelProviders,
  pollTelegramConnect,
  startTelegramConnect,
  setWorkspaceCliModel,
  setWorkspaceDefaultCli,
  testChannelApi,
  updateChannel,
  updateNotificationPreferences,
  type ChannelProviderRecord,
  type ChannelRecord,
  type CurrentUserResponse,
  type LocalRuntimeReadinessRecord,
  type NotificationPreferenceRecord,
  type YouTubeOAuthSettings
} from '../../lib/api/client';
import { getMaxSocialDesktop, isPublishingBrowserPlatform, type DesktopRuntimeStatus, type PublishingBrowserPlatform } from '../../lib/desktop/client';
import { LogsPage } from '../logs/logs-page';
import { getRuntimeLocale, t, type MessageKey } from '../../lib/i18n';
import { PublishingBrowserLogin } from '../publishing/publishing-browser-handoff';
import { Badge, Button, Drawer, EmptyState, Input, Panel, Select, Skeleton } from '../../ui/primitives';

type BadgeTone = ComponentProps<typeof Badge>['tone'];
export type SettingsSectionId =
  | 'personal'
  | 'creation'
  | 'search'
  | 'gpu'
  | 'channels'
  | 'device'
  | 'storage'
  | 'feedback'
  | 'about'
  | 'system-logs';
const settingsSections = {
  personal: { label: 'settings.nav.personal', description: 'settings.section.personal', terms: '登录 email sign in' },
  creation: { label: 'settings.nav.creation', description: 'settings.section.creation', terms: '配音 生图 voice image AI' },
  search: { label: 'settings.nav.webSearch', description: 'settings.section.webSearch', terms: '搜索 联网 千方 qianfang web search research 热点 抓取' },
  gpu: { label: 'settings.nav.gpu', description: 'settings.section.gpu', terms: 'GPU 算力 ComfyUI Colab CompShare H3 Qwen 角色替换 worker' },
  channels: { label: 'settings.nav.channels', description: 'settings.section.channels', terms: '平台 凭证 channels credentials' },
  device: { label: 'settings.nav.device', description: 'settings.section.device', terms: '本机 电脑 Mac CLI runtime' },
  storage: { label: 'settings.nav.storage', description: 'settings.section.storage', terms: '存储 本地 云端 R2 Google Drive backup' },
  feedback: { label: 'settings.nav.feedback', description: 'settings.section.feedback', terms: '意见 建议 问题 反馈 feedback bug help' },
  about: { label: 'settings.about.title', description: 'settings.section.about', terms: '关于 版本 更新 about version update build' },
  'system-logs': { label: 'settings.nav.systemLogs', description: 'settings.section.audit', terms: '日志 logs events' }
} satisfies Record<SettingsSectionId, { label: MessageKey; description: MessageKey; terms: string }>;

type NotificationPreferenceKey = keyof Pick<
  NotificationPreferenceRecord,
  'criticalEmails' | 'successEmails' | 'failureEmails' | 'reviewEmails' | 'weeklyDigest'
>;

type SettingsState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'ready'; session: CurrentUserResponse }
  | { status: 'error'; message: string; retryable: boolean };

type ChannelSettingValue = string | boolean;
const runtimeStatusRefreshMs = 5000;

export function SettingsPage({
  activeSection,
  onActiveSectionChange
}: {
  activeSection: SettingsSectionId;
  onActiveSectionChange: (sectionId: SettingsSectionId) => void;
}) {
  const [state, setState] = useState<SettingsState>({ status: 'loading' });
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!getStoredAuthToken()) {
      setState({ status: 'anonymous' });
      return;
    }

    let active = true;

    async function loadSettings() {
      try {
        const session = await getCurrentUser({ timeoutMs: 10000 });
        if (active) setState({ status: 'ready', session });
      } catch (caught) {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 401) {
          setState({ status: 'anonymous' });
          return;
        }

        setState({
          status: 'error',
          retryable: caught instanceof ApiError
            ? caught.status >= 500 || caught.status === 408 || caught.status === 429
            : caught instanceof TypeError || (caught instanceof Error && caught.name === 'AbortError'),
          message: caught instanceof Error && caught.name === 'AbortError'
            ? t('settings.error.timeout')
            : caught instanceof Error ? caught.message : t('settings.error.description')
        });
      }
    }

    void loadSettings();

    return () => {
      active = false;
    };
  }, [loadAttempt]);

  useEffect(() => {
    if (activeSection !== 'device' || state.status !== 'error' || !state.retryable) return;
    const timer = window.setTimeout(() => setLoadAttempt(attempt => attempt + 1), runtimeStatusRefreshMs);
    return () => window.clearTimeout(timer);
  }, [activeSection, state]);

  function retrySettings() {
    setState({ status: 'loading' });
    setLoadAttempt(attempt => attempt + 1);
  }


  return (
    <div className={`ms-resource-page ms-settings-page${state.status === 'ready' ? ' ms-settings-page--ready' : ''}`}>
      {state.status === 'loading' ? <LoadingSettings /> : null}
      {state.status === 'anonymous' ? <AnonymousSettings /> : null}
      {state.status === 'error' ? <ErrorSettings message={state.message} onRetry={retrySettings} /> : null}
      {state.status === 'ready' ? (
        <ReadySettings
          activeSection={activeSection}
          onActiveSectionChange={onActiveSectionChange}
          session={state.session}
        />
      ) : null}
    </div>
  );
}

function ReadySettings({
  activeSection,
  onActiveSectionChange,
  session
}: {
  activeSection: SettingsSectionId;
  onActiveSectionChange: (sectionId: SettingsSectionId) => void;
  session: CurrentUserResponse;
}) {
  const { t } = useI18n();
  const workspace = session.workspaces.find((item) => item.id === getStoredWorkspaceId()) ?? session.workspaces[0];
  const canManageSettings = workspace?.role === 'owner' || workspace?.role === 'admin';
  const requiresAdmin = !canManageSettings && isAdminSettingsSectionId(activeSection);
  const visibleSection = activeSection;
  const contentMode = settingsContentMode(visibleSection);

  return (
    <div className="cw-settings"><div className="ms-settings-workbench">
      <SettingsLocalNav
        activeSection={visibleSection}
        canManageSettings={canManageSettings}
        onSelect={onActiveSectionChange}
      />
      <div className={`ms-settings-workbench__content ms-settings-workbench__content--${contentMode}`}>
        <header className="ms-settings-section-heading">
          <h1>{t(settingsSections[visibleSection].label)}</h1>
          <p>{t(settingsSections[visibleSection].description)}</p>
        </header>
        {requiresAdmin ? <EmptyState title={t('settings.scope.adminRequired')} description={t('settings.scope.adminRequiredDescription')} /> : null}
        {!requiresAdmin && visibleSection === 'personal' ? <PersonalSettings session={session} workspaceId={workspace?.id} /> : null}
        {!requiresAdmin && visibleSection === 'creation' && workspace ? <CreationSettings key={workspace.id} workspaceId={workspace.id} canManage={canManageSettings} /> : null}
        {!requiresAdmin && visibleSection === 'search' && workspace ? <SearchSettings key={workspace.id} workspaceId={workspace.id} canManage={canManageSettings} /> : null}
        {!requiresAdmin && visibleSection === 'gpu' && workspace ? <GpuSettings key={workspace.id} workspaceId={workspace.id} canManage={canManageSettings} /> : null}
        {!requiresAdmin && visibleSection === 'channels' && workspace ? <ChannelConfigurationSection key={workspace.id} workspaceId={workspace.id} canConfigureOAuth={canManageSettings} canManage={canManageSettings || workspace.role === 'operator'} /> : null}
        {!requiresAdmin && visibleSection === 'device' && workspace ? <DeviceSettings key={workspace.id} workspaceId={workspace.id} canPair={canManageSettings} /> : null}
        {!requiresAdmin && visibleSection === 'storage' && workspace ? <StorageSettings key={workspace.id} workspaceId={workspace.id} canManage={canManageSettings} /> : null}
        {visibleSection === 'feedback' && workspace ? <FeedbackSettings key={workspace.id} workspaceId={workspace.id} /> : null}
        {visibleSection === 'about' ? <AboutSettings /> : null}
        {!requiresAdmin && visibleSection === 'system-logs' && canManageSettings && workspace ? <LogsPage key={workspace.id} workspaceId={workspace.id} /> : null}
        {!requiresAdmin && !workspace && visibleSection !== 'personal' && visibleSection !== 'about' ? (
          <EmptyState title={t('settings.workspace.emptyTitle')} description={t('settings.workspace.emptyDescription')} />
        ) : null}
      </div>
    </div></div>
  );
}

function SettingsLocalNav({
  activeSection,
  canManageSettings,
  onSelect
}: {
  activeSection: SettingsSectionId;
  canManageSettings: boolean;
  onSelect: (sectionId: SettingsSectionId) => void;
}) {
  const { locale, t } = useI18n();
  const [search, setSearch] = useState('');
  const [isDirectoryOpen, setDirectoryOpen] = useState(false);

  function selectSection(id: SettingsSectionId) {
    setDirectoryOpen(false);
    setSearch('');
    onSelect(id);
  }
  const query = search.trim().toLocaleLowerCase(locale);
  const matchingSections = (Object.keys(settingsSections) as SettingsSectionId[]).filter((id) => {
    const section = settingsSections[id];
    return (!isAdminSettingsSectionId(id) || canManageSettings) &&
      (!query || `${t(section.label)} ${t(section.description)} ${section.terms}`.toLocaleLowerCase(locale).includes(query));
  });
  const primary = matchingSections.filter(id => id !== 'feedback' && id !== 'system-logs' && id !== 'about');
  const support = matchingSections.filter(id => id === 'feedback' || id === 'system-logs');
  const about = matchingSections.includes('about');
  const searchLabel = t('settings.nav.search');
  return (
    <aside className="ms-settings-sidebar">
      <div className="ms-settings-directory-toggle">
        <Button variant="secondary" aria-expanded={isDirectoryOpen} aria-controls="settings-directory" onClick={() => setDirectoryOpen(!isDirectoryOpen)}>
          {t('settings.nav.directory')}
        </Button>
      </div>
      <div id="settings-directory" className="ms-settings-directory" data-open={isDirectoryOpen}>
      <form className="cw-settings-search" role="search" onSubmit={event => {
        event.preventDefault();
        const first = matchingSections[0];
        if (query && first) selectSection(first);
      }}>
        <span className="cw-settings-icon" data-icon="search" aria-hidden="true" />
        <input aria-label={searchLabel} placeholder={searchLabel} type="search" value={search} onChange={event => setSearch(event.target.value)} />
      </form>
      <nav className="ms-settings-nav" aria-label={t('settings.nav.label')}>
        <div className="cw-settings-nav-group">
          {primary.map(id => <button
            aria-current={activeSection === id ? 'page' : undefined}
            className="ms-settings-nav__item"
            key={id}
            onClick={() => selectSection(id)}
            type="button"
          >
            {id === 'gpu' ? <Cpu aria-hidden="true" /> : <span className="cw-settings-icon" data-icon={id} aria-hidden="true" />}
            <strong>{t(settingsSections[id].label)}</strong>
          </button>)}
        </div>
        {support.length ? <div className="cw-settings-nav-group cw-settings-nav-group--separated">
          {support.map(id => <button
            aria-current={activeSection === id ? 'page' : undefined}
            className="ms-settings-nav__item" key={id} onClick={() => selectSection(id)} type="button"
          >{id === 'feedback' ? <MessageSquareText aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}<strong>{t(settingsSections[id].label)}</strong></button>)}
        </div> : null}
        {about ? <div className="cw-settings-nav-group cw-settings-nav-group--about">
          <button aria-current={activeSection === 'about' ? 'page' : undefined} className="ms-settings-nav__item" onClick={() => selectSection('about')} type="button">
            <Info aria-hidden="true" /><strong>{t('settings.about.title')}</strong>
          </button>
        </div> : null}
        {!matchingSections.length && <p className="cw-settings-search-empty" role="status">{t('settings.nav.noMatches')}</p>}
      </nav>
      </div>
    </aside>
  );
}

function PersonalSettings({ session, workspaceId }: { session: CurrentUserResponse; workspaceId?: string }) {
  const { t } = useI18n();
  const [tab, setTab] = useState('account');
  const tabs = [
    { id: 'account', label: t('settings.nav.account') },
    ...(workspaceId ? [{ id: 'api-key', label: '个人密钥' }] : []),
    { id: 'appearance', label: t('settings.nav.preferences') },
    ...(workspaceId ? [{ id: 'notifications', label: t('settings.nav.notifications') }] : [])
  ];
  const selected = tabs.find(item => item.id === tab) ?? tabs[0];

  return <div className="ms-settings-section-stack">
    <div className="ms-settings-creation-tabs" role="tablist" aria-label={t('settings.nav.personal')}>
      {tabs.map((item, index) => <button key={item.id} type="button" role="tab"
        id={`settings-personal-tab-${item.id}`} aria-selected={item.id === selected.id}
        aria-controls="settings-personal-panel" tabIndex={item.id === selected.id ? 0 : -1}
        onClick={() => setTab(item.id)}
        onKeyDown={event => {
          const nextIndex = event.key === 'ArrowRight' ? (index + 1) % tabs.length
            : event.key === 'ArrowLeft' ? (index - 1 + tabs.length) % tabs.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
          if (nextIndex < 0) return;
          event.preventDefault();
          setTab(tabs[nextIndex].id);
          document.getElementById(`settings-personal-tab-${tabs[nextIndex].id}`)?.focus();
        }}>{item.label}</button>)}
    </div>
    <div role="tabpanel" id="settings-personal-panel" aria-labelledby={`settings-personal-tab-${selected.id}`}>
      {selected.id === 'account' ? <AccountSecuritySection session={session} /> : null}
      {selected.id === 'api-key' && workspaceId ? <PersonalCaptureTokenSection key={workspaceId} workspaceId={workspaceId} /> : null}
      {selected.id === 'appearance' ? <AppearancePreferences /> : null}
      {selected.id === 'notifications' && workspaceId ? <PreferencesSection key={workspaceId} workspaceId={workspaceId} /> : null}
    </div>
  </div>;
}

function AccountSecuritySection({ session }: { session: CurrentUserResponse }) {
  return (
    <div className="ms-settings-section-stack">
      <section className="ms-section" aria-labelledby="settings-account-heading">
        <div className="ms-section__header"><h2 id="settings-account-heading">{t('settings.accountSecurity.title')}</h2></div>
        <div className="ms-dashboard-snapshot">
          <SettingsRow label={t('settings.account.name')} value={session.user.name} />
          <SettingsRow label={t('settings.account.email')} value={session.user.email} />
        </div>
      </section>
      <section className="ms-section" aria-labelledby="settings-identities-heading">
        <div className="ms-section__header"><h2 id="settings-identities-heading">{t('settings.identities.title')}</h2></div>
        {session.user.identities.length ? (
          <div className="ms-list">
            {session.user.identities.map((identity) => (
              <article className="ms-list__row" key={`${identity.provider}-${identity.email}`}>
                <div>
                  <h3>{providerLabel(identity.provider)}</h3>
                  <p>{identity.email}</p>
                </div>
                <span>{identity.lastLoginAt ? `${t('settings.identities.lastUsed')} · ${formatDateTime(identity.lastLoginAt)}` : t('settings.identities.linked')}</span>
              </article>
            ))}
          </div>
        ) : <p>{t('settings.identities.empty')}</p>}
      </section>
    </div>
  );
}

function PersonalCaptureTokenSection({ workspaceId }: { workspaceId: string }) {
  const [record, setRecord] = useState<PersonalMobileCaptureTokenRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState<'token' | 'endpoint' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getPersonalCaptureToken(workspaceId)
      .then((res) => { if (active) setRecord(res); })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : '加载个人采集密钥失败。');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceId]);

  const endpointUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/integrations/mobile-capture`
    : '/api/integrations/mobile-capture';

  async function copyValue(kind: 'token' | 'endpoint', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied((curr) => (curr === kind ? null : curr)), 2000);
    } catch {
      setError('复制失败，请手动选中复制。');
    }
  }

  async function handleRotate() {
    if (rotating) return;
    if (!window.confirm('确认轮转个人通用密钥吗？轮转后旧密钥会立即失效，需要在手机快捷指令及其他外部集成中更新为新密钥。')) {
      return;
    }
    setRotating(true);
    setError(null);
    setNotice(null);
    try {
      const next = await rotatePersonalCaptureToken(workspaceId);
      setRecord(next);
      setRevealed(true);
      setNotice('已生成新密钥，旧密钥已立即失效。');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '轮转密钥失败，请稍后重试。');
    } finally {
      setRotating(false);
    }
  }

  return (
    <div className="ms-settings-section-stack">
      <section className="ms-section" aria-labelledby="settings-capture-token-heading">
        <div className="ms-section__header">
          <div>
            <h2 id="settings-capture-token-heading">个人通用密钥（Personal API Key）</h2>
            <p className="ms-settings-device-caption">
              与当前账号及工作区一一绑定、严格隔离。可用于手机快捷指令采集，以及后续外部脚本、Webhook 与自动化扩展接入；支持随时查看与轮转。
            </p>
          </div>
        </div>
        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        {notice ? <p className="ms-inline-status" role="status">{notice}</p> : null}
        {loading ? (
          <p className="ms-settings-device-caption">正在加载个人通用密钥…</p>
        ) : record ? (
          <div className="ms-settings-section-stack">
            <div className="ms-dashboard-snapshot">
              <SettingsRow label="个人密钥（Bearer / x-capture-secret）" value={revealed ? record.token : record.maskedToken} />
              <SettingsRow label="快捷指令采集接口（HTTPS 域名）" value={endpointUrl} />
              <SettingsRow label="上次轮转时间" value={formatDateTime(record.rotatedAt)} />
              <SettingsRow label="最近使用时间" value={record.lastUsedAt ? formatDateTime(record.lastUsedAt) : '尚未使用'} />
            </div>
            <div className="ms-row-actions">
              <Button size="sm" variant="secondary" onClick={() => setRevealed((prev) => !prev)}>
                {revealed ? '隐藏密钥' : '查看密钥'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void copyValue('token', record.token)}>
                {copied === 'token' ? '已复制密钥' : '复制密钥'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void copyValue('endpoint', endpointUrl)}>
                {copied === 'endpoint' ? '已复制地址' : '复制采集接口'}
              </Button>
              <Button size="sm" variant="ghost" isLoading={rotating} onClick={() => void handleRotate()}>
                轮转密钥
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function PreferencesSection({ workspaceId }: { workspaceId: string }) {
  const [preferences, setPreferences] = useState<NotificationPreferenceRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void getNotificationPreferences(workspaceId)
      .then((result) => { if (active) setPreferences(result); })
      .catch(() => { if (active) setError(t('settings.preferences.loadFailed')); });
    return () => { active = false; };
  }, [workspaceId, loadAttempt]);

  async function handlePreferenceChange(key: NotificationPreferenceKey, value: boolean) {
    if (isSaving) return;
    setIsSaving(true);
    setError(null);
    setSaved(false);
    try {
      setPreferences(await updateNotificationPreferences(workspaceId, { [key]: value }));
      setSaved(true);
    } catch {
      setError(t('settings.preferences.updateFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  const choices = ['criticalEmails', 'failureEmails', 'reviewEmails', 'successEmails', 'weeklyDigest'] as const;

  return (
    <section className="ms-section cw-settings-notifications" aria-labelledby="settings-preferences-heading">
      <div className="ms-section__header"><h2 id="settings-preferences-heading">{t('settings.nav.notifications')}</h2></div>
      <p>{t('settings.preferences.scope')}</p>
      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
      {saved ? <p role="status" className="ms-inline-status">{t('settings.scope.saved')}</p> : null}
      {preferences ? (
        <>
          {preferences.emailSuppressedAt ? <p role="status">{t('settings.preferences.emailSuppressed')}</p> : null}
          <div className="ms-notification-preferences">
            {choices.map((key) => (
              <PreferenceToggle key={key} checked={preferences[key]} disabled={isSaving}
                label={t(`settings.preferences.${key}`)} name={key} onChange={handlePreferenceChange} />
            ))}
          </div>
        </>
      ) : error ? (
        <Button variant="secondary" onClick={() => { setError(null); setLoadAttempt((attempt) => attempt + 1); }}>{t('common.refresh')}</Button>
      ) : <Skeleton />}
    </section>
  );
}

function PreferenceToggle({
  checked,
  disabled,
  label,
  name,
  onChange
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  name: NotificationPreferenceKey;
  onChange: (key: NotificationPreferenceKey, value: boolean) => void;
}) {
  return (
    <label className="ms-preference-toggle">
      <input
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(name, event.currentTarget.checked)}
        type="checkbox"
      />
      <span>{label}</span>
    </label>
  );
}

const defaultCorePublishingPlatforms = ['youtube', 'douyin', 'xiaohongshu', 'tiktok', 'x', 'facebook', 'wechat_channels'] as const;
const apiReadyPlatforms = new Set(['youtube', 'facebook_page', 'telegram', 'slack', 'discord']);

function pinnedPlatformsStorageKey(workspaceId: string) {
  return `maxsocial:pinned-platforms:${workspaceId}`;
}

function readPinnedPlatforms(workspaceId: string): string[] {
  if (typeof window === 'undefined') return [...defaultCorePublishingPlatforms];
  try {
    const raw = window.localStorage.getItem(pinnedPlatformsStorageKey(workspaceId));
    if (!raw) return [...defaultCorePublishingPlatforms];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((item): item is string => typeof item === 'string' && item.trim().length > 0)) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [...defaultCorePublishingPlatforms];
}

function defaultAccessModeForProvider(providerId: string, channel?: ChannelRecord): 'api' | 'rpa' {
  if (channel?.settings?.accessMode === 'api' || channel?.settings?.accessMode === 'rpa') {
    return channel.settings.accessMode;
  }
  if (channel) {
    return channel.connectionMode === 'manual' ? 'rpa' : 'api';
  }
  return apiReadyPlatforms.has(providerId) ? 'api' : 'rpa';
}

function publishingAccountRank(platform: string, configured: Set<string>, pinned: string[]) {
  const integrated = pinned.indexOf(platform);
  if (integrated >= 0) return integrated + (configured.has(platform) ? 0 : pinned.length);
  const other = pinned.length * 2;
  if (platform === 'facebook_page') return other + 2;
  return configured.has(platform) ? other : other + 1;
}

function publishingAccountName(provider: ChannelProviderRecord) {
  if (provider.id === 'douyin' || provider.id === 'xiaohongshu' || provider.id === 'wechat_channels') {
    return t(`channels.platform.${provider.id}`);
  }
  return provider.name;
}

function publishingAccountCapabilities(provider: ChannelProviderRecord): Array<{ label: string; tone: 'info' | 'neutral' }> {
  const hasOfficialApi = provider.id === 'youtube'
    || (provider.id === 'facebook_page' && provider.publishingOAuthConfigured)
    || ['telegram', 'slack', 'discord'].includes(provider.id);
  return hasOfficialApi
    ? [{ label: 'API', tone: 'info' }, { label: 'RPA', tone: 'neutral' }]
    : [{ label: 'RPA', tone: 'info' }, { label: 'API', tone: 'neutral' }];
}

function publishingAccountSummary(provider: ChannelProviderRecord): string {
  if (provider.id === 'youtube') {
    return provider.publishingOAuthConfigured
      ? '支持 Google OAuth 官方 API 自动发布，或通过 RPA 会话发布'
      : '支持配置 Google OAuth 官方 API，也可先通过 RPA 模式添加账号';
  }
  if (provider.id === 'wechat_channels') {
    return '支持 RPA 浏览器会话 / 手动交接发布，亦可预留 API 配置';
  }
  if (isPublishingBrowserPlatform(provider.id)) {
    return '默认支持 RPA 浏览器会话与发布回执归档，亦可预留 API 配置';
  }
  if (provider.id === 'facebook_page') {
    return provider.publishingOAuthConfigured
      ? t('settings.channels.facebookMode')
      : t('settings.channels.facebookPaused');
  }
  if (['telegram', 'slack', 'discord'].includes(provider.id)) {
    return '支持官方 Bot / Webhook API 自动推送与测试连接，亦可走 RPA 模式';
  }
  return '支持 RPA 手动交接与发布包归档，亦可记录 API 接入配置';
}

function ChannelConfigurationSection({ workspaceId, canManage, canConfigureOAuth }: { workspaceId: string; canManage: boolean; canConfigureOAuth: boolean }) {
  const [catalog, setCatalog] = useState<ChannelProviderRecord[]>([]);
  const [channels, setChannels] = useState<ChannelRecord[] | null>(null);
  const [editor, setEditor] = useState<{ providerId: string; channelId?: string } | null>(null);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [youtubeLink, setYouTubeLink] = useState<{ channelId: string; url: string }>();
  const [youtubeOAuth, setYouTubeOAuth] = useState<YouTubeOAuthSettings>();
  const [youtubeSettingsError, setYouTubeSettingsError] = useState(false);
  const [facebookAuth, setFacebookAuth] = useState<{
    channelId: string; url: string; attemptId: string; pages?: Array<{ id: string; name: string }>; pageId?: string;
  }>();
  const [authorizingId, setAuthorizingId] = useState<string>();
  const [startingYouTube, setStartingYouTube] = useState(false);
  const [youtubeError, setYouTubeError] = useState<string>();
  const [testingId, setTestingId] = useState<string>();
  const [removingId, setRemovingId] = useState<string>();
  const [testError, setTestError] = useState<{ id: string; message: string }>();
  const [searchQuery, setSearchQuery] = useState('');
  const [moreExpanded, setMoreExpanded] = useState(false);
  const [pinnedPlatforms, setPinnedPlatforms] = useState<string[]>(() => readPinnedPlatforms(workspaceId));
  const [editorMode, setEditorMode] = useState<'api' | 'rpa'>('rpa');

  useEffect(() => {
    setPinnedPlatforms(readPinnedPlatforms(workspaceId));
  }, [workspaceId]);

  function openAccountEditor(providerId: string, channelId?: string) {
    const existing = channelId ? channels?.find((item) => item.id === channelId) : undefined;
    setEditorMode(defaultAccessModeForProvider(providerId, existing));
    setEditor({ providerId, channelId });
  }

  function togglePinnedPlatform(platformId: string) {
    setPinnedPlatforms((current) => {
      const next = current.includes(platformId)
        ? current.filter((item) => item !== platformId)
        : [...current, platformId];
      try {
        window.localStorage.setItem(pinnedPlatformsStorageKey(workspaceId), JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  function resetPinnedPlatforms() {
    const next = [...defaultCorePublishingPlatforms];
    setPinnedPlatforms(next);
    try {
      window.localStorage.removeItem(pinnedPlatformsStorageKey(workspaceId));
    } catch {
      // ignore storage errors
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.all([listChannelProviders(), listChannels(workspaceId)])
      .then(([providers, accounts]) => {
        if (active) {
          setCatalog(providers);
          setChannels(accounts);
        }
      })
      .catch(() => { if (active) setError(t('settings.channels.loadFailed')); });
    return () => { active = false; };
  }, [workspaceId, loadAttempt]);

  useEffect(() => {
    let active = true;
    setYouTubeSettingsError(false);
    void getYouTubeOAuthSettings(workspaceId)
      .then((settings) => { if (active) setYouTubeOAuth(settings); })
      .catch(() => { if (active) setYouTubeSettingsError(true); });
    return () => { active = false; };
  }, [workspaceId, loadAttempt]);

  const providers = catalog.map((item) => item.id === 'youtube' && youtubeOAuth
    ? { ...item, publishingOAuthConfigured: youtubeOAuth.configured } : item);
  const provider = providers.find((item) => item.id === editor?.providerId);
  const editingChannel = channels?.find((item) => item.id === editor?.channelId);
  const activeChannels = (channels ?? []).filter((channel) => channel.authStatus !== 'disabled');
  const configured = new Set(activeChannels.map(({ platform }) => platform));
  const orderedCatalog = [...providers].sort((a, b) => publishingAccountRank(a.id, configured, pinnedPlatforms) - publishingAccountRank(b.id, configured, pinnedPlatforms));
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const providerById = new Map(providers.map((item) => [item.id, item]));
  const connectedAccounts = activeChannels.filter((channel) => {
    if (!normalizedQuery) return true;
    const itemProvider = providerById.get(channel.platform);
    const haystack = `${channel.accountName} ${channel.accountHandle ?? ''} ${channel.platform} ${itemProvider ? publishingAccountName(itemProvider) : ''}`.toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  });
  const matchesProvider = (item: ChannelProviderRecord) => {
    if (!normalizedQuery) return true;
    const haystack = `${publishingAccountName(item)} ${item.name} ${item.id} ${publishingAccountSummary(item)}`.toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  };
  const pinnedSet = new Set(pinnedPlatforms);
  const coreProviders = pinnedPlatforms
    .map((id) => providerById.get(id))
    .filter((item): item is ChannelProviderRecord => item !== undefined && matchesProvider(item));
  const otherProviders = orderedCatalog.filter(
    (item) => !pinnedSet.has(item.id) && matchesProvider(item)
  );
  const isCustomPinned = pinnedPlatforms.length !== defaultCorePublishingPlatforms.length
    || defaultCorePublishingPlatforms.some((id, index) => pinnedPlatforms[index] !== id);
  const showMorePlatforms = moreExpanded || Boolean(normalizedQuery);
  const editingSupported = provider && (isPublishingBrowserPlatform(provider.id)
    || (provider.id === 'facebook_page' && provider.publishingOAuthConfigured));
  const editingError = testError && testError.id === editingChannel?.id ? testError.message : undefined;

  function applyChannel(channel: ChannelRecord) {
    setChannels((current) => current?.some((item) => item.id === channel.id)
      ? current.map((item) => item.id === channel.id ? channel : item)
      : [...(current ?? []), channel]);
  }

  async function prepareYouTubeAuthorization(channel?: ChannelRecord) {
    if (startingYouTube) return;
    setStartingYouTube(true);
    setYouTubeLink(undefined);
    setYouTubeError(undefined);
    try {
      const account = channel ?? await createChannel({
        workspaceId, platform: 'youtube', accountName: 'YouTube', connectionMode: 'oauth', publishingMode: 'automatic'
      });
      if (!channel) {
        applyChannel(account);
        setEditor((current) => current?.providerId === 'youtube' && !current.channelId
          ? { providerId: 'youtube', channelId: account.id } : current);
      }
      const { url } = await beginYouTubeAuthorization(workspaceId, account.id);
      setYouTubeLink({ channelId: account.id, url });
    } catch (caught) {
      setYouTubeError(caught instanceof ApiError ? caught.message : t('settings.channels.youtubeError'));
    } finally {
      setStartingYouTube(false);
    }
  }

  async function authorizeFacebook(channel: ChannelRecord) {
    setFacebookAuth(undefined);
    setAuthorizingId(channel.id);
    setTestError(undefined);
    try {
      const attempt = await beginFacebookPageAuthorization(workspaceId, channel.id);
      setFacebookAuth({ channelId: channel.id, ...attempt });
    } catch (caught) {
      setTestError({ id: channel.id, message: caught instanceof ApiError ? caught.message : t('settings.channels.facebookError') });
    } finally {
      setAuthorizingId(undefined);
    }
  }

  async function completeFacebook(action: 'load' | 'connect') {
    if (!facebookAuth) return;
    const { channelId, attemptId, pageId } = facebookAuth;
    setAuthorizingId(channelId);
    setTestError(undefined);
    setNotice(undefined);
    try {
      if (action === 'load') {
        const { ready, pages } = await loadAuthorizedFacebookPages(workspaceId, channelId, attemptId);
        if (!ready) {
          setNotice(t('settings.channels.facebookPending'));
        } else {
          setFacebookAuth({ ...facebookAuth, pages, pageId: '' });
        }
      } else if (pageId) {
        await connectAuthorizedFacebookPage(workspaceId, channelId, attemptId, pageId);
        setFacebookAuth(undefined);
        setNotice(t('settings.channels.facebookConnected'));
        setLoadAttempt((attempt) => attempt + 1);
      }
    } catch (caught) {
      setTestError({ id: channelId, message: caught instanceof ApiError ? caught.message : t('settings.channels.facebookError') });
    } finally {
      setAuthorizingId(undefined);
    }
  }

  async function removeChannelAccount(channel: ChannelRecord) {
    if (removingId) return;
    if (!window.confirm(`确认移除账号「${channel.accountName}」吗？移除后该账号将不再出现在发布账号列表中。`)) return;
    setRemovingId(channel.id);
    setError(undefined);
    try {
      const updated = await updateChannel(workspaceId, channel.id, { authStatus: 'disabled' });
      applyChannel(updated);
      if (isPublishingBrowserPlatform(channel.platform)) {
        void getMaxSocialDesktop()?.publishingBrowser?.close?.({
          workspaceId,
          channelId: channel.id,
          platform: channel.platform
        }).catch(() => undefined);
      }
      if (editor?.channelId === channel.id) setEditor(null);
      setNotice(`已移除账号「${channel.accountName}」。`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '移除账号失败。');
    } finally {
      setRemovingId(undefined);
    }
  }

  async function testConnection(channel: ChannelRecord) {
    if (testingId) return;
    if (channel.platform === 'slack' && !window.confirm(t('settings.channels.confirmSlackTest'))) return;
    setTestingId(channel.id);
    setTestError(undefined);
    try {
      const result = await testChannelApi(workspaceId, channel.id);
      applyChannel(result.channel);
    } catch (caught) {
      setTestError({ id: channel.id, message: caught instanceof ApiError ? caught.message : t('channels.config.testFailed') });
    } finally {
      setTestingId(undefined);
    }
  }

  return (
    <div className="ms-settings-section-stack ms-settings-publishing-accounts">
      <section className="ms-section ms-settings-core-section" aria-label={t('settings.nav.channels')}>
        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        {notice ? <p className="ms-inline-status" role="status">{notice}</p> : null}
        {channels ? (
          <div className="ms-settings-accounts-layout">
            <label className="ms-settings-accounts-search">
              <Search aria-hidden="true" />
              <input
                aria-label="搜索平台或账号"
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="搜索平台或已添加账号..."
                type="search"
                value={searchQuery}
              />
            </label>

            {connectedAccounts.length ? (
              <div className="ms-settings-accounts-group">
                <div className="ms-settings-accounts-group__head">
                  <h2>已添加账号</h2>
                  <span className="ms-settings-accounts-count">{connectedAccounts.length}</span>
                </div>
                <div className="ms-settings-platform-list">
                  {connectedAccounts.map((channel) => {
                    const accountProvider = providerById.get(channel.platform);
                    const testSupported = ['telegram', 'slack', 'discord'].includes(channel.platform);
                    const browser = isPublishingBrowserPlatform(channel.platform);
                    const authorization = channel.platform === 'youtube' || (channel.platform === 'facebook_page' && Boolean(accountProvider?.publishingOAuthConfigured));
                    const failed = channel.credential?.lastRefreshStatus === 'failed';
                    const verified = channel.credential?.lastRefreshStatus === 'succeeded'
                      || (channel.platform === 'telegram' && channel.settings?.telegramConnectMode === 'bot_command');
                    const status = channel.authStatus === 'connected' && !verified ? 'reconnect_required' : channel.authStatus;
                    const errorMessage = testError?.id === channel.id ? testError.message : undefined;
                    return (
                      <section className="ms-settings-platform" key={channel.id} aria-label={channel.accountName}>
                        <div className="ms-settings-platform-header">
                          <div>
                            <div className="ms-settings-platform-title-row">
                              <h3>{channel.accountName}</h3>
                              <Badge tone="neutral">{accountProvider ? publishingAccountName(accountProvider) : channel.platform}</Badge>
                              <Badge tone={defaultAccessModeForProvider(channel.platform, channel) === 'api' ? 'info' : 'neutral'}>
                                {defaultAccessModeForProvider(channel.platform, channel) === 'api' ? 'API' : 'RPA'}
                              </Badge>
                            </div>
                            {channel.accountHandle && channel.accountHandle !== channel.accountName ? (
                              <p className="ms-settings-device-caption">{channel.accountHandle}</p>
                            ) : null}
                          </div>
                          <div className="ms-row-actions">
                            {status !== 'disabled' && isPublishingBrowserPlatform(channel.platform) ? (
                              <PublishingBrowserLogin account={{ workspaceId, channelId: channel.id, platform: channel.platform }} summary />
                            ) : (
                              <Badge tone={failed && status !== 'disabled' ? 'warning' : authStatusTone(status)}>
                                {failed && status !== 'disabled' ? t('settings.channels.testFailedStatus') : authStatusLabel(status)}
                              </Badge>
                            )}
                            {canManage && testSupported && channel.connectionMode !== 'manual' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={Boolean(testingId) || status === 'disabled'}
                                isLoading={testingId === channel.id}
                                onClick={() => void testConnection(channel)}
                              >
                                {t('settings.channels.testConnection')}
                              </Button>
                            ) : null}
                            {canManage && accountProvider ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={testingId === channel.id || removingId === channel.id}
                                onClick={() => openAccountEditor(accountProvider.id, channel.id)}
                              >
                                {t(status !== 'disabled' && browser ? 'settings.channels.loginAndConfigure'
                                  : status !== 'disabled' && authorization ? 'settings.channels.authorizeAndConfigure' : 'settings.channels.configure')}
                              </Button>
                            ) : null}
                            {canManage ? (
                              <Button
                                className="ms-release-remove-platform"
                                size="sm"
                                variant="ghost"
                                isLoading={removingId === channel.id}
                                disabled={testingId === channel.id || Boolean(removingId)}
                                onClick={() => void removeChannelAccount(channel)}
                              >
                                移除
                              </Button>
                            ) : null}
                          </div>
                        </div>
                        {errorMessage && !authorization ? <p className="ms-inline-error" role="alert">{errorMessage}</p>
                          : testSupported && channel.credential?.lastRefreshMessage ? (
                            <p className="ms-settings-device-caption" role="status">{channel.credential.lastRefreshMessage}</p>
                          ) : null}
                      </section>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {coreProviders.length ? (
              <div className="ms-settings-accounts-group">
                <div className="ms-settings-accounts-group__head">
                  <h2>常用发布平台</h2>
                  <span className="ms-settings-accounts-count">{coreProviders.length}</span>
                  {isCustomPinned ? (
                    <button className="ms-settings-accounts-reset" onClick={resetPinnedPlatforms} type="button">
                      恢复默认
                    </button>
                  ) : null}
                </div>
                <div className="ms-settings-platform-list">
                  {coreProviders.map((accountProvider) => {
                    const accountCount = activeChannels.filter((channel) => channel.platform === accountProvider.id).length;
                    const capabilities = publishingAccountCapabilities(accountProvider);
                    return (
                      <section className="ms-settings-platform" key={accountProvider.id} aria-label={publishingAccountName(accountProvider)}>
                        <div className="ms-settings-platform-header">
                          <div>
                            <div className="ms-settings-platform-title-row">
                              <h3>{publishingAccountName(accountProvider)}</h3>
                              {capabilities.map((cap) => (
                                <Badge key={cap.label} tone={cap.tone}>{cap.label}</Badge>
                              ))}
                            </div>
                            <p className="ms-settings-device-caption">{publishingAccountSummary(accountProvider)}</p>
                          </div>
                          <div className="ms-row-actions">
                            {accountCount > 0 ? <span className="ms-settings-accounts-linked">已添 {accountCount} 个</span> : null}
                            <Button
                              className="ms-settings-accounts-pin-btn"
                              size="sm"
                              variant="ghost"
                              onClick={() => togglePinnedPlatform(accountProvider.id)}
                            >
                              移出常用
                            </Button>
                            {canManage ? (
                              <Button
                                size="sm"
                                variant={accountCount ? 'ghost' : 'secondary'}
                                onClick={() => openAccountEditor(accountProvider.id)}
                              >
                                添加账号
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {otherProviders.length ? (
              <div className="ms-settings-accounts-group">
                <button
                  aria-expanded={showMorePlatforms}
                  className="ms-settings-accounts-collapse"
                  onClick={() => setMoreExpanded((current) => !current)}
                  type="button"
                >
                  {showMorePlatforms ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                  <h2>更多平台</h2>
                  <span className="ms-settings-accounts-count">{otherProviders.length}</span>
                </button>
                {showMorePlatforms ? (
                  <div className="ms-settings-platform-list">
                    {otherProviders.map((accountProvider) => {
                      const accountCount = activeChannels.filter((channel) => channel.platform === accountProvider.id).length;
                      const capabilities = publishingAccountCapabilities(accountProvider);
                      const paused = accountProvider.id === 'facebook_page' && !accountProvider.publishingOAuthConfigured;
                      return (
                        <section className="ms-settings-platform" key={accountProvider.id} aria-label={publishingAccountName(accountProvider)}>
                          <div className="ms-settings-platform-header">
                            <div>
                              <div className="ms-settings-platform-title-row">
                                <h3>{publishingAccountName(accountProvider)}</h3>
                                {capabilities.map((cap) => (
                                  <Badge key={cap.label} tone={cap.tone}>{cap.label}</Badge>
                                ))}
                              </div>
                              <p className="ms-settings-device-caption">{publishingAccountSummary(accountProvider)}</p>
                            </div>
                            <div className="ms-row-actions">
                              {accountCount > 0 ? <span className="ms-settings-accounts-linked">已添 {accountCount} 个</span> : null}
                              <Button
                                className="ms-settings-accounts-pin-btn"
                                size="sm"
                                variant="ghost"
                                onClick={() => togglePinnedPlatform(accountProvider.id)}
                              >
                                设为常用
                              </Button>
                              {canManage && !paused ? (
                                <Button
                                  size="sm"
                                  variant={accountCount ? 'ghost' : 'secondary'}
                                  onClick={() => openAccountEditor(accountProvider.id)}
                                >
                                  添加账号
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {!connectedAccounts.length && !coreProviders.length && !otherProviders.length ? (
              <p className="ms-settings-device-caption">没有找到匹配的平台或账号。</p>
            ) : null}
          </div>
        ) : error ? (
          <Button variant="secondary" onClick={() => { setError(undefined); setLoadAttempt((attempt) => attempt + 1); }}>{t('common.refresh')}</Button>
        ) : <Skeleton />}
      </section>
      {provider ? (
        <Drawer className="ms-settings-account-drawer" isOpen onClose={() => {
          setEditor(null);
          setYouTubeError(undefined);
        }} title={publishingAccountName(provider)}>
          <div className="ms-settings-access-tabs" role="tablist" aria-label="账号接入方式">
            <button
              aria-selected={editorMode === 'api'}
              className="ms-settings-access-tab"
              data-active={editorMode === 'api' ? 'true' : undefined}
              onClick={() => setEditorMode('api')}
              role="tab"
              type="button"
            >
              <strong>API 接入</strong>
              <small>{apiReadyPlatforms.has(provider.id) ? '官方 API / OAuth' : 'API 凭据 / 预留'}</small>
            </button>
            <button
              aria-selected={editorMode === 'rpa'}
              className="ms-settings-access-tab"
              data-active={editorMode === 'rpa' ? 'true' : undefined}
              onClick={() => setEditorMode('rpa')}
              role="tab"
              type="button"
            >
              <strong>RPA 接入</strong>
              <small>应用内浏览器会话 / 手动交接</small>
            </button>
          </div>

          {editorMode === 'api' && provider.id === 'youtube' ? (
            <div className="ms-settings-section-stack">
              {editingChannel?.authStatus === 'disabled' ? <p>{authStatusLabel('disabled')}</p> : (
                <>
                  {provider.publishingOAuthConfigured ? (
                    <>
                      <p>{t('settings.channels.youtubeAuthorizeStep')}</p>
                      {editingChannel?.authStatus === 'connected' ? (
                        <div className="ms-row-actions">
                          <strong>{editingChannel.accountName}</strong>
                          <Badge tone="success">{authStatusLabel('connected')}</Badge>
                        </div>
                      ) : null}
                      <div className="ms-row-actions">
                        {youtubeLink && youtubeLink.channelId === editingChannel?.id ? (
                          <>
                            <a href={youtubeLink.url} target="_blank" rel="noopener noreferrer">{t('settings.channels.youtubeContinue')}</a>
                            <Button size="sm" variant="ghost" onClick={() => {
                              setYouTubeLink(undefined);
                              setLoadAttempt((attempt) => attempt + 1);
                            }}>{t('common.refresh')}</Button>
                          </>
                        ) : (
                          <Button variant="primary" isLoading={startingYouTube} disabled={startingYouTube}
                            onClick={() => void prepareYouTubeAuthorization(editingChannel)}>
                            {t(editingChannel?.authStatus === 'connected' ? 'settings.channels.youtubeReconnect' : 'settings.channels.youtubeConnect')}
                          </Button>
                        )}
                      </div>
                    </>
                  ) : null}
                  {youtubeSettingsError ? (
                    <div className="ms-row-actions">
                      <p className="ms-inline-error" role="alert">{t('settings.channels.youtubeSettingsLoadFailed')}</p>
                      <Button size="sm" variant="secondary" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{t('common.refresh')}</Button>
                    </div>
                  ) : !youtubeOAuth ? <Skeleton /> : canConfigureOAuth ? (
                    <YouTubeOAuthForm workspaceId={workspaceId} settings={youtubeOAuth} onSaved={(settings) => {
                      setYouTubeOAuth(settings);
                      setYouTubeLink(undefined);
                      setYouTubeError(undefined);
                    }} />
                  ) : !youtubeOAuth.configured ? <p>{t('settings.channels.youtubeAdminRequired')}</p> : null}
                  {youtubeError ? <p className="ms-inline-error" role="alert">{youtubeError}</p> : null}
                </>
              )}
            </div>
          ) : editorMode === 'api' && provider.id === 'facebook_page' && provider.publishingOAuthConfigured ? (
            <div className="ms-settings-section-stack ms-settings-account-connection">
              {editingChannel?.authStatus === 'disabled' ? <p>{authStatusLabel('disabled')}</p> : !editingChannel ? (
                <p className="ms-settings-device-caption">{t('settings.channels.saveToConnect')}</p>
              ) : (
                <>
                  <Button size="sm" isLoading={authorizingId === editingChannel.id} disabled={Boolean(authorizingId)}
                    onClick={() => void authorizeFacebook(editingChannel)}>
                    {t(editingChannel.authStatus === 'connected' ? 'settings.channels.facebookReconnect' : 'settings.channels.facebookConnect')}
                  </Button>
                    {facebookAuth?.channelId === editingChannel.id ? (
                      <div className="ms-settings-section-stack">
                        <div className="ms-row-actions">
                          <a href={facebookAuth.url} target="_blank" rel="noopener noreferrer">{t('settings.channels.facebookContinue')}</a>
                          <Button size="sm" disabled={Boolean(authorizingId)} onClick={() => void completeFacebook('load')}>
                            {t('settings.channels.facebookLoadPages')}
                          </Button>
                        </div>
                        {facebookAuth.pages?.length ? (
                          <div className="ms-row-actions">
                            <Select label={t('settings.channels.facebookSelectPage')} value={facebookAuth.pageId ?? ''}
                              onChange={(event) => setFacebookAuth({ ...facebookAuth, pageId: event.target.value })}>
                              <option value="">{t('publishing.external.choose')}</option>
                              {facebookAuth.pages.map((page) => <option value={page.id} key={page.id}>{page.name} · {page.id}</option>)}
                            </Select>
                            <Button size="sm" variant="primary" disabled={!facebookAuth.pageId || Boolean(authorizingId)} onClick={() => void completeFacebook('connect')}>
                              {t('settings.channels.facebookBindPage')}
                            </Button>
                          </div>
                        ) : facebookAuth.pages ? <p>{t('settings.channels.facebookNoPages')}</p> : null}
                      </div>
                    ) : null}
                </>
              )}
              {editingError ? <p className="ms-inline-error" role="alert">{editingError}</p> : null}
            </div>
          ) : editorMode === 'rpa' ? (
            <RpaAccountPanel
              channel={editingChannel}
              editingError={editingError}
              provider={provider}
              workspaceId={workspaceId}
              onSaved={(channel, keepOpen) => {
                applyChannel(channel);
                setNotice(t('settings.channels.saved'));
                if (keepOpen) setEditor({ providerId: provider.id, channelId: channel.id });
                else setEditor(null);
              }}
            />
          ) : !apiReadyPlatforms.has(provider.id) ? (
            <p className="ms-settings-device-caption ms-settings-access-hint">
              该平台暂未内置官方 API 自动发布适配器，可先保存 API 账号信息，或切换到「RPA 接入」通过应用内浏览器会话 / 手动交接发布。
            </p>
          ) : null}

          {editorMode === 'api' && provider.id !== 'youtube' ? (
            <ChannelAccountForm accessMode={editorMode} channel={editingChannel} provider={provider} workspaceId={workspaceId} onSaved={(channel) => {
              applyChannel(channel);
              setNotice(t('settings.channels.saved'));
              if (!editingChannel && editingSupported) setEditor({ providerId: provider.id, channelId: channel.id });
              else setEditor(null);
            }} />
          ) : null}
        </Drawer>
      ) : null}
    </div>
  );
}

function RpaAccountPanel({
  channel,
  editingError,
  onSaved,
  provider,
  workspaceId
}: {
  channel: ChannelRecord | undefined;
  editingError?: string;
  onSaved: (channel: ChannelRecord, keepOpen: boolean) => void;
  provider: ChannelProviderRecord;
  workspaceId: string;
}) {
  const [remark, setRemark] = useState(channel?.accountName ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktopBrowser = getMaxSocialDesktop()?.publishingBrowser;
  const supportsInAppBrowser = isPublishingBrowserPlatform(provider.id);

  useEffect(() => {
    setRemark(channel?.accountName ?? '');
    setError(null);
  }, [channel, provider.id]);

  async function startInAppLogin() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const target = channel ?? await createChannel({
        workspaceId,
        platform: provider.id,
        accountName: remark.trim() || publishingAccountName(provider),
        connectionMode: 'manual',
        publishingMode: 'manual_package',
        settings: { accessMode: 'rpa' }
      });
      if (!channel) {
        onSaved(target, true);
      }
      if (desktopBrowser && supportsInAppBrowser) {
        await desktopBrowser.open(
          { workspaceId, channelId: target.id, platform: provider.id as PublishingBrowserPlatform },
          'login'
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('settings.channels.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveRemark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const nextName = remark.trim() || publishingAccountName(provider);
      const saved = channel
        ? await updateChannel(workspaceId, channel.id, {
            accountName: nextName,
            settings: { ...(channel.settings ?? {}), accessMode: 'rpa' }
          })
        : await createChannel({
            workspaceId,
            platform: provider.id,
            accountName: nextName,
            connectionMode: 'manual',
            publishingMode: 'manual_package',
            settings: { accessMode: 'rpa' }
          });
      onSaved(saved, false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('settings.channels.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (channel?.authStatus === 'disabled') {
    return <p>{authStatusLabel('disabled')}</p>;
  }

  return (
    <div className="ms-settings-section-stack ms-settings-account-connection">
      {channel && isPublishingBrowserPlatform(channel.platform) ? (
        <PublishingBrowserLogin account={{ workspaceId, channelId: channel.id, platform: channel.platform }} />
      ) : supportsInAppBrowser && desktopBrowser ? (
        <div className="ms-settings-rpa-strip">
          <div className="ms-settings-rpa-strip__info">
            <span className="ms-settings-rpa-strip__title">
              <i aria-hidden="true" data-state="not_opened" />
              <strong>应用内独立浏览器</strong>
            </span>
            <span className="ms-settings-device-caption">
              点击直接打开内置登录窗口，扫码或账号登录后自动保存独立会话。
            </span>
          </div>
          <Button size="sm" variant="primary" isLoading={busy} disabled={busy} onClick={() => void startInAppLogin()}>
            打开内置登录窗口
          </Button>
        </div>
      ) : (
        <p className="ms-settings-device-caption">
          当前为网页端，保存账号后可在发布中心走手动交接；在 MaxSocial 桌面端打开可直接唤起内置独立浏览器登录。
        </p>
      )}

      <form className="ms-channel-account-form" onSubmit={(event) => void saveRemark(event)}>
        <Input
          label="账号备注（选填）"
          maxLength={80}
          name="rpaAccountRemark"
          onChange={(event) => setRemark(event.target.value)}
          placeholder={`例如：${publishingAccountName(provider)} 主号（用于区分同平台多账号）`}
          value={remark}
        />
        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        {editingError ? <p className="ms-inline-error" role="alert">{editingError}</p> : null}
        <div className="ms-channel-account-form__footer">
          <Button isLoading={busy} type="submit" variant={channel || !desktopBrowser ? 'primary' : 'secondary'}>
            {channel ? '保存备注' : '仅保存账号'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function YouTubeOAuthForm({ workspaceId, settings, onSaved }: {
  workspaceId: string;
  settings: YouTubeOAuthSettings;
  onSaved: (settings: YouTubeOAuthSettings) => void;
}) {
  const [clientId, setClientId] = useState(settings.clientId ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>();
  const [error, setError] = useState<string>();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);
    setSaved(false);
    if (!/^[a-z0-9_-]+\.apps\.googleusercontent\.com$/iu.test(clientId.trim())) {
      setError(t('settings.channels.youtubeClientIdInvalid'));
      return;
    }
    setSaving(true);
    try {
      const updated = await saveYouTubeOAuthSettings(workspaceId, { clientId: clientId.trim(), clientSecret: clientSecret.trim() });
      setClientId(updated.clientId ?? '');
      setClientSecret('');
      setSaved(true);
      onSaved(updated);
    } catch (caught) {
      setError(t(caught instanceof ApiError && caught.status === 409
        ? 'settings.channels.youtubeClientInUse' : 'settings.channels.youtubeSettingsSaveFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function copyCallback() {
    try {
      await navigator.clipboard.writeText(settings.redirectUri);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  const form = (
    <form className="ms-settings-youtube-guide" onSubmit={(event) => void save(event)}>
      <p className="ms-settings-device-caption">
        {t('settings.channels.youtubeCloudStep')}{' '}
        <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">Google Cloud</a>
      </p>
      <div>
        <p>{t('settings.channels.youtubeRedirectStep')}</p>
        <code>{settings.redirectUri}</code>
      </div>
      <div className="ms-row-actions">
        <Button type="button" size="sm" variant="secondary" onClick={() => void copyCallback()}>{t('settings.channels.youtubeCopyRedirect')}</Button>
        {copyStatus ? <span role="status">{t(copyStatus === 'copied' ? 'common.copied' : 'settings.channels.youtubeCopyFailed')}</span> : null}
      </div>
      <Input label={t('settings.channels.youtubeClientId')} value={clientId} autoComplete="off" maxLength={256}
        onChange={(event) => setClientId(event.target.value)} required />
      <Input label={t('settings.channels.youtubeClientSecret')} value={clientSecret} type="password" autoComplete="new-password" maxLength={512}
        onChange={(event) => setClientSecret(event.target.value)} required />
      {settings.configured ? <p className="ms-settings-device-caption">
        {t(settings.source === 'server' ? 'settings.channels.youtubeServerCredentials' : 'settings.channels.youtubeSecretSaved')}
      </p> : null}
      {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
      <div className="ms-row-actions">
        <Button type="submit" size="sm" variant={settings.configured ? 'secondary' : 'primary'} isLoading={saving}
          disabled={saving || !clientId.trim() || !clientSecret.trim()}>{t('settings.channels.youtubeSaveSettings')}</Button>
        {saved ? <span role="status">{t('settings.channels.youtubeSettingsSaved')}</span> : null}
      </div>
    </form>
  );
  if (!settings.configured || saved) return form;
  return (
    <details>
      <summary>{t('settings.channels.youtubeConfigure')}</summary>
      {form}
    </details>
  );
}

function ChannelAccountForm({
  accessMode,
  channel,
  onSaved,
  provider,
  workspaceId
}: {
  accessMode: 'api' | 'rpa';
  channel: ChannelRecord | undefined;
  onSaved: (channel: ChannelRecord) => void;
  provider: ChannelProviderRecord;
  workspaceId: string;
}) {
  const isRpaMode = accessMode === 'rpa';
  const simpleAccount = isRpaMode;
  const connectionMode = isRpaMode ? 'manual' : provider.connectionMode;
  const publishingMode = isRpaMode ? 'manual_package' : provider.publishingMode;
  const [accountName, setAccountName] = useState(channel?.accountName ?? '');
  const [accountHandle, setAccountHandle] = useState(channel?.accountHandle ?? '');
  const [settingValues, setSettingValues] = useState<Record<string, ChannelSettingValue>>(() =>
    createSettingValues(channel?.settings, provider.setup.settingFields)
  );
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [telegramConnect, setTelegramConnect] = useState<{
    command: string;
    expiresAt?: string;
    lastUpdateId?: number;
    message: string;
    status: 'idle' | 'started' | 'pending' | 'blocked';
    word: string;
  } | null>(null);
  const [isStartingTelegramConnect, setIsStartingTelegramConnect] = useState(false);
  const [isPollingTelegramConnect, setIsPollingTelegramConnect] = useState(false);
  const primarySettingFields = simpleAccount ? [] : provider.setup.settingFields.filter((field) =>
    isPrimaryProviderSettingField(provider, field)
  );
  const advancedSettingFields = provider.setup.settingFields.filter(
    (field) => !primarySettingFields.includes(field) && !field.startsWith('publishingAdapter')
  );

  useEffect(() => {
    setAccountName(channel?.accountName ?? '');
    setAccountHandle(channel?.accountHandle ?? '');
    setSettingValues(createSettingValues(channel?.settings, provider.setup.settingFields));
    setTelegramConnect(null);
    setError(null);
  }, [channel, provider]);

  async function handleStartTelegramConnect() {
    if (isStartingTelegramConnect) {
      return;
    }

    setIsStartingTelegramConnect(true);
    setError(null);

    try {
      const result = await startTelegramConnect(workspaceId);
      setTelegramConnect({
        command: result.command,
        expiresAt: result.expiresAt,
        message: t('channels.telegramConnect.started'),
        status: 'started',
        word: result.word
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('channels.telegramConnect.startFailed'));
    } finally {
      setIsStartingTelegramConnect(false);
    }
  }

  async function handlePollTelegramConnect() {
    if (!telegramConnect || isPollingTelegramConnect) {
      return;
    }

    setIsPollingTelegramConnect(true);
    setError(null);

    try {
      const result = await pollTelegramConnect(workspaceId, {
        word: telegramConnect.word,
        ...(telegramConnect.lastUpdateId === undefined ? {} : { lastUpdateId: telegramConnect.lastUpdateId })
      });

      if (result.status === 'connected' && result.channel) {
        onSaved(result.channel);
        return;
      }

      setTelegramConnect({
        command: result.command,
        expiresAt: telegramConnect.expiresAt,
        lastUpdateId: result.lastUpdateId ?? telegramConnect.lastUpdateId,
        message:
          result.status === 'blocked'
            ? result.result === 'credential_env_missing'
              ? t('channels.telegramConnect.blocked')
              : result.message ?? t('channels.telegramConnect.blocked')
            : t('channels.telegramConnect.pending'),
        status: result.status === 'blocked' ? 'blocked' : 'pending',
        word: telegramConnect.word
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('channels.telegramConnect.pollFailed'));
    } finally {
      setIsPollingTelegramConnect(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSaving) {
      return;
    }

    setIsSaving(true);
    setError(null);

    const settings = {
      ...createSettingsPayload(Object.fromEntries(
        Object.entries(settingValues).filter(([field]) => !field.startsWith('publishingAdapter'))
      )),
      accessMode
    };
    const previousSettings = Object.fromEntries(Object.entries(channel?.settings ?? {}).filter(
      ([field]) => !provider.setup.settingFields.includes(field) || field.startsWith('publishingAdapter')
    ));
    const resolvedAccountName = resolveChannelAccountName(accountName, provider, settings);
    const resolvedAccountHandle = resolveChannelAccountHandle(accountHandle, provider, settings);
    try {
      const saved = channel
        ? await updateChannel(workspaceId, channel.id, {
            accountName: resolvedAccountName,
            accountHandle: resolvedAccountHandle,
            settings: { ...previousSettings, ...settings }
          })
        : await createChannel({
            workspaceId,
            platform: provider.id,
            accountName: resolvedAccountName,
            accountHandle: resolvedAccountHandle,
            connectionMode,
            publishingMode,
            ...(Object.keys(settings).length ? { settings } : {})
          });
      onSaved(saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('settings.channels.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  }

  const accountFields = (
    <>
      <Input
        label={t('channels.create.accountName')}
        maxLength={120}
        name="accountName"
        onChange={(event) => setAccountName(event.target.value)}
        placeholder={provider.name}
        value={accountName}
      />
      <Input
        label={t('channels.create.accountHandle')}
        maxLength={120}
        name="accountHandle"
        onChange={(event) => setAccountHandle(event.target.value)}
        value={accountHandle}
      />
    </>
  );

  return (
    <form className="ms-channel-account-form" onSubmit={handleSubmit}>
      {!simpleAccount && provider.id !== 'facebook_page' ? (
        <div className="ms-channel-account-form__summary">
            <Badge tone={connectionMode === 'manual' ? 'warning' : 'info'}>{connectionModeLabel(connectionMode)}</Badge>
            <Badge tone={publishingMode === 'automatic' ? 'info' : 'warning'}>{publishingModeLabel(publishingMode)}</Badge>
        </div>
      ) : null}
      {provider.id === 'telegram' ? (
        <div className="ms-telegram-connect-panel">
          <div>
            <h3>{t('channels.telegramConnect.title')}</h3>
            <p>{t('channels.telegramConnect.description')}</p>
          </div>
          {telegramConnect ? (
            <div className="ms-telegram-connect-panel__command">
              <code>{telegramConnect.command}</code>
              <small>{telegramConnect.message}</small>
              {telegramConnect.expiresAt ? (
                <small>{`${t('channels.telegramConnect.expiresAt')} ${formatDateTime(telegramConnect.expiresAt)}`}</small>
              ) : null}
            </div>
          ) : null}
          <div className="ms-telegram-connect-panel__actions">
            <Button
              isLoading={isStartingTelegramConnect}
              onClick={() => void handleStartTelegramConnect()}
              type="button"
              variant="secondary"
            >
              {t('channels.telegramConnect.start')}
            </Button>
            <Button
              disabled={!telegramConnect}
              isLoading={isPollingTelegramConnect}
              onClick={() => void handlePollTelegramConnect()}
              type="button"
              variant="primary"
            >
              {t('channels.telegramConnect.poll')}
            </Button>
          </div>
        </div>
      ) : null}
      {connectionMode !== 'manual' && !['telegram', 'facebook_page'].includes(provider.id) ? (
        <p>{t('settings.channels.accountDetailsHint')}</p>
      ) : null}
      {primarySettingFields.length > 0 ? (
        <fieldset className="ms-channel-settings">
          <legend>{t('channels.settings.title')}</legend>
          <p>{t('channels.settings.description')}</p>
          {primarySettingFields.map((field) => (
            <Input
              key={field}
              label={formatProviderFieldLabel(field)}
              maxLength={200}
              name={`setting:${field}`}
              onChange={(event) =>
                setSettingValues((current) => ({
                  ...current,
                  [field]: event.target.value
                }))
              }
              placeholder={settingPlaceholder(field)}
              required={isRequiredProviderSettingField(provider, field)}
              value={String(settingValues[field] ?? '')}
            />
          ))}
        </fieldset>
      ) : null}
      {simpleAccount ? accountFields : null}
      {provider.id !== 'telegram' && (!simpleAccount || advancedSettingFields.length > 0) ? (
      <details className="ms-channel-advanced">
        <summary>{t('channels.settings.advanced')}</summary>
        <div className="ms-channel-advanced__content">
          {!simpleAccount ? accountFields : null}
          {advancedSettingFields.length > 0 ? (
            <fieldset className="ms-channel-settings">
              <legend>{t('channels.settings.advancedProvider')}</legend>
              <p>{t('channels.settings.advancedDescription')}</p>
              {advancedSettingFields.map((field) => {
                return (
                  <Input
                    key={field}
                    label={formatProviderFieldLabel(field)}
                    maxLength={200}
                    name={`setting:${field}`}
                    onChange={(event) =>
                      setSettingValues((current) => ({
                        ...current,
                        [field]: event.target.value
                      }))
                    }
                    placeholder={settingPlaceholder(field)}
                    value={String(settingValues[field] ?? '')}
                  />
                );
              })}
            </fieldset>
          ) : null}
        </div>
      </details>
      ) : null}
      {error ? <p className="ms-inline-error">{error}</p> : null}
      {provider.id !== 'telegram' ? (
        <div className="ms-channel-account-form__footer"><Button isLoading={isSaving} type="submit" variant="primary">
          {t('settings.channels.save')}
        </Button></div>
      ) : null}
    </form>
  );
}

type DetectionStep = 'checking' | 'done' | 'failed' | 'skipped';

function useDeviceReadiness(workspaceId: string) {
  const [readiness, setReadiness] = useState<LocalRuntimeReadinessRecord | null>(null);
  const [desktopStatus, setDesktopStatus] = useState<DesktopRuntimeStatus | null>(null);
  const [workspaceCheck, setWorkspaceCheck] = useState<DetectionStep>('checking');
  const [localCheck, setLocalCheck] = useState<DetectionStep>('checking');
  const [error, setError] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);

  function refreshReadiness(showProgress = true) {
    if (showProgress) {
      setIsLoading(true);
      setWorkspaceCheck('checking');
      setLocalCheck('checking');
    }
    setLoadAttempt((attempt) => attempt + 1);
  }

  useEffect(() => {
    let active = true;
    let checking = false;
    let timer: number | undefined;
    const desktop = getMaxSocialDesktop();

    async function check() {
      if (!active || checking || document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      checking = true;
      const workspaceRequest = getLocalRuntimeReadiness(workspaceId).then(result => {
        if (!active) return;
        setReadiness(result);
        setError(undefined);
        setWorkspaceCheck('done');
      }, () => {
        if (!active) return;
        setError(t('settings.teamAdvanced.loadFailed'));
        setWorkspaceCheck('failed');
      });
      const localRequest = desktop ? desktop.runtime.status().then(result => {
        if (!active) return;
        setDesktopStatus(result);
        setLocalCheck('done');
      }, () => {
        if (!active) return;
        setDesktopStatus(null);
        setLocalCheck('failed');
      }) : Promise.resolve().then(() => {
        if (active) setLocalCheck('skipped');
      });
      await Promise.all([workspaceRequest, localRequest]);
      checking = false;
      if (!active) return;
      setIsLoading(false);
      timer = window.setTimeout(check, runtimeStatusRefreshMs);
    }

    void check();
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [workspaceId, loadAttempt]);

  return {
    readiness: readiness?.workspaceId === workspaceId ? readiness : null,
    error, isLoading, refreshReadiness, desktopStatus, setReadiness, localCheck, workspaceCheck
  };
}

function CreationSettings({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const tabs = [
    { id: 'image', label: t('settings.creation.image') },
    { id: 'voice', label: t('settings.creation.voice') },
    { id: 'transcription', label: t('settings.creation.transcription') },
    { id: 'video', label: t('settings.creation.video') },
    { id: 'music', label: t('settings.creation.music') },
    { id: 'imageGallery', label: t('settings.creation.imageGallery') },
    { id: 'videoGallery', label: t('settings.creation.videoGallery') },
    { id: 'audioGallery', label: t('settings.creation.audioGallery') }
  ] as const;
  const [tab, setTab] = useState<CreationTab>(() => {
    if (typeof window === 'undefined') return 'image';
    const requested = new URLSearchParams(window.location.search).get('tab');
    return tabs.some((item) => item.id === requested) ? (requested as CreationTab) : 'image';
  });
  const [initialChannelId] = useState<string | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    return new URLSearchParams(window.location.search).get('channel') ?? undefined;
  });

  return <div className="ms-settings-section-stack ms-settings-creation">
    <div className="ms-settings-creation-tabs" role="tablist" aria-label={t('settings.nav.creation')}>
      {tabs.map((item) => <button
        aria-selected={tab === item.id}
        id={`settings-creation-tab-${item.id}`}
        key={item.id}
        onClick={() => setTab(item.id)}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          const next = tabs[(tabs.findIndex((entry) => entry.id === tab) + step + tabs.length) % tabs.length];
          setTab(next.id);
          document.getElementById(`settings-creation-tab-${next.id}`)?.focus();
        }}
        role="tab"
        tabIndex={tab === item.id ? 0 : -1}
        type="button"
      >{item.label}</button>)}
    </div>
    <div aria-labelledby={`settings-creation-tab-${tab}`} id={`settings-creation-${tab}`} role="tabpanel">
      <CreationChannelSettings key={`${workspaceId}:${tab}`} workspaceId={workspaceId} tab={tab} canManage={canManage} initialChannelId={initialChannelId} />
    </div>
  </div>;
}

const executionCliIds = localCliProviderIds;

function DeviceSettings({ workspaceId, canPair }: { workspaceId: string; canPair: boolean }) {
  const { readiness, error, isLoading, refreshReadiness, desktopStatus, setReadiness, localCheck, workspaceCheck } = useDeviceReadiness(workspaceId);
  const [hasDiagnosed, setHasDiagnosed] = useState(false);
  const desktop = getMaxSocialDesktop();
  const [proxyValue, setProxyValue] = useState('');
  const [proxySource, setProxySource] = useState<'app' | 'system' | 'none'>('none');
  const [proxyMessage, setProxyMessage] = useState('');
  const [proxySaving, setProxySaving] = useState(false);

  useEffect(() => {
    if (!desktop?.localSettings) return;
    void desktop.localSettings.proxy().then(result => { setProxyValue(result.value); setProxySource(result.source); }).catch(() => setProxyMessage(t('settings.device.proxyLoadFailed')));
  }, []);

  async function saveProxy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!desktop?.localSettings) return;
    setProxySaving(true); setProxyMessage('');
    try {
      await desktop.localSettings.setProxy(proxyValue.trim());
      setProxySource(proxyValue.trim() ? 'app' : 'none');
      setProxyMessage(t('settings.device.proxySaved'));
    } catch { setProxyMessage(t('settings.device.proxySaveFailed')); }
    finally { setProxySaving(false); }
  }

  function redetect() {
    setHasDiagnosed(true);
    refreshReadiness();
  }

  const fallbackDiagnostic = !hasDiagnosed ? ''
    : localCheck === 'checking' ? `${t('settings.device.localScan')}…`
    : workspaceCheck === 'checking' || isLoading ? `${t('settings.device.workspaceScan')}…`
    : localCheck === 'failed' ? t('settings.device.localScanFailed')
    : workspaceCheck === 'failed' ? t('settings.teamAdvanced.loadFailed') : '';

  return (
    <div className="ms-settings-section-stack ms-settings-cli" aria-busy={isLoading}>
      {error && !readiness ? <p className="ms-inline-error" role="alert">{error}</p> : null}
      {readiness ? (
        <TeamRuntimeSettings
          readiness={readiness} desktopStatus={desktopStatus?.workspaceId === workspaceId ? desktopStatus : null}
          onRefresh={refreshReadiness} onRedetect={redetect}
          localCheck={localCheck} workspaceCheck={workspaceCheck} hasDiagnosed={hasDiagnosed}
          onDefaultChange={defaultCliId => {
            setReadiness(current => current && { ...current, defaultCliId });
            refreshReadiness(false);
          }}
          onCliModelsChange={cliModels => {
            setReadiness(current => current && { ...current, cliModels });
            refreshReadiness(false);
          }}
          isRefreshing={isLoading} checkFailed={Boolean(error)} canManage={canPair}
        />
      ) : isLoading ? (
        <Skeleton />
      ) : (
        <div className="ms-settings-device-actions">
          {fallbackDiagnostic ? <span className="ms-settings-device-caption" role="status" aria-live="polite">{fallbackDiagnostic}</span> : null}
          <Button variant="secondary" isLoading={isLoading} onClick={redetect}>{t('settings.device.redetect')}</Button>
        </div>
      )}
      {desktop?.localSettings ? <section className="ms-section ms-settings-local-proxy" aria-labelledby="settings-local-proxy-heading">
        <div className="ms-section__header"><div><h2 id="settings-local-proxy-heading">{t('settings.device.proxyTitle')}</h2><p>{t(`settings.device.proxySource.${proxySource}` as MessageKey)}</p></div></div>
        <form onSubmit={event => void saveProxy(event)}>
          <Input label={t('settings.device.proxyUrl')} type="url" value={proxyValue} onChange={event => setProxyValue(event.target.value)} placeholder="http://127.0.0.1:7892" />
          <div className="ms-row-actions"><Button type="submit" variant="primary" disabled={proxySaving}>{t(proxySaving ? 'settings.device.proxySaving' : 'settings.device.proxySave')}</Button></div>
          {proxyMessage ? <p role="status">{proxyMessage}</p> : null}
        </form>
      </section> : null}
    </div>
  );
}

function TeamRuntimeSettings({
  readiness, desktopStatus, onRefresh, onRedetect, localCheck, workspaceCheck, hasDiagnosed, onDefaultChange, onCliModelsChange, isRefreshing, checkFailed, canManage
}: {
  readiness: LocalRuntimeReadinessRecord;
  desktopStatus: DesktopRuntimeStatus | null;
  onRefresh: () => void;
  onRedetect: () => void;
  localCheck: DetectionStep;
  workspaceCheck: DetectionStep;
  hasDiagnosed: boolean;
  onDefaultChange: (providerId: string) => void;
  onCliModelsChange: (cliModels: Partial<Record<string, string>>) => void;
  isRefreshing: boolean;
  checkFailed: boolean;
  canManage: boolean;
}) {
  const [isConnectServiceOpen, setIsConnectServiceOpen] = useState(false);
  const [savingCliId, setSavingCliId] = useState<string>();
  const [saveFailed, setSaveFailed] = useState(false);
  const [editingModelId, setEditingModelId] = useState<string>();
  const [modelDraft, setModelDraft] = useState('');
  const [modelError, setModelError] = useState('');
  const cliModels = readiness.cliModels ?? {};
  const devices = (readiness.cliDevices ?? []).map(device => {
    if (device.id !== desktopStatus?.runtimeId || device.status === 'disabled') return device;
    const providers = executionCliIds.flatMap(id => {
      const remote = device.providers.find(item => item.id === id);
      const local = desktopStatus.providers.find(item => item.providerId === id);
      if (!local) return remote ? [remote] : [];
      return [{ id, detected: local.configured, ready: local.configured && Boolean(remote?.ready), isDefault: Boolean(remote?.isDefault) }];
    });
    return { ...device, status: desktopStatus.running ? device.status : 'offline' as const, providers };
  });
  const connected = devices.some(device => device.status === 'online');
  const localService = devices.find(device => device.id === desktopStatus?.runtimeId && device.status !== 'disabled');
  const localStopped = Boolean(localService && desktopStatus?.configured && !desktopStatus.running);
  const localConnecting = Boolean(localService?.status === 'offline' && desktopStatus?.running);
  const hasDevices = readiness.summary.runtimeCount > 0;
  const busy = isRefreshing || Boolean(savingCliId);
  const reports = devices.flatMap(device => device.providers.map(provider => ({ device, provider })));
  const selectedId = readiness.defaultCliId;
  const defaults = reports.filter(({ device, provider }) => device.status !== 'disabled'
    && (selectedId ? provider.id === selectedId : provider.isDefault));
  const onlineDefaults = defaults.filter(({ device }) => device.status === 'online');
  const currentDefaults = onlineDefaults.length ? onlineDefaults : defaults;
  const currentNames = selectedId ? [providerLabel(selectedId)] : [...new Set(currentDefaults.map(({ provider }) => providerLabel(provider.id)))];
  const currentReady = onlineDefaults.some(({ provider }) => provider.ready);
  const detected = reports.filter(({ provider }) => provider.detected);
  const configuredCliIds = executionCliIds.filter(id => id === selectedId || detected.some(({ provider }) => provider.id === id));

  async function chooseDefault(providerId: string) {
    setSaveFailed(false);
    setSavingCliId(providerId);
    try {
      const result = await setWorkspaceDefaultCli(readiness.workspaceId, providerId);
      onDefaultChange(result.defaultCliId);
    } catch {
      setSaveFailed(true);
    } finally {
      setSavingCliId(undefined);
    }
  }

  function editModel(providerId: string) {
    setModelError('');
    setModelDraft(cliModels[providerId] ?? '');
    setEditingModelId(providerId);
  }

  async function saveModel(providerId: string, model: string | null) {
    const value = model?.trim() || null;
    if (value && !localCliModelPattern.test(value)) {
      setModelError(t('settings.device.modelInvalid'));
      return;
    }
    setModelError('');
    setSavingCliId(providerId);
    try {
      const result = await setWorkspaceCliModel(readiness.workspaceId, providerId, value);
      onCliModelsChange(result.cliModels);
      setEditingModelId(undefined);
    } catch {
      setModelError(t('settings.device.modelSaveFailed'));
    } finally {
      setSavingCliId(undefined);
    }
  }

  const diagnosticStatus = !hasDiagnosed ? ''
    : localCheck === 'checking' ? `${t('settings.device.localScan')}…`
    : workspaceCheck === 'checking' || isRefreshing ? `${t('settings.device.workspaceScan')}…`
    : localCheck === 'failed' ? t('settings.device.localScanFailed')
    : workspaceCheck === 'failed' ? t('settings.teamAdvanced.loadFailed')
    : !hasDevices ? t('settings.device.noServices')
    : localStopped ? t('settings.device.localStopped')
    : !connected ? t('settings.device.noServicesOnline')
    : currentReady ? t('settings.device.servicesOnline')
    : `${t('settings.device.servicesOnline')} · ${t('settings.device.unavailable')}`;

  return (
    <div className="ms-settings-device-layout">
      <Panel as="section" className="ms-settings-device-current" aria-labelledby="settings-current-cli">
        <div className="ms-settings-device-header">
          <div>
            <h2 id="settings-current-cli">{t('settings.device.currentCli')}</h2>
            <div className="ms-settings-device-selection" aria-live="polite">
              <strong>{currentNames.join(' / ') || t('settings.device.noDefault')}</strong>
              <Badge tone={checkFailed ? 'neutral' : currentReady ? 'success' : 'warning'}>
                {t(checkFailed ? 'settings.device.statusUnknown' : currentReady ? 'settings.device.available' : 'settings.device.unavailable')}
              </Badge>
            </div>
          </div>
          <div className="ms-settings-device-actions">
            {(!currentReady || checkFailed) ? (
              <>
                {diagnosticStatus ? (
                  <span className="ms-settings-device-caption" role="status" aria-live="polite">
                    {diagnosticStatus}
                  </span>
                ) : null}
                <Button variant="secondary" disabled={busy} isLoading={isRefreshing} onClick={onRedetect}>
                  {t('settings.device.redetect')}
                </Button>
              </>
            ) : null}
            {canManage && (!hasDevices || !connected) ? <Button variant="primary" disabled={busy} onClick={() => setIsConnectServiceOpen(true)}>
              {t('settings.teamAdvanced.runtime.addComputer')}
            </Button> : null}
          </div>
        </div>
        <p className="ms-settings-device-caption">{t(checkFailed ? 'settings.device.checkFailedHint'
          : !hasDevices ? 'settings.device.connectHint'
          : !currentReady && localStopped ? 'settings.device.localStoppedHint'
          : !currentReady && localConnecting ? 'settings.device.localConnectingHint'
          : !connected ? 'settings.device.offlineHint'
          : !currentReady ? 'settings.device.missingHint'
          : currentNames.length > 1 ? 'settings.device.perDeviceHint' : 'settings.device.readyHint')}</p>
      </Panel>

      <section className="ms-settings-device-detection" aria-labelledby="settings-detected-cli">
        <div className="ms-settings-device-header">
          <div>
            <h2 id="settings-detected-cli">{t('settings.device.cliList')}</h2>
            <p className="ms-settings-device-caption">{t('settings.device.detectionHint')}</p>
          </div>
          <div className="ms-settings-device-actions">
            <p className="ms-settings-device-caption">{t('settings.device.lastChecked')} <time dateTime={readiness.checkedAt}>{new Date(readiness.checkedAt).toLocaleString(getRuntimeLocale())}</time></p>
            <Button size="sm" variant="ghost" disabled={busy} isLoading={isRefreshing} onClick={onRefresh}>
              {t('settings.device.refreshStatus')}
            </Button>
          </div>
        </div>
        {saveFailed ? <p className="ms-inline-error" role="alert">{t('settings.device.saveFailed')}</p> : null}
        {configuredCliIds.length ? <ul className="ms-settings-device-cli-list">
          {configuredCliIds.map(id => {
            const matches = detected.filter(({ provider }) => provider.id === id);
            const onlineMatches = matches.filter(({ device }) => device.status === 'online');
            const status = checkFailed ? 'statusUnknown'
              : onlineMatches.some(({ provider }) => provider.ready) ? 'available'
              : onlineMatches.length ? 'unavailable'
              : localStopped && matches.some(({ device }) => device.id === localService?.id) ? 'localStopped'
              : localConnecting && matches.some(({ device }) => device.id === localService?.id) ? 'localConnecting'
              : connected ? 'notInstalledOnline'
              : matches.some(({ device }) => device.status === 'offline') ? 'offline'
              : matches.length ? 'disabled' : 'unavailable';
            const displayDevices = onlineMatches.length ? onlineMatches : matches;
            return <li key={id}>
              <div className="ms-settings-device-cli-name">
                <h3>{providerLabel(id)}</h3>
                {displayDevices.length > 1 ? <p className="ms-settings-device-caption">{displayDevices.map(({ device }) => device.name).join(' · ')}</p> : null}
                <p className="ms-settings-device-caption">
                  {t('settings.device.model')}：{cliModels[id] ?? t('settings.device.modelCliDefault')}
                </p>
              </div>
              <div className="ms-settings-device-actions">
                <Badge tone={status === 'available' ? 'success' : status === 'offline' || status === 'unavailable' || status === 'localStopped' ? 'warning' : 'neutral'}>
                  {t(`settings.device.${status}`)}
                </Badge>
                {id === selectedId ? <Badge tone="neutral">{t('settings.device.default')}</Badge> : null}
                {canManage && id !== selectedId && (connected ? onlineMatches : matches).some(({ device, provider }) => device.status !== 'disabled' && provider.detected) ?
                  <Button size="sm" variant="secondary" disabled={busy}
                    isLoading={savingCliId === id} onClick={() => void chooseDefault(id)}>{t('settings.creation.setDefault')}</Button> : null}
                {canManage && editingModelId !== id ?
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => editModel(id)}>{t('settings.device.editModel')}</Button> : null}
              </div>
              {editingModelId === id ? <form className="ms-settings-device-cli-model" onSubmit={event => { event.preventDefault(); void saveModel(id, modelDraft); }}>
                <Input label={t('settings.device.model')} name={`cli-model-${id}`} value={modelDraft} maxLength={128}
                  placeholder={t('settings.device.modelPlaceholder')} error={modelError || undefined}
                  onChange={event => setModelDraft(event.target.value)} />
                <div className="ms-settings-device-actions">
                  <Button size="sm" variant="primary" type="submit" disabled={busy} isLoading={savingCliId === id}>{t('settings.device.saveModel')}</Button>
                  {cliModels[id] ? <Button size="sm" variant="secondary" disabled={busy}
                    onClick={() => void saveModel(id, null)}>{t('settings.device.resetModel')}</Button> : null}
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditingModelId(undefined)}>{t('settings.device.cancelModel')}</Button>
                </div>
              </form> : null}
            </li>;
          })}
        </ul> : <p className="ms-settings-device-empty">{t(hasDevices ? 'settings.device.noneDetected' : 'settings.device.empty')}</p>}
      </section>

      <RenderPerformanceSettings workspaceId={readiness.workspaceId} canManage={canManage} />

      {isConnectServiceOpen ? (
        <ConnectExecutionServiceDrawer
          canConnectLocal={!localService}
          onClose={() => setIsConnectServiceOpen(false)}
          readiness={readiness}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
        />
      ) : null}
    </div>
  );
}

function ConnectExecutionServiceDrawer({
  canConnectLocal,
  onClose,
  readiness,
  onRefresh,
  isRefreshing
}: {
  canConnectLocal: boolean;
  onClose: () => void;
  readiness: LocalRuntimeReadinessRecord;
  onRefresh: () => void;
  isRefreshing: boolean;
}) {
  const sessionToken = getStoredAuthToken();
  const desktop = getMaxSocialDesktop();
  const [desktopState, setDesktopState] = useState<
    { status: 'idle' | 'connecting' | 'success' | 'error'; message?: string }
  >({ status: 'idle' });
  const [pairing, setPairing] = useState<{ command?: string; error?: string; loading: boolean }>({ loading: false });

  async function generatePairingCommand() {
    setPairing({ loading: true });
    try {
      const { code } = await createRuntimePairingCode(readiness.workspaceId);
      setPairing({
        loading: false,
        command: `maxsocial setup --workspace ${readiness.workspaceId} --api-url ${getApiBaseUrl()} --token ${code}`
      });
    } catch {
      setPairing({ loading: false, error: t('settings.teamAdvanced.runtime.pairingFailed') });
    }
  }

  async function handleDesktopConnect() {
    if (!desktop || !sessionToken) {
      setDesktopState({ status: 'error', message: t('settings.teamAdvanced.runtime.desktopSessionMissing') });
      return;
    }

    setDesktopState({ status: 'connecting' });
    try {
      const result = await desktop.runtime.setup({
        apiUrl: getApiBaseUrl(),
        sessionToken,
        workspaceId: readiness.workspaceId
      });
      setDesktopState({ status: result.ok ? 'success' : 'error', message: result.message });
      if (result.ok) {
        onRefresh();
      }
    } catch (caught) {
      setDesktopState({
        status: 'error',
        message: caught instanceof Error ? caught.message : t('settings.teamAdvanced.runtime.desktopConnectFailed')
      });
    }
  }

  return (
    <Drawer
      className="ms-add-computer-drawer"
      description={t('settings.teamAdvanced.runtime.addComputerDescription')}
      isOpen
      onClose={onClose}
      title={t('settings.teamAdvanced.runtime.addComputer')}
    >
      <div className="ms-add-computer-flow">
        {desktop && canConnectLocal ? (
          <section className="ms-add-computer-step">
            <h3>{t('settings.teamAdvanced.runtime.desktopDetected')}</h3>
            <p>{t('settings.teamAdvanced.runtime.desktopDetectedDescription')}</p>
            <div className="ms-row-actions">
              <Button
                disabled={desktopState.status === 'connecting'}
                onClick={() => void handleDesktopConnect()}
                variant="primary"
              >
                {desktopState.status === 'connecting'
                  ? t('settings.teamAdvanced.runtime.desktopConnecting')
                  : t('settings.teamAdvanced.runtime.desktopConnect')}
              </Button>
              <Badge tone="success">macOS App</Badge>
            </div>
            {desktopState.message ? (
              <p className={desktopState.status === 'error' ? 'ms-inline-error' : 'ms-inline-status'}>
                {desktopState.message}
              </p>
            ) : null}
          </section>
        ) : null}
        <details open={!desktop || !canConnectLocal} className="ms-add-computer-troubleshooting">
          <summary>{t('settings.teamAdvanced.runtime.commandLineSetup')}</summary>
          <div className="ms-add-computer-flow">
            <p>{t('settings.teamAdvanced.runtime.pairingInstallHint')}</p>
            <Button variant="secondary" isLoading={pairing.loading} onClick={() => void generatePairingCommand()}>
              {t('settings.teamAdvanced.runtime.generatePairing')}
            </Button>
            {pairing.error ? <p className="ms-inline-error" role="alert">{pairing.error}</p> : null}
            {pairing.command ? (
              <>
                <CommandStep
                  command={`curl -fsSL ${typeof window !== 'undefined' && !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) ? window.location.origin : (process.env.NEXT_PUBLIC_APP_URL || 'https://your-domain.com')}/install.sh | bash`}
                  index="1"
                  title="首次安装 MaxSocial 命令行工具（已安装可跳过）"
                  helper="支持 macOS / Linux（需 Node.js 20+），安装完成后会自动配置 maxsocial 命令。"
                />
                <CommandStep command={pairing.command} index="2" title={t('settings.teamAdvanced.runtime.connectComputer')}
                  helper={t('settings.teamAdvanced.runtime.pairingExpiry')} />
              </>
            ) : null}
          </div>
        </details>
        <div className="ms-add-computer-waiting">
          <Badge tone={readiness.summary.freshRuntimeCount > 0 ? 'success' : 'warning'}>
            {readiness.summary.freshRuntimeCount > 0
              ? t('settings.teamAdvanced.runtime.ready')
              : t('settings.teamAdvanced.runtime.waiting')}
          </Badge>
          {readiness.summary.freshRuntimeCount === 0 ? (
            <span>{t('settings.teamAdvanced.runtime.waitingDescription')}</span>
          ) : null}
          <Button size="sm" variant="secondary" disabled={isRefreshing} onClick={onRefresh}>
            {t('settings.teamAdvanced.runtime.checkStatus')}
          </Button>
        </div>
        <details className="ms-add-computer-troubleshooting">
          <summary>{t('settings.teamAdvanced.runtime.troubleshootingTitle')}</summary>
          <div>
            <p>{t('settings.teamAdvanced.runtime.troubleshootingDescription')}</p>
            <code>maxsocial status</code>
            <code>maxsocial runtime daemon-status</code>
            <code>maxsocial logs --lines 50</code>
          </div>
        </details>
      </div>
    </Drawer>
  );
}

function CommandStep({
  command,
  helper,
  index,
  title
}: {
  command: string;
  helper?: string;
  index: string;
  title: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(command);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = command;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!ok) throw new Error('execCommand copy failed');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = command;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopied(ok);
        if (ok) window.setTimeout(() => setCopied(false), 1600);
      } catch {
        setCopied(false);
      }
    }
  }

  return (
    <section className="ms-add-computer-step">
      <h3>{index}. {title}</h3>
      <div className="ms-add-computer-command">
        <code>{command}</code>
        <Button
          size="sm"
          variant="secondary"
          aria-label={copied ? t('common.copied') : t('common.copy')}
          title={copied ? t('common.copied') : t('common.copy')}
          onClick={() => void handleCopy()}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </Button>
      </div>
      {helper ? <p className="ms-add-computer-helper">{helper}</p> : null}
    </section>
  );
}

function LoadingSettings() {
  return (
    <div className="ms-layout-grid">
      <section className="ms-section">
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </section>
      <section className="ms-section">
        <Skeleton />
        <Skeleton />
      </section>
    </div>
  );
}

function AnonymousSettings() {
  return (
    <EmptyState
      title={t('settings.authRequired.title')}
      description={t('settings.authRequired.description')}
      actions={
        <>
          <Button variant="primary" onClick={() => (window.location.href = '/login')}>
            {t('auth.login.submit')}
          </Button>
          <Button variant="secondary" onClick={() => (window.location.href = '/register')}>
            {t('auth.register.submit')}
          </Button>
        </>
      }
    />
  );
}

function ErrorSettings({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <EmptyState title={t('settings.error.title')} description={t('settings.error.description')} actions={onRetry && <Button onClick={onRetry}>{t('settings.error.retry')}</Button>}>
      <p className="ms-inline-error">{message}</p>
    </EmptyState>
  );
}

function SettingsRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="ms-dashboard-snapshot__row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function providerLabel(provider: string) {
  const runtimeProviderLabels: Record<string, string> = {
    codex_cli: t('virtualTeams.runtime.providerCodexCli'),
    claude_cli: t('virtualTeams.runtime.providerClaudeCli'),
    opencode_cli: t('virtualTeams.runtime.providerOpenCodeCli'),
    antigravity_cli: t('virtualTeams.runtime.providerAntigravityCli'),
    doubao_voice: t('virtualTeams.runtime.providerDoubao'),
    hyperframes: t('virtualTeams.runtime.providerHyperframes'),
    openmontage: t('virtualTeams.runtime.providerOpenMontage')
  };

  if (runtimeProviderLabels[provider]) {
    return runtimeProviderLabels[provider];
  }

  if (provider === 'local') {
    return t('settings.provider.local');
  }

  if (provider === 'google') {
    return t('settings.provider.google');
  }

  return provider;
}

function settingsContentMode(sectionId: SettingsSectionId) {
  if (sectionId === 'channels' || sectionId === 'creation' || sectionId === 'search' || sectionId === 'gpu' || sectionId === 'device' || sectionId === 'storage' || sectionId === 'system-logs') {
    return 'wide';
  }

  return 'standard';
}

function isAdminSettingsSectionId(value: SettingsSectionId) {
  return value === 'system-logs';
}

function connectionModeLabel(mode: ChannelProviderRecord['connectionMode']) {
  if (mode === 'oauth') {
    return t('channels.mode.oauth');
  }

  if (mode === 'api_key') {
    return t('channels.mode.apiKey');
  }

  return t('channels.mode.manual');
}

function publishingModeLabel(mode: ChannelRecord['publishingMode']) {
  return mode === 'automatic'
    ? t('channels.capability.automatic')
    : t('channels.capability.manualPackage');
}

function authStatusLabel(status: ChannelRecord['authStatus']) {
  if (status === 'connected') {
    return t('channels.status.connected');
  }

  if (status === 'manual') {
    return t('channels.status.readyForPackage');
  }

  if (status === 'disabled') {
    return t('channels.status.disabled');
  }

  return t('channels.status.needsReconnect');
}

function authStatusTone(status: ChannelRecord['authStatus']): BadgeTone {
  if (status === 'connected' || status === 'manual') {
    return 'success';
  }

  if (status === 'disabled') {
    return 'neutral';
  }

  return 'warning';
}

function createSettingValues(
  settings: ChannelRecord['settings'] | undefined,
  fields: string[]
): Record<string, ChannelSettingValue> {
  const source = settings ?? {};

  return Object.fromEntries(
    fields.map((field) => {
      const value = source[field];
      if (field === 'publishingAdapterDryRun') {
        return [field, typeof value === 'boolean' ? value : value === 'false' ? false : true];
      }

      if (field === 'publishingAdapterMode') {
        return [field, value === 'mock_success' ? 'mock_success' : 'real_send'];
      }

      return [field, typeof value === 'string' ? value : defaultProviderSettingValue(field)];
    })
  );
}

function createSettingsPayload(values: Record<string, ChannelSettingValue>) {
  return Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value] as const)
      .filter(([, value]) => (typeof value === 'string' ? value.length > 0 : true))
  );
}

function resolveChannelAccountName(
  accountName: string,
  provider: ChannelProviderRecord,
  settings: Record<string, unknown>
) {
  const explicitName = accountName.trim();
  if (explicitName) {
    return explicitName;
  }

  const destination = getPrimaryDestinationValue(provider, settings);
  if (destination) {
    return `${provider.name} ${destination}`;
  }

  return provider.name;
}

function resolveChannelAccountHandle(
  accountHandle: string,
  provider: ChannelProviderRecord,
  settings: Record<string, unknown>
) {
  const explicitHandle = accountHandle.trim();
  if (explicitHandle) {
    return explicitHandle;
  }

  const destination = getPrimaryDestinationValue(provider, settings);
  if (provider.id === 'telegram' && destination?.startsWith('@')) {
    return destination;
  }

  return '';
}

function getPrimaryDestinationValue(provider: ChannelProviderRecord, settings: Record<string, unknown>) {
  if (provider.id === 'telegram') {
    const value = settings.telegramChatId;
    return typeof value === 'string' && value.trim() ? value.trim() : '';
  }

  const primaryField = provider.setup.settingFields.find((field) => isPrimaryProviderSettingField(provider, field));
  const value = primaryField ? settings[primaryField] : null;
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function defaultProviderSettingValue(field: string) {
  if (field === 'telegramBotTokenEnv') {
    return 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
  }

  if (field === 'slackWebhookUrlEnv') {
    return 'MAXSOCIAL_SLACK_WEBHOOK_URL';
  }

  if (field === 'discordWebhookUrlEnv') {
    return 'MAXSOCIAL_DISCORD_WEBHOOK_URL';
  }

  return '';
}

function isPrimaryProviderSettingField(provider: ChannelProviderRecord, field: string) {
  if (provider.id === 'telegram') {
    return false;
  }

  return !field.endsWith('Env') && field !== 'publishingAdapterDryRun' && field !== 'publishingAdapterMode';
}

function isRequiredProviderSettingField(provider: ChannelProviderRecord, field: string) {
  return provider.id !== 'telegram' && field === 'telegramChatId';
}

const providerFieldLabelKeys = {
  telegramChatId: 'channels.settings.field.telegramChatId',
  telegramBotTokenEnv: 'channels.settings.field.telegramBotTokenEnv',
  slackWebhookUrlEnv: 'channels.settings.field.slackWebhookUrlEnv',
  discordWebhookUrlEnv: 'channels.settings.field.discordWebhookUrlEnv',
  nativeHandoffUrl: 'channels.settings.field.nativeHandoffUrl'
} as const satisfies Record<string, MessageKey>;

function formatProviderFieldLabel(field: string) {
  const mappedKey = providerFieldLabelKeys[field as keyof typeof providerFieldLabelKeys];
  if (mappedKey) {
    return t(mappedKey);
  }

  return field
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(getRuntimeLocale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function settingPlaceholder(field: string) {
  if (field === 'telegramChatId') {
    return '@your_channel_or_chat_id';
  }

  if (field === 'telegramBotTokenEnv') {
    return 'MAXSOCIAL_TELEGRAM_BOT_TOKEN';
  }

  if (field === 'slackWebhookUrlEnv') {
    return 'MAXSOCIAL_SLACK_WEBHOOK_URL';
  }

  if (field === 'discordWebhookUrlEnv') {
    return 'MAXSOCIAL_DISCORD_WEBHOOK_URL';
  }

  if (field.endsWith('Env')) {
    return 'MAXSOCIAL_PROVIDER_SECRET_ENV';
  }

  if (field.toLowerCase().includes('url')) {
    return 'https://example.com/native-preview';
  }

  if (field.toLowerCase().includes('id')) {
    return 'provider-destination-id';
  }

  return t('channels.settings.placeholder');
}
