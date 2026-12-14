'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, Database, FolderOpen, HardDrive, RefreshCw } from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Input, Skeleton } from '../../ui/primitives';
import { getMaxSocialDesktop } from '../../lib/desktop/client';
import { ProviderSetupGuide, useSetupCopy } from './provider-setup-guide';
import { StorageInventory } from './storage-inventory';
import { PublishCloudSyncPanel } from '../publishing/publish-cloud-sync-panel';

type Provider = 'r2' | 's3' | 'drive';
type Details = { endpoint?: string; bucket?: string; region?: string; publicBaseUrl?: string; accessKeyId?: string; secretAccessKey?: string; folderId?: string; clientId?: string; clientSecret?: string };
type Settings = { localPath: string; defaultProvider: Provider; providers: Record<Provider, Details>; drive?: { available: boolean; authorized: boolean } };
type TestResult = { ok: boolean; reason: string };

export function StorageSettings({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const { t } = useI18n();
  const copy = useSetupCopy();
  const [tab, setTab] = useState<'local' | 'cloud'>('local');
  const [provider, setProvider] = useState<Provider>('r2');
  const [settings, setSettings] = useState<Settings>();
  const [localPath, setLocalPath] = useState('');
  const [localSource, setLocalSource] = useState<'configured' | 'legacy' | 'default'>();
  const [details, setDetails] = useState<Details>({});
  const [test, setTest] = useState<{ provider: Provider; details: Details; result: TestResult }>();
  const [authUrl, setAuthUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const endpoint = `/workspaces/${workspaceId}/storage-settings`;

  useEffect(() => {
    let active = true;
    void apiRequest<Settings>(endpoint).then(async value => {
      if (!active) return;
      setSettings(value);
      setProvider(value.defaultProvider);
      setDetails(value.providers[value.defaultProvider] ?? {});
      const desktop = getMaxSocialDesktop();
      const local = await desktop?.localSettings?.storagePath?.();
      if (active) {
        setLocalPath(local?.value ?? value.localPath);
        setLocalSource(local?.source);
      }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : String(e)); });
    return () => { active = false; };
  }, [endpoint]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  function configured(item: Provider, value = settings?.providers[item]) {
    return item === 'r2' || item === 's3' ? Boolean(value?.endpoint && value.bucket && value.accessKeyId && value.secretAccessKey)
      : Boolean(settings?.drive?.authorized && value?.folderId);
  }

  function save(target?: Provider, makeDefault = false, draft = details) {
    if (!settings) return;
    void run(async () => {
      if (!target) {
        const desktop = getMaxSocialDesktop();
        if (desktop?.localSettings?.setStoragePath) {
          const saved = await desktop.localSettings.setStoragePath(localPath);
          setLocalPath(saved.value);
          setLocalSource(saved.source ?? 'configured');
          setNotice(copy('本地存储路径已保存。', 'Local storage path saved.'));
          return;
        }
      }
      const value = await apiRequest<Settings>(endpoint, { method: 'PATCH', body: {
        localPath: target ? settings.localPath : localPath,
        defaultProvider: target && makeDefault ? target : settings.defaultProvider,
        providers: target ? { ...settings.providers, [target]: draft } : settings.providers
      } });
      setSettings(value);
      if (target === provider && !makeDefault) setDetails(value.providers[provider] ?? {});
      setNotice(
        makeDefault
          ? copy('已设为默认云端存储。', 'Set as default cloud storage.')
          : target
            ? copy('云端存储配置已保存。', 'Cloud storage settings saved.')
            : copy('本地存储路径已保存。', 'Local storage path saved.')
      );
    });
  }

  function testProvider() {
    const draft = details;
    setTest(undefined);
    void run(async () => {
      const result = await apiRequest<TestResult>(`${endpoint}/${provider}/test`, {
        method: 'POST', body: provider === 'drive' ? { folderId: draft.folderId } : draft, timeoutMs: 26000
      });
      setTest({ provider, details: draft, result });
    });
  }

  function update(key: keyof Details, value: string) {
    setTest(undefined);
    setDetails(current => ({ ...current, [key]: value || undefined }));
  }

  if (!settings) return error ? <p role="alert" className="ms-inline-error">{error}</p> : <Skeleton />;
  const activeTest = test?.provider === provider && test.details === details ? test.result : undefined;
  const status = (item: Provider) => item === 'drive' && !settings.drive?.available
    ? copy('需部署配置', 'Server setup required')
    : configured(item) ? copy('已配置', 'Configured')
      : item === 'drive' && settings.drive?.authorized ? copy('待选目录', 'Folder needed')
        : copy('未配置', 'Not configured');
  const testLabel = activeTest?.ok ? (provider === 'drive' ? copy('目录可写入', 'Folder writable') : copy('连接正常', 'Connected'))
    : activeTest ? copy('测试失败', 'Test failed') : status(provider);
  const reason = activeTest?.reason;
  const testError = reason === 'r2_config_invalid' ? copy('请核对 S3 API 地址、存储桶名称和密钥。', 'Check the S3 endpoint, bucket name, and credentials.')
    : reason === 'r2_http_403' || reason === 'r2_http_401' ? copy('请检查密钥是否有该存储桶的读写权限。', 'Check whether this key has read/write access to the bucket.')
      : reason === 'r2_http_404' ? copy('找不到该存储桶，请核对桶名称和 S3 API 地址。', 'Bucket not found. Check its name and S3 endpoint.')
        : reason === 'drive_reconnect' || reason === 'drive_scope_missing' ? copy('请重新连接 Google Drive。', 'Reconnect Google Drive.')
          : reason?.startsWith('drive_') ? copy('请检查 Google Drive 授权和目录权限，或在这里创建 MaxSocial 文件夹。', 'Check authorization and folder permissions, or create a MaxSocial folder here.')
            : copy('无法连接，请检查网络和地址后重试。', 'Unable to connect. Check the network and endpoint.');

  const providerMeta: Record<Provider, { icon: typeof Cloud; name: string; subtitle: string }> = {
    r2: { icon: Cloud, name: t('settings.storage.r2.title'), subtitle: copy('Cloudflare 零出口流量对象存储', 'Zero-egress S3 object storage') },
    s3: { icon: Database, name: copy('S3 兼容 / MinIO', 'S3-Compatible / MinIO'), subtitle: copy('自建 MinIO、AWS S3 或阿里云 OSS', 'Self-hosted MinIO, AWS S3 or OSS') },
    drive: { icon: HardDrive, name: t('settings.storage.drive.title'), subtitle: copy('团队共享网盘目录备份', 'Team Google Drive backup folder') }
  };

  return (
    <div className="ms-settings-storage-layout ms-storage-v2">
      <div className="ms-settings-creation-tabs" role="tablist" aria-label={t('settings.nav.storage')}>
        <button type="button" role="tab" aria-selected={tab === 'local'} onClick={() => { setTab('local'); setError(''); setNotice(''); }}>
          {t('settings.storage.local.title')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'cloud'} onClick={() => { setTab('cloud'); setError(''); setNotice(''); }}>
          {t('settings.storage.cloud.title')}
        </button>
      </div>

      {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
      {notice ? (
        <p role="status" className="ms-storage-notice">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      ) : null}

      {tab === 'local' ? (
        <div className="ms-storage-local-stack">
          <section className="ms-storage-card">
            <header className="ms-storage-card__head">
              <div className="ms-storage-card__title">
                <span className="ms-storage-card__icon"><FolderOpen size={16} aria-hidden="true" /></span>
                <div>
                  <div className="ms-storage-card__title-row">
                    <h2>{copy('本地存储目录', 'Local storage directory')}</h2>
                    <Badge tone="success">{t('settings.storage.local.available')}</Badge>
                  </div>
                  <p>{t('settings.storage.local.description')}</p>
                </div>
              </div>
              <div className="ms-storage-actions">
                {getMaxSocialDesktop()?.localSettings?.chooseStoragePath ? (
                  <Button size="sm" variant="secondary" disabled={!canManage || busy} onClick={() => void run(async () => {
                    const picked = await getMaxSocialDesktop()?.localSettings?.chooseStoragePath?.();
                    if (picked?.value) setLocalPath(picked.value);
                  })}>
                    {copy('选择目录', 'Choose folder')}
                  </Button>
                ) : null}
                <Button size="sm" variant="primary" disabled={!canManage || busy} onClick={() => save()}>
                  {copy('保存路径', 'Save path')}
                </Button>
              </div>
            </header>

            <div className="ms-storage-path-box">
              <Input
                label={copy('托管根目录路径', 'Managed root directory')}
                value={localPath}
                onChange={e => setLocalPath(e.target.value)}
                disabled={!canManage || busy}
              />
              {localSource === 'legacy' ? (
                <p className="ms-storage-hint">{copy('已识别并继续使用原有存储目录。', 'Continuing with your existing storage directory.')}</p>
              ) : localSource === 'default' ? (
                <p className="ms-storage-hint">{copy('当前使用「文稿」中的默认 MaxSocial 目录。', 'Using the default MaxSocial folder in Documents.')}</p>
              ) : null}
            </div>
          </section>

          <StorageInventory key={workspaceId} endpoint={endpoint + '/inventory'} />
        </div>
      ) : (
        <div className="ms-storage-cloud-stack">
          <section className="ms-storage-cloud-grid">
            <aside className="ms-storage-card ms-storage-providers" aria-label={t('settings.storage.cloud.title')}>
              <div className="ms-storage-providers__head">
                <h2>{copy('存储提供商', 'Providers')}</h2>
                <small>{copy('选择并配置云端对象存储', 'Choose a cloud storage backend')}</small>
              </div>
              <div className="ms-storage-providers__list">
                {(['r2', 's3', 'drive'] as const).map(item => {
                  const Icon = providerMeta[item].icon;
                  const isSelected = provider === item;
                  const isDefault = settings.defaultProvider === item;
                  const isReady = configured(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      className={`ms-storage-provider-item${isSelected ? ' is-selected' : ''}`}
                      aria-pressed={isSelected}
                      disabled={busy}
                      onClick={() => {
                        setProvider(item);
                        setDetails(settings.providers[item] ?? {});
                        setError('');
                        setNotice('');
                      }}
                    >
                      <div className="ms-storage-provider-item__top">
                        <span className="ms-storage-provider-item__icon"><Icon size={15} aria-hidden="true" /></span>
                        <strong>{providerMeta[item].name}</strong>
                        <div className="ms-storage-provider-item__badges">
                          {isDefault ? <Badge tone="info">{copy('默认', 'Default')}</Badge> : null}
                          <Badge tone={isReady ? 'success' : 'neutral'}>{status(item)}</Badge>
                        </div>
                      </div>
                      <p>{providerMeta[item].subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="ms-storage-card ms-storage-detail" aria-busy={busy}>
              <header className="ms-storage-card__head">
                <div className="ms-storage-card__title">
                  <div>
                    <div className="ms-storage-card__title-row">
                      <h2>{providerMeta[provider].name}</h2>
                      <Badge tone={activeTest?.ok ? 'success' : activeTest ? 'danger' : configured(provider) ? 'success' : 'neutral'}>
                        {testLabel}
                      </Badge>
                      {settings.defaultProvider === provider ? <Badge tone="info">{copy('当前默认', 'Default')}</Badge> : null}
                    </div>
                    <p>{providerMeta[provider].subtitle}</p>
                  </div>
                </div>
                <div className="ms-storage-actions">
                  <Button size="sm" variant="secondary" disabled={!canManage || busy || !configured(provider, details)} onClick={testProvider}>
                    {copy('测试连接', 'Test')}
                  </Button>
                  {settings.defaultProvider !== provider ? (
                    <Button size="sm" variant="secondary" disabled={!canManage || busy || !configured(provider)} onClick={() => save(provider, true, settings.providers[provider])}>
                      {copy('设为默认', 'Set default')}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="primary" disabled={!canManage || busy || (provider === 'drive' && !configured(provider, details))} onClick={() => save(provider)}>
                    {copy('保存配置', 'Save')}
                  </Button>
                </div>
              </header>

              {activeTest && !activeTest.ok ? <p role="alert" className="ms-inline-error">{testError}</p> : null}
              {provider !== 's3' ? <ProviderSetupGuide provider={provider} /> : null}

              {provider === 'r2' || provider === 's3' ? (
                <div className="ms-storage-form-grid">
                  <div className="ms-storage-form-span">
                    <Input
                      label={copy('S3 API 地址 (Endpoint)', 'S3 API endpoint')}
                      placeholder={provider === 'r2' ? 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com' : 'http://127.0.0.1:19000'}
                      value={details.endpoint ?? ''}
                      disabled={!canManage || busy}
                      onChange={e => update('endpoint', e.target.value)}
                    />
                  </div>
                  <Input
                    label={copy('存储桶名称 (Bucket)', 'Bucket name')}
                    placeholder="maxsocial-cloud"
                    value={details.bucket ?? ''}
                    disabled={!canManage || busy}
                    onChange={e => update('bucket', e.target.value)}
                  />
                  {provider === 's3' ? (
                    <Input
                      label="Region"
                      placeholder="us-east-1"
                      value={details.region ?? ''}
                      disabled={!canManage || busy}
                      onChange={e => update('region', e.target.value)}
                    />
                  ) : (
                    <Input
                      label={copy('公开访问域名（可选）', 'Public URL (Optional)')}
                      placeholder="https://cdn.example.com"
                      value={details.publicBaseUrl ?? ''}
                      disabled={!canManage || busy}
                      onChange={e => update('publicBaseUrl', e.target.value)}
                    />
                  )}
                  <Input
                    label="Access Key ID"
                    value={details.accessKeyId ?? ''}
                    disabled={!canManage || busy}
                    onChange={e => update('accessKeyId', e.target.value)}
                  />
                  <Input
                    label="Secret Access Key"
                    type="password"
                    autoComplete="new-password"
                    value={details.secretAccessKey === 'configured' ? '' : details.secretAccessKey ?? ''}
                    placeholder={settings.providers[provider]?.secretAccessKey === 'configured' ? copy('已保存密钥，留空保持不变', 'Saved — leave blank to keep') : ''}
                    disabled={!canManage || busy}
                    onChange={e => update('secretAccessKey', e.target.value || settings.providers[provider]?.secretAccessKey || '')}
                  />
                </div>
              ) : settings.drive?.available ? (
                <div className="ms-storage-drive-box">
                  <div className="ms-storage-actions">
                    <Button size="sm" variant="secondary" disabled={!canManage || busy} onClick={() => void run(async () => {
                      const value = await apiRequest<{ url: string }>(`${endpoint}/drive/authorize`, { method: 'POST' });
                      setAuthUrl(value.url);
                    })}>
                      {settings.drive.authorized ? copy('重新连接', 'Reconnect') : copy('连接 Google Drive', 'Connect Google Drive')}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
                      const value = await apiRequest<Settings>(endpoint);
                      setSettings(value);
                      if (value.drive?.authorized) setAuthUrl('');
                    })}>
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>{copy('刷新授权状态', 'Refresh')}</span>
                    </Button>
                  </div>
                  {authUrl ? (
                    <a className="ms-storage-auth-link" href={authUrl} target="_blank" rel="noreferrer">
                      {copy('在浏览器中继续 Google 授权 ↗', 'Continue Google authorization in your browser ↗')}
                    </a>
                  ) : null}
                  {settings.drive.authorized ? (
                    <div className="ms-storage-drive-folder">
                      <Input
                        label={copy('已授权的文件夹 ID', 'Authorized folder ID')}
                        value={details.folderId ?? ''}
                        disabled={!canManage || busy}
                        onChange={e => update('folderId', e.target.value)}
                      />
                      <Button size="sm" variant="secondary" disabled={!canManage || busy} onClick={() => void run(async () => {
                        const value = await apiRequest<{ folderId: string }>(`${endpoint}/drive/folder`, { method: 'POST', timeoutMs: 26000 });
                        update('folderId', value.folderId);
                      })}>
                        {copy('自动创建 MaxSocial 文件夹', 'Create MaxSocial folder')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="ms-storage-hint">{copy('当前实例尚未配置 Google OAuth 凭据，请联系管理员启用 Google Drive 授权。', 'Ask your administrator to enable Google Drive authorization.')}</p>
              )}
            </div>
          </section>

          <PublishCloudSyncPanel workspaceId={workspaceId} />
        </div>
      )}
    </div>
  );
}
