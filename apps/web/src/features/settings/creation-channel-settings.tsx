'use client';

import { useEffect, useMemo, useState } from 'react';
import { type CreationCapability } from '@maxsocial/shared';
import { apiRequest } from '../../lib/api/client';
import { t, type MessageKey } from '../../lib/i18n';
import { Badge, Button, Input, Select, Skeleton } from '../../ui/primitives';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';

import { ProviderSetupGuide, providerGuides, useSetupCopy } from './provider-setup-guide';

type Voice = { id: string; name: string };

type Channel = {
  capability: CreationCapability;
  id: string;
  name: string;
  providerName?: string;
  url: string;
  testStatus?: string;
  model: string;
  defaultVoice?: Voice | null;
  credentialEnv: string;
  configured: boolean;
  credentialAvailable: boolean;
  hasSavedKey?: boolean;
  isDefault: boolean;
  isEnabled: boolean;
  routeStrategy: 'single' | 'fallback' | 'parallel';
  fallbackProviderIds: string[];
  enabledProviderIds: string[];
};

type CreationTab =
  | 'image'
  | 'voice'
  | 'transcription'
  | 'video'
  | 'music'
  | 'imageGallery'
  | 'videoGallery'
  | 'audioGallery';

type ChannelViewMode = 'generation' | 'stock';

const capabilityByTab: Record<CreationTab, CreationCapability> = {
  image: 'image',
  voice: 'voice',
  transcription: 'transcription',
  video: 'video',
  music: 'music',
  imageGallery: 'imageGallery',
  videoGallery: 'videoGallery',
  audioGallery: 'audioGallery'
};

const modeByTab: Record<CreationTab, ChannelViewMode> = {
  image: 'generation',
  voice: 'generation',
  transcription: 'generation',
  video: 'generation',
  music: 'generation',
  imageGallery: 'stock',
  videoGallery: 'stock',
  audioGallery: 'stock'
};

function defaultChannelModel(providerId: string, capability: CreationCapability) {
  if (capability === 'transcription' && providerId === 'elevenlabs') return 'scribe_v2';
  return '';
}

function defaultChannelUrl(providerId: string, capability: CreationCapability) {
  if (capability === 'image' && providerId === 'gemini') return 'https://generativelanguage.googleapis.com/v1beta';
  if (capability === 'image' && providerId === 'minimax') return 'https://api.minimax.io/v1';
  return providerGuides[providerId]?.apiUrl ?? '';
}

export function CreationChannelSettings({ workspaceId, tab, canManage, initialChannelId }: { workspaceId: string; tab: CreationTab; canManage: boolean; initialChannelId?: string }) {
  const copy = useSetupCopy();
  const capability = capabilityByTab[tab];
  const mode = modeByTab[tab];
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [selected, setSelected] = useState('');
  const [model, setModel] = useState('');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [draftTest, setDraftTest] = useState<{ url: string; apiKey: string; model: string; status: string } | null>(null);
  const [testMessage, setTestMessage] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [customModel, setCustomModel] = useState(false);
  const [syncingModels, setSyncingModels] = useState(false);
  const [draftVoice, setDraftVoice] = useState<Voice | null>();
  const [voiceOptions, setVoiceOptions] = useState<Voice[]>([]);
  const [voiceCursor, setVoiceCursor] = useState<string | null>(null);
  const [syncingVoices, setSyncingVoices] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [strategy, setStrategy] = useState<'single' | 'fallback' | 'parallel'>(mode === 'stock' ? 'parallel' : 'single');
  const [enabledSources, setEnabledSources] = useState<string[]>([]);
  const [fallbackIds, setFallbackIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<{ id: string; title: string; previewUrl?: string; sourceUrl?: string; providerId?: string; providerName?: string }>>([]);
  const [searchFailures, setSearchFailures] = useState<Array<{ providerId: string; message: string }>>([]);

  const endpoint = `/workspaces/${workspaceId}/creation-channels`;
  const defaultChannel = channels?.find(channel => channel.isDefault) ?? null;
  const activeSources = channels?.filter(channel => channel.isEnabled) ?? [];
  const selectedChannel = channels?.find(channel => channel.id === selected) ?? null;
  const current = selectedChannel ?? defaultChannel;
  const guide = current ? providerGuides[current.id] : undefined;
  const defaultAddress = current ? defaultChannelUrl(current.id, capability) : '';
  const elevenLabsVoice = tab === 'voice' && current?.id === 'elevenlabs';
  const elevenLabsTranscription = tab === 'transcription' && current?.id === 'elevenlabs';
  const elevenLabs = elevenLabsVoice || elevenLabsTranscription;
  const baseUrl = url.trim().replace(/\/$/, '');
  const canSync = tab === 'image' || (elevenLabs && (baseUrl === defaultAddress || baseUrl === 'https://api.elevenlabs.io'));
  const voice = draftVoice === undefined ? current?.defaultVoice : draftVoice;
  const voiceChanged = elevenLabsVoice && (voice?.id ?? null) !== (current?.defaultVoice?.id ?? null);
  const nativeTest = ((current?.id === 'seedance' || current?.id === 'mureka') && baseUrl === defaultAddress)
    || (current?.id === 'gpu_worker' && Boolean(baseUrl));
  const canTest = mode === 'stock' || canSync || nativeTest;
  const activeDraftTest = draftTest && draftTest.url === (mode === 'stock' ? '' : url) && draftTest.apiKey === apiKey && draftTest.model === model ? draftTest : null;
  const hasConnectionChanges = Boolean(current && (url !== current.url || model !== current.model || apiKey.trim()));
  const effectiveStatus = (channel: Channel) => channel.id === current?.id
    ? activeDraftTest?.status ?? (hasConnectionChanges ? 'untested' : channel.testStatus)
    : channel.testStatus;
  const statusTone = (channel: Channel) => effectiveStatus(channel) === 'healthy' ? 'success' as const : effectiveStatus(channel) === 'failed' ? 'danger' as const : 'neutral' as const;
  const statusLabel = (channel: Channel) => {
    const status = effectiveStatus(channel);
    if (mode === 'stock') {
      if (status === 'healthy') return copy('试搜通过', 'Search verified');
      if (status === 'failed') return t('settings.creation.testFailed');
      return channel.credentialAvailable ? copy('密钥已保存 · 未验证', 'Key available · unverified') : t('settings.creation.statusNeedsAuth');
    }
    if (status === 'healthy') return channel.id === 'elevenlabs' ? copy('模型目录可读', 'Model list reachable') : t('settings.creation.testPassed');
    if (status === 'failed') return t('settings.creation.testFailed');
    if (!channel.configured) return t('settings.creation.statusUnconfigured');
    if (!channel.credentialAvailable) return t('settings.creation.statusNeedsAuth');
    return t('settings.creation.untested');
  };

  useEffect(() => {
    let active = true;
    setChannels(null);
    setSelected('');
    setModel('');
    setName(''); setUrl(''); setTestMessage(''); setApiKey(''); setShowKey(false); setModelOptions([]); setDraftTest(null); setCustomModel(false);
    setSearchFailures([]);
    setEnabledSources([]);
    setFallbackIds([]);
    setError('');
    void apiRequest<{ channels: Channel[] }>(endpoint).then(result => {
      if (!active) return;
      const candidates = result.channels.filter(channel => channel.capability === capability);
      const requestedId = initialChannelId && candidates.some(channel => channel.id === initialChannelId) ? initialChannelId : '';
      const defaultId = candidates.find(channel => channel.isDefault)?.id ?? '';
      const targetId = requestedId || defaultId || candidates[0]?.id || '';
      setChannels(candidates);
      setSelected(targetId);
      setEnabledSources(candidates.find(channel => channel.enabledProviderIds.length > 0)?.enabledProviderIds ?? []);
      setFallbackIds(candidates.find(channel => channel.fallbackProviderIds.length > 0)?.fallbackProviderIds ?? []);
      setStrategy(candidates.find(channel => channel.routeStrategy)?.routeStrategy ?? (mode === 'stock' ? 'parallel' : 'single'));
      const initial = candidates.find(channel => channel.id === targetId);
      if (initial) {
        setModel(initial.model || defaultChannelModel(initial.id, capability));
        setName(initial.name); setUrl(initial.url || (mode === 'generation' ? defaultChannelUrl(initial.id, capability) : ''));
      }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : String(e)); });
    return () => { active = false; };
  }, [endpoint, capability]);

  function choose(id: string) {
    const channel = channels?.find(channel => channel.id === id);
    if (!channel) return;
    setSelected(id);
    setModel(channel.model || defaultChannelModel(channel.id, capability));
    resetVoices();
    setName(channel.name); setUrl(channel.url || (mode === 'generation' ? defaultChannelUrl(channel.id, capability) : '')); setTestMessage(''); setApiKey(''); setShowKey(false); setModelOptions([]); setDraftTest(null); setCustomModel(false);
  }

  function resetVoices() {
    setDraftVoice(undefined);
    setVoiceOptions([]);
    setVoiceCursor(null);
    setVoiceFeedback('');
  }

  async function save(makeDefault: boolean, provider = channels?.find(channel => channel.id === selected)) {
    if (!provider) return;
    setSaving(true);
    setError('');
    try {
      const result = await apiRequest<{ channels: Channel[] }>(`${endpoint}/${capability}`, {
        method: 'PATCH',
        body: {
          providerId: provider.id,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          name: provider.id === selected ? name : provider.name,
          url: provider.id === selected ? url : provider.url,
          model: provider.id === selected ? model : provider.model,
          ...(elevenLabsVoice && provider.id === 'elevenlabs' && (voiceChanged || (apiKey.trim() && voice))
            ? { defaultVoiceId: voice?.id ?? null } : {}),
          credentialEnv: provider.credentialEnv,
          makeDefault: false
        }
      });
      let next = result.channels.filter(channel => channel.capability === capability);
      if (makeDefault) {
        const nextFallbackIds = strategy === 'fallback' ? fallbackIds.filter(id => id !== provider.id) : [];
        const routed = await apiRequest<{ channels: Channel[] }>(`${endpoint}/${capability}/route`, {
          method: 'PATCH',
          body: {
            strategy: strategy === 'fallback' ? 'fallback' : 'single',
            primaryProviderId: provider.id,
            fallbackProviderIds: nextFallbackIds
          }
        });
        next = routed.channels.filter(channel => channel.capability === capability);
        setFallbackIds(nextFallbackIds);
      }
      setChannels(next);
      setSelected(provider.id);
      setDraftVoice(undefined);
      setVoiceFeedback('');
      setApiKey(''); setShowKey(false); setTestMessage(''); setDraftTest(null);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setError(reason === 'voice_unavailable' ? copy('这个音色在当前 ElevenLabs 账号中不可用。请刷新列表后重新选择。', 'This voice is unavailable for the current ElevenLabs account. Refresh the list and choose again.')
        : reason === 'voice_credentials_changed' ? copy('密钥已更新，请重新加载音色。', 'The key changed. Reload the voices.')
        : reason === 'elevenlabs_missing_permissions' && voiceChanged ? copy('当前密钥缺少读取音色的权限。', 'This API key cannot read voices.') : reason);
    } finally {
      setSaving(false);
    }
  }

  function connectionFeedback(reason: string) {
    const keySource = apiKey.trim() ? copy('新输入的密钥', 'the entered key') : current?.hasSavedKey ? copy('已保存的密钥', 'the saved key') : copy('服务端密钥', 'the server key');
    if (reason === 'missing_key') return copy('请先填写 API 密钥。', 'Enter an API key first.');
    if (reason === 'invalid_url') return copy('API 地址无效或无法用于连接测试。', 'The API address is invalid or unavailable for testing.');
    if (reason === 'gemini_invalid_api_key') return copy('Gemini 拒绝了当前密钥，请核对 Google AI Studio 中的 API 密钥。', 'Gemini rejected the API key. Check the key in Google AI Studio.');
    if (reason === 'pixabay_invalid_api_key') return copy('Pixabay 拒绝了当前密钥，请从 API 文档页复制完整密钥。', 'Pixabay rejected the API key. Copy the complete key from its API documentation.');
    if (current?.id === 'pixabay' && reason === 'connection_failed') return copy('暂时连不上 Pixabay，请检查网络或应用的 HTTPS 代理后重试。', 'Could not reach Pixabay. Check your network or the app’s HTTPS proxy and try again.');
    if (reason === 'model_missing') return copy('该模型不在返回的模型列表中。', 'The model was not found in the returned list.');
    if (reason === 'http_429') return copy('请求受限，请检查账户额度或稍后重试。', 'Check your quota or try again later.');
    if (current?.id === 'elevenlabs') {
      if (reason === 'elevenlabs_invalid_api_key') return copy(`ElevenLabs 判定「${keySource}」无效。请从 Developers → API Keys 复制完整密钥并粘贴后重试。`, `ElevenLabs rejected ${keySource} as invalid. Copy the full key from Developers → API Keys and try again.`);
      if (reason === 'elevenlabs_missing_permissions') return copy(`「${keySource}」没有读取模型目录的权限。请在 ElevenLabs 中检查该密钥的权限。`, `${keySource} cannot read the model catalog. Review the key permissions in ElevenLabs.`);
      if (reason === 'elevenlabs_workspace_not_found') return copy('ElevenLabs 找不到密钥对应的工作区，请从当前工作区重新复制密钥。', 'ElevenLabs could not find the workspace. Copy a key from the current workspace.');
      if (reason === 'http_401' || reason === 'http_403') return copy(`ElevenLabs 拒绝了「${keySource}」（${reason.slice(5)}）。请核对完整密钥、模型读取权限和 IP 限制。`, `ElevenLabs rejected ${keySource} (${reason.slice(5)}). Check the full key, model read permission, and IP restrictions.`);
    }
    if (reason === 'http_401' || reason === 'http_403') return copy('请核对密钥及其权限。', 'Check the API key and its permissions.');
    if (reason === 'connection_failed' || reason === 'invalid_response' || /^http_[0-9]{3}$/.test(reason)) return copy('无法读取服务商响应，请检查 API 地址和网络后重试。', 'Could not read the provider response. Check the API address and network.');
    return reason;
  }

  async function testChannel() {
    if (!current) return;
    const draft = { url: mode === 'stock' ? '' : url, apiKey, model };
    setTesting(true); setError(''); setTestMessage('');
    try {
      const result = await apiRequest<{ status: string; reason: string; channels?: Channel[] }>(`${endpoint}/${capability}/${current.id}/test`, { method: 'POST', ...(hasConnectionChanges ? { body: draft } : {}), timeoutMs: 15000 });
      if (result.channels) setChannels(result.channels.filter(channel => channel.capability === capability));
      setDraftTest({ ...draft, status: result.status });
      setTestMessage(result.status === 'healthy' ? '' : connectionFeedback(result.reason));
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setTesting(false); }
  }

  async function syncModels() {
    if (!current) return;
    setSyncingModels(true); setError('');
    try {
      const result = await apiRequest<{ models: string[] }>(`${endpoint}/${capability}/${current.id}/models`, { method: 'POST', body: { url, apiKey }, timeoutMs: 15000 });
      setModelOptions(result.models); setCustomModel(Boolean(model && !result.models.includes(model)));
      if (!model && tab !== 'image' && result.models[0]) setModel(result.models[0]);
    } catch (error) { setError(connectionFeedback(error instanceof Error ? error.message : String(error))); }
    finally { setSyncingModels(false); }
  }

  async function syncVoices(cursor?: string) {
    setSyncingVoices(true);
    setVoiceFeedback('');
    try {
      const result = await apiRequest<{ voices: Voice[]; nextCursor: string | null }>(
        `${endpoint}/voice/elevenlabs/voices`, { method: 'POST', body: { url, apiKey, ...(cursor ? { cursor } : {}) }, timeoutMs: 15000 });
      setVoiceOptions(previous => [...new Map([...(cursor ? previous : []), ...result.voices].map(item => [item.id, item])).values()]);
      setVoiceCursor(result.nextCursor);
      if (!cursor && !result.voices.length && !result.nextCursor) setVoiceFeedback(copy('当前账号没有可选音色。', 'This account has no selectable voices.'));
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      setVoiceFeedback(reason === 'elevenlabs_missing_permissions'
        ? copy('当前密钥缺少读取音色的权限。', 'This API key cannot read voices.') : connectionFeedback(reason));
    } finally {
      setSyncingVoices(false);
    }
  }

  async function saveRoute() {
    setSaving(true);
    setError('');
    try {
      const result = await apiRequest<{ channels: Channel[] }>(`${endpoint}/${capability}/route`, {
        method: 'PATCH',
        body: mode === 'stock'
          ? { strategy: 'parallel', enabledProviderIds: enabledSources }
          : { strategy, primaryProviderId: defaultChannel?.id ?? current?.id, fallbackProviderIds: strategy === 'fallback' ? fallbackIds : [] }
      });
      setChannels(result.channels.filter(channel => channel.capability === capability));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function toggleFallback(id: string) {
    setFallbackIds(ids => ids.includes(id) ? ids.filter(candidate => candidate !== id) : [...ids, id]);
  }

  async function search() {
    setSaving(true);
    setError('');
    setResults([]);
    try {
      setSearchFailures([]);
      const result = await apiRequest<{ results: typeof results; failures?: Array<{ providerId: string; message: string }> }>(`${endpoint}/gallery/search?q=${encodeURIComponent(query)}&capability=${encodeURIComponent(capability)}`);
      setResults(result.results);
      setSearchFailures(result.failures ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function toggleSource(id: string) {
    setEnabledSources(currentSources => currentSources.includes(id)
      ? currentSources.filter(sourceId => sourceId !== id)
      : [...currentSources, id]);
  }

  const sourceCount = useMemo(() => enabledSources.filter(id => channels?.some(channel => channel.id === id && channel.credentialAvailable)).length, [channels, enabledSources]);

  return <section className={`ms-settings-creation-workbench${mode === 'stock' ? ' ms-settings-creation-workbench--stock' : ''}`} aria-labelledby={`creation-workbench-${tab}`}>
    <div className="ms-settings-creation-workbench__header">
      <div>

        <h2 className="ms-sr-only" id={`creation-workbench-${tab}`}>{t(`settings.creation.${tab}` as never)}</h2>
        <p>{t(`settings.creation.${tab === 'voice' ? 'voiceDescriptionV2' : `${tab}Description`}` as MessageKey)}</p>
      </div>
      {mode === 'stock' ? <Badge tone="neutral">{t('settings.creation.multiSource')}</Badge> : <Badge tone="neutral">{t('settings.creation.singleActive')}</Badge>}
    </div>

    {error && (!current || mode !== 'generation') ? <p role="alert" className="ms-inline-error">{error}</p> : null}
    {!channels && !error ? <Skeleton /> : null}
    {channels ? <>
      <section className={`ms-settings-current-channel${mode === 'generation' ? ' ms-settings-current-channel--generation' : ''}`} aria-labelledby={`current-channel-${tab}`}>
        <div className="ms-settings-current-channel__heading">
          <div>

            <h3 id={`current-channel-${tab}`}>{mode === 'stock' ? t('settings.creation.currentSources') : t('settings.creation.currentChannel')}</h3>
          </div>
          {mode === 'stock' ? <Badge tone={activeSources.length ? 'success' : 'neutral'}>{activeSources.length ? t('settings.creation.enabledSourceCount').replace('{count}', String(activeSources.length)) : t('settings.creation.noneEnabled')}</Badge> : defaultChannel ? <Badge tone={statusTone(defaultChannel)}>{statusLabel(defaultChannel)}</Badge> : <Badge tone="neutral">{t('settings.creation.statusUnconfigured')}</Badge>}
        </div>
        {mode === 'stock' ? activeSources.length ? <div className="ms-settings-current-channel__value"><strong>{activeSources.map(channel => channel.name).join(' · ')}</strong></div> : <p className="ms-settings-channel-note">{t('settings.creation.noneEnabled')}</p> : defaultChannel ? <div className="ms-settings-current-channel__value"><strong>{defaultChannel.name}{defaultChannel.model ? `-${defaultChannel.model}` : ''}</strong><span>{defaultChannel.defaultVoice?.name ?? (defaultChannel.model || t('settings.creation.modelNotSet'))}</span></div> : <p className="ms-settings-channel-note">{t('settings.creation.noDefaultChannel')}</p>}
        {mode === 'generation' && !defaultChannel ? <div className="ms-settings-empty-route">
          <p className="ms-settings-channel-note">{selectedChannel?.configured ? t('settings.creation.configuredReadyForDefault') : t('settings.creation.configureBeforeDefault')}</p>
          {tab !== 'image' && selectedChannel?.configured ? <Button disabled={!canManage || saving || syncingVoices} onClick={() => void save(true, selectedChannel)}>{t('settings.creation.setSelectedDefault')}</Button> : null}
        </div> : <div className="ms-settings-route-controls">
          <div className="ms-settings-route-strategy">
            <Select label={t('settings.creation.useStrategy')} value={strategy} onChange={event => setStrategy(event.target.value as typeof strategy)} disabled={saving || syncingModels || syncingVoices || testing}>
              {mode === 'stock' ? <option value="parallel">{t('settings.creation.strategyParallel')}</option> : <>
                <option value="single">{t('settings.creation.strategySingle')}</option>
                <option value="fallback">{t('settings.creation.strategyFallback')}</option>
              </>}
            </Select>
          </div>
          <div className="ms-settings-channel-actions">
            {tab !== 'image' && mode === 'generation' && selectedChannel && selectedChannel.id !== defaultChannel?.id && selectedChannel.configured ? <Button disabled={!canManage || saving || syncingVoices} onClick={() => void save(true, selectedChannel)}>{t('settings.creation.setSelectedDefault')}</Button> : null}
            <Button disabled={!canManage || saving || syncingVoices} onClick={() => void saveRoute()}>{t('settings.creation.saveStrategy')}</Button>
          </div>
        </div>}
      </section>

      <div className="ms-settings-creation-config-grid">
      <section className="ms-settings-connected-channels" aria-labelledby={`connected-channels-${tab}`}>
        <div className="ms-settings-connected-channels__heading">
          <div>
            <h3 id={`connected-channels-${tab}`}>{t(mode === 'stock' ? 'settings.creation.sourceCandidates' : 'settings.creation.channelCandidates')}</h3>
            <p>{mode === 'stock' ? t('settings.creation.connectedSourcesDescription') : t('settings.creation.connectedChannelsDescription')}</p>
          </div>
        </div>
        <div className="ms-settings-connected-list">
          {channels.map(channel => <article className={`ms-settings-connected-row${mode === 'generation' && channel.id === selected ? ' is-selected' : ''}`} key={channel.id}>
            {mode === 'stock' ? <div className="ms-settings-source-check">
              <input type="checkbox" aria-label={`${channel.name} ${t('settings.creation.sourceType')}`} checked={enabledSources.includes(channel.id)} onChange={() => toggleSource(channel.id)} disabled={!canManage || !channel.credentialAvailable || saving} />
              <button type="button" className="ms-settings-connected-row__select" onClick={() => choose(channel.id)} disabled={saving}>
                <span className="ms-settings-connected-row__main"><strong>{channel.name}</strong><small>{t('settings.creation.sourceType')}</small></span>
              </button>
            </div> : <button type="button" className="ms-settings-connected-row__select" onClick={() => choose(channel.id)} disabled={saving || syncingModels || syncingVoices || testing}>
              <span className="ms-settings-connected-row__main"><strong>{channel.name}{channel.model ? `-${channel.model}` : ''}</strong><small>{channel.url || t('settings.creation.modelNotSet')}</small></span>
            </button>}
            <span className="ms-settings-connected-row__status"><Badge tone={mode === 'stock' && channel.credentialAvailable ? 'success' : statusTone(channel)}>{statusLabel(channel)}</Badge>{channel.isDefault ? <Badge tone="info">{t('settings.creation.defaultBadge')}</Badge> : mode === 'stock' && channel.isEnabled ? <Badge tone="info">{t('settings.creation.sourceEnabled')}</Badge> : null}</span>
            {mode !== 'stock' && strategy === 'fallback' && !channel.isDefault ? <div className="ms-settings-connected-row__actions"><label className="ms-settings-fallback-check"><input type="checkbox" checked={fallbackIds.includes(channel.id)} onChange={() => toggleFallback(channel.id)} disabled={!channel.credentialAvailable || saving} /><span>{t('settings.creation.fallback')}</span></label></div> : null}
          </article>)}
        </div>
      </section>

      {current && mode === 'generation' ? <fieldset className="ms-settings-channel-editor" aria-busy={saving || syncingModels || syncingVoices || testing}>
        <div className="ms-settings-channel-editor__heading"><div><h3>{t('settings.creation.channelDetails')}</h3><p>{current.name}{current.model ? `-${current.model}` : ''}</p></div><div className="ms-settings-channel-editor__tools"><Badge tone={statusTone(current)}>{statusLabel(current)}</Badge>{hasConnectionChanges || voiceChanged ? <Badge tone="neutral">{t('settings.creation.unsavedDraft')}</Badge> : null}<div className="ms-settings-channel-actions"><Button variant="primary" disabled={!canManage || saving || syncingModels || syncingVoices || testing} onClick={() => void save(false)}>{t('settings.creation.saveChannel')}</Button><Button variant="secondary" disabled={!canManage || !canTest || saving || syncingModels || syncingVoices || testing || !url.trim() || !(apiKey.trim() || current.credentialAvailable)} onClick={() => void testChannel()}>{t(testing ? 'settings.creation.testing' : 'settings.creation.testChannel')}</Button>{!current.isDefault && current.configured ? <Button variant="secondary" disabled={!canManage || saving || syncingModels || syncingVoices || testing} onClick={() => void save(true, current)}>{t('settings.creation.setDefault')}</Button> : null}</div></div></div>
        <ProviderSetupGuide provider={current.id} note={tab === 'image' && current.id === 'minimax'
          ? ['国内账号使用 https://api.minimax.cn/v1。官方文生图模型为 image-01，模型目录测试只检查目录访问。', 'For China-region accounts use https://api.minimax.cn/v1. The documented image model is image-01. This test checks catalog access.']
          : elevenLabsTranscription
            ? ['第一期默认使用 ElevenLabs 语音转写（模型 scribe_v2）。若已在「配音」中保存 ElevenLabs 密钥，可留空直接复用；请确认该密钥开启了 Speech to Text 权限。', 'Phase 1 defaults to ElevenLabs speech-to-text (model scribe_v2). If an ElevenLabs key is already saved under Voiceover, leave this blank to reuse it; ensure Speech to Text permission is enabled.']
          : !canTest ? ['此接入方式暂不支持在线验证，请按官方文档填写。', 'Online verification is not available for this connection. Follow the official guide.'] : undefined} />
        <div className="ms-settings-core-fields">
          <Input label={t('settings.creation.name')} value={name} onChange={event => setName(event.target.value)}  />
          <details className="ms-settings-provider-advanced" open={!defaultAddress || (Boolean(current.url) && current.url !== defaultAddress) ? true : undefined}>
            <summary>{copy('API 地址（高级）', 'API address (advanced)')}</summary>
            <Input label={t('settings.creation.url')} value={url} disabled={syncingVoices || saving} onChange={event => { setUrl(event.target.value); resetVoices(); }} placeholder={defaultAddress || "https://api.example.com/v1"} />
          </details>
          <div className="ms-field"><label htmlFor="creation-api-key" className="ms-field__label">{t('settings.creation.apiKey')}</label><span className="ms-settings-secret-field"><input id="creation-api-key" className="ms-input" type={showKey ? 'text' : 'password'} autoComplete="new-password" value={apiKey} disabled={syncingVoices || saving} onChange={event => { setApiKey(event.target.value); resetVoices(); }} placeholder={t(current.hasSavedKey ? 'settings.creation.keyRetained' : current.credentialAvailable ? 'settings.creation.keyFromEnvironment' : 'settings.creation.keyPlaceholder')} /><button type="button" className="ms-settings-secret-toggle" aria-label={t(showKey ? 'settings.creation.hideKey' : 'settings.creation.showKey')} aria-pressed={showKey} onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></div>
          <div className="ms-settings-model-field"><div className="ms-settings-model-field__row">{modelOptions.length ? <Select label={t('settings.creation.model')} value={customModel ? '__custom__' : model} onChange={event => { setCustomModel(event.target.value === '__custom__'); if (event.target.value !== '__custom__') setModel(event.target.value); }}><option value="">{t('settings.creation.modelPlaceholder')}</option>{modelOptions.map(option => <option key={option} value={option}>{option}</option>)}<option value="__custom__">{t('settings.creation.customModel')}</option></Select> : <Input label={t('settings.creation.model')} value={model} onChange={event => setModel(event.target.value)} placeholder={t('settings.creation.modelPlaceholder')} />}<Button type="button" variant="secondary" size="sm" className="ms-settings-model-sync" disabled={!canManage || !canSync || saving || syncingModels || syncingVoices || testing || !url.trim() || !(apiKey.trim() || current.credentialAvailable)} onClick={() => void syncModels()}><RefreshCw size={15} />{t(syncingModels ? 'settings.creation.syncingModels' : 'settings.creation.syncModels')}</Button></div>{customModel ? <Input label={t('settings.creation.customModel')} value={model} onChange={event => setModel(event.target.value)} /> : null}</div>
          {elevenLabsVoice && <div className="ms-settings-model-field">
            <div className="ms-settings-model-field__row">
              <Select label={copy('默认音色', 'Default voice')} value={voice?.id ?? ''} disabled={!canManage || saving || syncingVoices}
                onChange={event => setDraftVoice(voiceOptions.find(option => option.id === event.target.value)
                  ?? (current.defaultVoice?.id === event.target.value ? current.defaultVoice : null))}>
                <option value="">{copy('自动选择', 'Select automatically')}</option>
                {current.defaultVoice && !voiceOptions.some(option => option.id === current.defaultVoice?.id)
                  && <option value={current.defaultVoice.id}>{current.defaultVoice.name}</option>}
                {voiceOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
              </Select>
              <Button type="button" variant="secondary" size="sm" className="ms-settings-model-sync"
                disabled={!canManage || !canSync || saving || testing || syncingModels || syncingVoices || !(apiKey.trim() || current.credentialAvailable)}
                onClick={() => void syncVoices(voiceCursor ?? undefined)}>
                <RefreshCw size={15} aria-hidden="true" />
                {syncingVoices ? copy('正在加载音色…', 'Loading voices…') : voiceCursor ? copy('加载更多音色', 'Load more voices')
                  : voiceOptions.length ? copy('刷新音色', 'Refresh voices') : copy('加载音色', 'Load voices')}
              </Button>
            </div>
            {voiceFeedback && <p className="ms-settings-channel-note" role="status">{voiceFeedback}</p>}
          </div>}
          {guide?.modelHint ? <p className="ms-settings-channel-note">{copy(...guide.modelHint)}</p> : null}
          <p className="ms-settings-channel-note">{t(tab === 'image' ? 'settings.creation.keyStorageNote' : 'settings.creation.voiceKeyStorageNote')}</p>
        </div>
        <p role="status" aria-live="polite" className={`ms-settings-channel-feedback${error ? ' ms-inline-error' : ' ms-settings-channel-note'}`}>{error || (activeDraftTest?.status === 'failed' ? testMessage : '')}</p>
      </fieldset> : null}

      {current && mode === 'stock' ? <fieldset className="ms-settings-channel-editor ms-settings-source-editor" aria-busy={saving}>
        <div className="ms-settings-channel-editor__heading"><div><h3>{t('settings.creation.channelDetails')}</h3><p>{current.name}</p></div><div className="ms-settings-channel-editor__tools"><Badge tone={statusTone(current)}>{statusLabel(current)}</Badge><Button variant="secondary" disabled={!canManage || saving || testing || !(apiKey.trim() || current.credentialAvailable)} onClick={() => void testChannel()}>{copy('测试来源', 'Test source')}</Button></div></div>
        <ProviderSetupGuide provider={current.id} />
        {current.id !== 'unsplash' ? <div className="ms-settings-core-fields">
          <div className="ms-settings-source-key-row"><label htmlFor="creation-source-api-key" className="ms-field__label">{t('settings.creation.apiKey')}</label><span className="ms-settings-secret-field"><input id="creation-source-api-key" className="ms-input" type={showKey ? 'text' : 'password'} autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder={t(current.hasSavedKey ? 'settings.creation.keyRetained' : 'settings.creation.keyPlaceholder')} /><button type="button" className="ms-settings-secret-toggle" aria-label={t(showKey ? 'settings.creation.hideKey' : 'settings.creation.showKey')} aria-pressed={showKey} onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>
            <Button variant="primary" disabled={!canManage || saving || !apiKey.trim()} onClick={() => void save(false, current)}>{t('settings.creation.saveSourceKey')}</Button>
          </div>
          {error || activeDraftTest?.status === 'failed' ? <p role="alert" className="ms-inline-error">{error || testMessage}</p> : null}
        </div> : null}
      </fieldset> : null}

      </div>

      {mode === 'stock' ? <section className="ms-settings-source-search" aria-labelledby={`source-search-${tab}`}>
        <div><h3 id={`source-search-${tab}`}>{t('settings.creation.trySearch')}</h3><p>{t('settings.creation.trySearchDescription')}</p></div>
        <div className="ms-settings-source-search__controls"><Input label={t('settings.creation.stockQuery')} value={query} onChange={event => setQuery(event.target.value)} /><Button disabled={saving || !query.trim() || sourceCount === 0} onClick={() => void search()}>{t('settings.creation.searchSources')}</Button></div>
        {sourceCount === 0 ? <p className="ms-settings-channel-note">{t('settings.creation.enableSourceFirst')}</p> : null}
        {searchFailures.length ? <ul className="ms-settings-search-failures" aria-label={t('settings.creation.searchFailures')}>{searchFailures.map(failure => <li key={failure.providerId}>{failure.message}</li>)}</ul> : null}
        {results.length ? <div className="ms-settings-source-results">{results.map(result => <div className="ms-settings-source-result" key={`${result.id}:${result.providerId ?? ''}`}><span>{result.title || result.id}{result.providerName ? <small>{result.providerName}</small> : null}</span>{result.sourceUrl && /^https:\/\//.test(result.sourceUrl) ? <a href={result.sourceUrl} target="_blank" rel="noreferrer">{t('settings.creation.viewSource')}</a> : null}</div>)}</div> : null}
        {query.trim() && results.length === 0 && searchFailures.length === 0 && !saving ? <p className="ms-settings-channel-note">{t('settings.creation.noSearchResults')}</p> : null}
      </section> : null}
    </> : null}
  </section>;
}

export type { CreationTab };
