'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Globe, Loader2, RefreshCw, Search, XCircle } from 'lucide-react';
import { apiRequest } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, Input, Select, Skeleton } from '../../ui/primitives';

type SearchProviderId = 'qianfang';
type SearchDepth = 'basic' | 'advanced';

interface SearchSettingsResponse {
  enabled: boolean;
  provider: SearchProviderId;
  baseUrl: string;
  configured: boolean;
  hasWorkspaceKey: boolean;
  hasEnvKey: boolean;
  keySource: 'workspace' | 'env_default' | 'none';
  apiKeyPreview: string;
  depth: SearchDepth;
  extractTopN: number;
  updatedAt: string | null;
}

interface TestSearchResponse {
  ok: boolean;
  latencyMs?: number;
  count?: number;
  providersUsed?: string[];
  remainingBalanceCents?: number | null;
  sampleTitle?: string | null;
  sampleMarkdownChars?: number;
  error?: string;
}

export function SearchSettings({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const tr = (cn: string, en: string) => (zh ? cn : en);

  const endpoint = `/workspaces/${workspaceId}/search-settings`;
  const [data, setData] = useState<SearchSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [enabled, setEnabled] = useState(true);
  const [provider, setProvider] = useState<SearchProviderId>('qianfang');
  const [baseUrl, setBaseUrl] = useState('https://qianfang.infranic.cn');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [depth, setDepth] = useState<SearchDepth>('advanced');
  const [extractTopN, setExtractTopN] = useState(3);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestSearchResponse | null>(null);

  function syncDraft(next: SearchSettingsResponse) {
    setEnabled(next.enabled);
    setProvider(next.provider);
    setBaseUrl(next.baseUrl || 'https://qianfang.infranic.cn');
    setDepth(next.depth);
    setExtractTopN(next.extractTopN);
    setApiKeyDraft('');
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void apiRequest<SearchSettingsResponse>(endpoint)
      .then((res) => {
        if (!active) return;
        setData(res);
        syncDraft(res);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : tr('读取搜索配置失败。', 'Failed to load search settings.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);

  async function handleSave(clearApiKey = false) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await apiRequest<SearchSettingsResponse>(endpoint, {
        method: 'PATCH',
        body: {
          enabled,
          provider,
          baseUrl: baseUrl.trim(),
          ...(clearApiKey ? { clearApiKey: true } : apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
          depth,
          extractTopN
        }
      });
      setData(saved);
      syncDraft(saved);
      setNotice(clearApiKey ? tr('已清除工作区自定义 Key。', 'Workspace API key cleared.') : tr('搜索配置已保存。', 'Search settings saved.'));
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : tr('保存失败。', 'Failed to save settings.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await apiRequest<TestSearchResponse>(`${endpoint}/test`, {
        method: 'POST',
        body: {
          baseUrl: baseUrl.trim() || undefined,
          ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
          query: 'OpenAI'
        }
      });
      setTestResult(res);
    } catch (caught: unknown) {
      setTestResult({
        ok: false,
        error: caught instanceof Error ? caught.message : tr('测试请求失败。', 'Test request failed.')
      });
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return (
      <div className="ms-settings-section-stack">
        <Skeleton style={{ height: '10rem' }} />
      </div>
    );
  }

  return (
    <div className="ms-settings-section-stack">
      <section className="ms-section" style={{ display: 'grid', gap: 'var(--space-4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <Globe size={18} aria-hidden="true" />
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>{tr('全网深度搜索与正文抽取', 'Web Search & Content Extraction')}</h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {data?.configured ? (
              <Badge tone="success">
                {data.keySource === 'workspace'
                  ? tr('已配置（工作区密钥）', 'Configured (Workspace Key)')
                  : tr('已启用默认千方配置', 'Default Qianfang Active')}
              </Badge>
            ) : (
              <Badge tone="warning">{tr('未配置密钥', 'Not configured')}</Badge>
            )}
          </div>
        </div>

        <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', lineHeight: 1.6 }}>
          {tr(
            '用于热点追热、新工具调研和事实核验。一次调用完成多引擎聚合搜索 + Top N 网页 Markdown 正文抽取，默认使用千方数据（qianfang.infranic.cn）。',
            'Powers breaking-news research and fact verification with multi-engine search + concurrent Markdown extraction. Defaults to Qianfang Data (qianfang.infranic.cn).'
          )}
        </p>

        {error ? <p className="ms-inline-error" role="alert">{error}</p> : null}
        {notice ? <p style={{ margin: 0, color: 'var(--color-success)', fontSize: 'var(--text-sm)' }}>{notice}</p> : null}

        <div style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: '40rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)' }}>
            <div>
              <strong style={{ display: 'block', fontSize: 'var(--text-sm)' }}>{tr('启用深度搜抓', 'Enable deep web research')}</strong>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                {tr('关闭后将仅使用免费公开新闻标题与维基百科兜底。', 'When disabled, falls back to public news headlines and Wikipedia only.')}
              </span>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              disabled={!canManage || saving}
              onChange={(e) => setEnabled(e.target.checked)}
            />
          </label>

          <Select
            label={tr('搜索服务商', 'Search provider')}
            value={provider}
            disabled={!canManage || saving}
            onChange={(e) => setProvider(e.target.value as SearchProviderId)}
          >
            <option value="qianfang">{tr('千方数据（默认 · AI 深度搜抓 /v1/research）', 'Qianfang Data (Default · /v1/research)')}</option>
          </Select>

          <Input
            label={tr('接口地址（Base URL）', 'Base URL')}
            type="url"
            value={baseUrl}
            disabled={!canManage || saving}
            placeholder="https://qianfang.infranic.cn"
            onChange={(e) => setBaseUrl(e.target.value)}
          />

          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <Input
                label={
                  data?.apiKeyPreview
                    ? `${tr('千方数据 API Key（X-API-Key）', 'Qianfang API Key (X-API-Key)')} · ${tr('当前生效：', 'Active: ')}${data.apiKeyPreview}`
                    : tr('千方数据 API Key（X-API-Key）', 'Qianfang API Key (X-API-Key)')
                }
                type={showKey ? 'text' : 'password'}
                value={apiKeyDraft}
                disabled={!canManage || saving}
                placeholder={
                  data?.hasWorkspaceKey
                    ? tr('留空则保持当前工作区密钥不变，输入新密钥可覆盖', 'Leave blank to keep current key, or paste a new key')
                    : data?.hasEnvKey
                      ? tr('当前已使用平台默认千方密钥；如需替换为自己的密钥请在此填写', 'Using default Qianfang key; paste your own key to override')
                      : 'qf_...'
                }
                onChange={(e) => setApiKeyDraft(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={showKey ? tr('隐藏密钥', 'Hide key') : tr('显示密钥', 'Show key')}
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </Button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-3)' }}>
            <Select
              label={tr('搜索深度', 'Search depth')}
              value={depth}
              disabled={!canManage || saving}
              onChange={(e) => setDepth(e.target.value as SearchDepth)}
            >
              <option value="advanced">{tr('advanced（深度多引擎聚合 · 推荐追热）', 'advanced (Multi-engine · best for breaking news)')}</option>
              <option value="basic">{tr('basic（快速检索 · 约 3-5 秒）', 'basic (Fast · ~3-5s)')}</option>
            </Select>

            <Select
              label={tr('并发抽取正文篇数（Top N）', 'Pages to extract (Top N)')}
              value={String(extractTopN)}
              disabled={!canManage || saving}
              onChange={(e) => setExtractTopN(Number(e.target.value))}
            >
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">{tr('3（推荐）', '3 (Recommended)')}</option>
              <option value="4">4</option>
              <option value="5">5</option>
            </Select>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
            <Button type="button" variant="primary" disabled={!canManage || saving} onClick={() => void handleSave(false)}>
              {saving ? <Loader2 size={14} className="ms-spin" aria-hidden="true" /> : null}
              {tr('保存搜索配置', 'Save search settings')}
            </Button>
            <Button type="button" variant="secondary" disabled={!canManage || testing} onClick={() => void handleTest()}>
              {testing ? <Loader2 size={14} className="ms-spin" aria-hidden="true" /> : <Search size={14} aria-hidden="true" />}
              {tr('测试搜抓连通性', 'Test connection')}
            </Button>
            {data?.hasWorkspaceKey ? (
              <Button type="button" variant="ghost" disabled={!canManage || saving} onClick={() => void handleSave(true)}>
                <RefreshCw size={14} aria-hidden="true" />
                {data.hasEnvKey ? tr('恢复默认密钥', 'Revert to default key') : tr('清除密钥', 'Clear key')}
              </Button>
            ) : null}
          </div>

          {testResult ? (
            <div
              style={{
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                background: 'var(--color-surface)',
                display: 'grid',
                gap: 'var(--space-1)',
                fontSize: 'var(--text-xs)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontWeight: 600 }}>
                {testResult.ok ? (
                  <CheckCircle2 size={15} style={{ color: 'var(--color-success)' }} />
                ) : (
                  <XCircle size={15} style={{ color: 'var(--color-danger)' }} />
                )}
                <span>
                  {testResult.ok
                    ? tr(`连通成功（耗时 ${testResult.latencyMs ?? 0}ms，命中 ${testResult.count ?? 0} 条）`, `Connected (${testResult.latencyMs ?? 0}ms, ${testResult.count ?? 0} results)`)
                    : tr(`测试失败：${testResult.error ?? '未知错误'}`, `Failed: ${testResult.error ?? 'Unknown error'}`)}
                </span>
              </div>
              {testResult.ok ? (
                <div style={{ color: 'var(--color-text-muted)', display: 'grid', gap: '2px' }}>
                  {testResult.providersUsed?.length ? (
                    <span>{tr('聚合引擎：', 'Providers: ')}{testResult.providersUsed.join(' / ')}</span>
                  ) : null}
                  {typeof testResult.remainingBalanceCents === 'number' ? (
                    <span>{tr('账户余额：', 'Balance: ')}¥{(testResult.remainingBalanceCents / 100).toFixed(2)}</span>
                  ) : null}
                  {testResult.sampleTitle ? (
                    <span>
                      {tr('示例命中：', 'Sample: ')}{testResult.sampleTitle}
                      {testResult.sampleMarkdownChars ? ` (${testResult.sampleMarkdownChars} chars)` : ''}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
