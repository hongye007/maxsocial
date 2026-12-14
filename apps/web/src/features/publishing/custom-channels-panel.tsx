'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Globe, Plus, Send, Sparkles, Trash2, Wrench } from 'lucide-react';
import type {
  CustomChannelDeliveryConfig,
  CustomChannelDeliveryProtocol,
  CustomChannelField,
  CustomChannelFormatSpec,
  CustomChannelPreset
} from '@maxsocial/shared';
import { apiRequest, getCurrentUser, getStoredWorkspaceId } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Badge, Button, EmptyState, Input, Panel, Select, Skeleton } from '../../ui/primitives';

type CustomChannelRecord = {
  id: string;
  workspaceId: string;
  channelId: string | null;
  slug: string;
  name: string;
  description: string | null;
  deliveryProtocol: CustomChannelDeliveryProtocol;
  version: number;
  formatSpec: CustomChannelFormatSpec;
  deliveryConfig: CustomChannelDeliveryConfig;
  secretConfigured: boolean;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
};

type ValidationPreview = {
  valid: boolean;
  issues: Array<{ field: string; code: string; message: string }>;
  rendered: string;
  payload: Record<string, unknown>;
  targetPath?: string;
};

type EditorDraft = {
  id?: string;
  slug: string;
  name: string;
  description: string;
  deliveryProtocol: CustomChannelDeliveryProtocol;
  deliveryConfig: CustomChannelDeliveryConfig;
  formatSpec: CustomChannelFormatSpec;
  secret: string;
};

function protocolLabel(protocol: CustomChannelDeliveryProtocol, zh: boolean): string {
  if (protocol === 'webhook_v1') return zh ? 'Webhook v1 API' : 'Webhook v1 API';
  if (protocol === 'git_markdown') return zh ? 'Git + Markdown' : 'Git + Markdown';
  return zh ? '规范化人工交接' : 'Structured Manual Handoff';
}

export function CustomChannelsPanel({ workspaceId: propWorkspaceId }: { workspaceId?: string }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [workspaceId, setWorkspaceId] = useState(propWorkspaceId ?? '');
  const [presets, setPresets] = useState<CustomChannelPreset[]>([]);
  const [channels, setChannels] = useState<CustomChannelRecord[] | null>(null);
  const [editor, setEditor] = useState<EditorDraft | null>(null);
  const [composeChannel, setComposeChannel] = useState<CustomChannelRecord | null>(null);
  const [composeForm, setComposeForm] = useState<{
    title: string;
    body: string;
    tags: string;
    coverUrl: string;
    customFields: Record<string, string | boolean>;
  }>({ title: '', body: '', tags: '', coverUrl: '', customFields: {} });
  const [preview, setPreview] = useState<ValidationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void apiRequest<CustomChannelPreset[]>('/custom-channel-presets').then(setPresets).catch(() => {});
  }, []);

  useEffect(() => {
    if (propWorkspaceId) {
      setWorkspaceId(propWorkspaceId);
      return;
    }
    let active = true;
    void getCurrentUser().then((profile) => {
      if (!active) return;
      const stored = getStoredWorkspaceId();
      const ws = profile.workspaces.find((w) => w.id === stored)?.id ?? profile.workspaces[0]?.id ?? '';
      setWorkspaceId(ws);
    }).catch((err) => {
      if (active) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { active = false; };
  }, [propWorkspaceId]);

  const loadChannels = useCallback(async (wsId: string) => {
    if (!wsId) return;
    try {
      const list = await apiRequest<CustomChannelRecord[]>(`/workspaces/${wsId}/custom-channels`);
      setChannels(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (workspaceId) void loadChannels(workspaceId);
  }, [workspaceId, loadChannels]);

  function openFromPreset(preset: CustomChannelPreset) {
    setComposeChannel(null);
    setPreview(null);
    setError('');
    setNotice('');
    setEditor({
      slug: preset.template.slug,
      name: preset.template.name,
      description: preset.template.description ?? '',
      deliveryProtocol: preset.template.deliveryProtocol,
      deliveryConfig: { ...preset.template.deliveryConfig },
      formatSpec: JSON.parse(JSON.stringify(preset.template.formatSpec)) as CustomChannelFormatSpec,
      secret: ''
    });
  }

  function openEdit(record: CustomChannelRecord) {
    setComposeChannel(null);
    setPreview(null);
    setError('');
    setNotice('');
    setEditor({
      id: record.id,
      slug: record.slug,
      name: record.name,
      description: record.description ?? '',
      deliveryProtocol: record.deliveryProtocol,
      deliveryConfig: { ...record.deliveryConfig },
      formatSpec: JSON.parse(JSON.stringify(record.formatSpec)) as CustomChannelFormatSpec,
      secret: ''
    });
  }

  function openCompose(record: CustomChannelRecord) {
    setEditor(null);
    setPreview(null);
    setError('');
    setNotice('');
    const defaults: Record<string, string | boolean> = {};
    for (const field of record.formatSpec.customFields) {
      if (field.type === 'boolean') {
        defaults[field.key] = Boolean(field.defaultValue);
      } else if (field.defaultValue !== undefined) {
        defaults[field.key] = String(field.defaultValue);
      } else {
        defaults[field.key] = '';
      }
    }
    setComposeChannel(record);
    setComposeForm({ title: '', body: '', tags: '', coverUrl: '', customFields: defaults });
  }

  async function handleSaveChannel() {
    if (!workspaceId || !editor) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (editor.id) {
        await apiRequest(`/workspaces/${workspaceId}/custom-channels/${editor.id}`, {
          method: 'PATCH',
          body: {
            name: editor.name,
            description: editor.description || null,
            deliveryProtocol: editor.deliveryProtocol,
            deliveryConfig: editor.deliveryConfig,
            formatSpec: editor.formatSpec,
            ...(editor.secret.trim() ? { secret: editor.secret.trim() } : {})
          }
        });
        setNotice(zh ? `已更新渠道「${editor.name}」的规范配置。` : `Updated custom channel "${editor.name}".`);
      } else {
        await apiRequest(`/workspaces/${workspaceId}/custom-channels`, {
          method: 'POST',
          body: {
            slug: editor.slug,
            name: editor.name,
            description: editor.description || undefined,
            deliveryProtocol: editor.deliveryProtocol,
            deliveryConfig: editor.deliveryConfig,
            formatSpec: editor.formatSpec,
            ...(editor.secret.trim() ? { secret: editor.secret.trim() } : {})
          }
        });
        setNotice(zh ? `已创建自定义发布渠道「${editor.name}」。` : `Created custom channel "${editor.name}".`);
      }
      setEditor(null);
      await loadChannels(workspaceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTest(record: CustomChannelRecord) {
    if (!workspaceId) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/workspaces/${workspaceId}/custom-channels/${record.id}/test`,
        { method: 'POST' }
      );
      if (res.ok) setNotice(`${record.name}: ${res.message}`);
      else setError(`${record.name}: ${res.message}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive(record: CustomChannelRecord) {
    if (!workspaceId) return;
    if (!window.confirm(zh ? `确认归档渠道「${record.name}」？历史发布记录将完整保留。` : `Archive channel "${record.name}"?`)) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/workspaces/${workspaceId}/custom-channels/${record.id}`, { method: 'DELETE' });
      await loadChannels(workspaceId);
      setNotice(zh ? `已归档「${record.name}」。` : `Archived "${record.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function buildComposePayload() {
    const tags = composeForm.tags.split(/[,，\s]+/u).map((s) => s.replace(/^#+/, '').trim()).filter(Boolean);
    return {
      title: composeForm.title,
      body: composeForm.body,
      tags,
      coverUrl: composeForm.coverUrl.trim() || undefined,
      mediaUrls: [],
      mediaMode: 'text' as const,
      customFields: composeForm.customFields
    };
  }

  async function handleValidatePreview() {
    if (!workspaceId || !composeChannel) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<ValidationPreview>(
        `/workspaces/${workspaceId}/custom-channels/${composeChannel.id}/validate`,
        { method: 'POST', body: buildComposePayload() }
      );
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishNow() {
    if (!workspaceId || !composeChannel) return;
    if (!window.confirm(zh ? `确认按「${composeChannel.name}」规范执行发布？` : `Confirm publishing to "${composeChannel.name}"?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        status: string;
        releaseUrl?: string | null;
        externalId?: string | null;
        rendered?: string;
        adminUrl?: string | null;
      }>(`/workspaces/${workspaceId}/custom-channels/${composeChannel.id}/publish`, {
        method: 'POST',
        body: {
          ...buildComposePayload(),
          confirmation: 'CONFIRM_CUSTOM_PUBLISH'
        }
      });
      if (res.status === 'published') {
        setNotice(
          zh
            ? `发布成功！${res.releaseUrl ? `链接：${res.releaseUrl}` : ''}`
            : `Published! ${res.releaseUrl ?? ''}`
        );
      } else {
        setNotice(
          zh
            ? `已按规范生成人工交接发布包${res.adminUrl ? `，请打开后台发布：${res.adminUrl}` : ''}。`
            : `Prepared structured manual handoff package.`
        );
      }
      if (res.rendered) {
        setPreview((curr) => curr ? { ...curr, rendered: res.rendered! } : { valid: true, issues: [], rendered: res.rendered!, payload: {} });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function addCustomField() {
    if (!editor) return;
    const nextField: CustomChannelField = {
      key: `field_${editor.formatSpec.customFields.length + 1}`,
      label: zh ? '新字段' : 'New Field',
      type: 'text',
      required: false
    };
    setEditor({
      ...editor,
      formatSpec: {
        ...editor.formatSpec,
        customFields: [...editor.formatSpec.customFields, nextField]
      }
    });
  }

  function updateCustomField(index: number, patch: Partial<CustomChannelField>) {
    if (!editor) return;
    const next = editor.formatSpec.customFields.map((field, idx) => (idx === index ? { ...field, ...patch } : field));
    setEditor({ ...editor, formatSpec: { ...editor.formatSpec, customFields: next } });
  }

  function removeCustomField(index: number) {
    if (!editor) return;
    setEditor({
      ...editor,
      formatSpec: {
        ...editor.formatSpec,
        customFields: editor.formatSpec.customFields.filter((_, idx) => idx !== index)
      }
    });
  }

  return (
    <div className="ms-stack-md">
      <Panel>
        <div style={{ marginBottom: 'var(--ms-space-3)' }}>
          <h3 style={{ margin: 0 }}>{zh ? '自定义发布渠道与格式规范' : 'Custom Publishing Channels & Format Specs'}</h3>
          <p style={{ margin: '4px 0 0', fontSize: 'var(--ms-text-sm)', color: 'var(--ms-text-muted)' }}>
            {zh
              ? '自由添加个人博客、凯文说或其他自建内容站。为每个渠道定义字段规则、正文格式与输出模板，支持 Webhook v1、Git + Markdown 和规范化人工交接。'
              : 'Add personal blogs, KevinSay, or custom CMS targets with structured format specs, custom fields, and output templates via Webhook v1, Git + Markdown, or structured handoff.'}
          </p>
        </div>
        {error ? <p role="alert" className="ms-inline-error">{error}</p> : null}
        {notice ? <p role="status" className="ms-inline-notice">{notice}</p> : null}

        <div className="ms-stack-md">
          <div>
            <p className="ms-field__label" style={{ marginBottom: 'var(--ms-space-2)' }}>
              {zh ? '从预设蓝图一键添加' : 'Quick add from presets'}
            </p>
            <div className="ms-row-actions" style={{ flexWrap: 'wrap', gap: 'var(--ms-space-2)' }}>
              {presets.map((preset) => (
                <Button key={preset.id} size="sm" variant="secondary" disabled={busy} onClick={() => openFromPreset(preset)}>
                  <Plus size={14} aria-hidden="true" />
                  <span>{zh ? preset.name : preset.nameEn}</span>
                </Button>
              ))}
            </div>
          </div>

          {channels === null ? (
            <Skeleton />
          ) : channels.length === 0 ? (
            <EmptyState
              title={zh ? '尚未添加自定义发布渠道' : 'No custom channels yet'}
              description={zh ? '点击上方预设按钮，快速创建「凯文说」或「个人静态博客」渠道。' : 'Use a preset above to create your first custom publishing channel.'}
            />
          ) : (
            <div className="ms-table-wrap">
              <table className="ms-table">
                <thead>
                  <tr>
                    <th>{zh ? '渠道名称' : 'Channel'}</th>
                    <th>{zh ? '投递协议' : 'Protocol'}</th>
                    <th>{zh ? '格式规范' : 'Format Spec'}</th>
                    <th>{zh ? '版本 / 凭据' : 'Version / Secret'}</th>
                    <th>{zh ? '操作' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {channels.map((ch) => (
                    <tr key={ch.id}>
                      <td>
                        <strong>{ch.name}</strong>
                        <div style={{ fontSize: 'var(--ms-text-xs)', color: 'var(--ms-text-muted)' }}>
                          <code>{ch.slug}</code> {ch.description ? `· ${ch.description}` : ''}
                        </div>
                      </td>
                      <td>
                        <Badge tone="info">{protocolLabel(ch.deliveryProtocol, zh)}</Badge>
                      </td>
                      <td>
                        <span style={{ fontSize: 'var(--ms-text-xs)' }}>
                          {ch.formatSpec.contentFormat.toUpperCase()} · {ch.formatSpec.customFields.length} {zh ? '个扩展字段' : 'fields'}
                        </span>
                      </td>
                      <td>
                        <Badge tone="neutral">v{ch.version}</Badge>{' '}
                        {ch.deliveryProtocol !== 'manual_handoff' ? (
                          <Badge tone={ch.secretConfigured ? 'success' : 'warning'}>
                            {ch.secretConfigured ? (zh ? '已配密钥' : 'Secret set') : (zh ? '未配密钥' : 'No secret')}
                          </Badge>
                        ) : null}
                      </td>
                      <td>
                        <div className="ms-row-actions">
                          <Button size="sm" variant="primary" disabled={busy} onClick={() => openCompose(ch)}>
                            <Send size={13} aria-hidden="true" />
                            <span>{zh ? '按规范发布' : 'Publish'}</span>
                          </Button>
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleTest(ch)}>
                            <Globe size={13} aria-hidden="true" />
                            <span>{zh ? '测试' : 'Test'}</span>
                          </Button>
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => openEdit(ch)}>
                            <Wrench size={13} aria-hidden="true" />
                            <span>{zh ? '编辑规范' : 'Edit'}</span>
                          </Button>
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleArchive(ch)}>
                            <Trash2 size={13} aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>

      {editor ? (
        <Panel>
          <div className="ms-row-actions" style={{ justifyContent: 'space-between', marginBottom: 'var(--ms-space-3)' }}>
            <h3 style={{ margin: 0 }}>{editor.id ? (zh ? `编辑渠道规范：${editor.name}` : `Edit Channel: ${editor.name}`) : (zh ? '新建自定义发布渠道' : 'New Custom Channel')}</h3>
            <div className="ms-row-actions">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditor(null)}>
                {zh ? '取消' : 'Cancel'}
              </Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleSaveChannel()}>
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>{zh ? '保存渠道规范' : 'Save channel'}</span>
              </Button>
            </div>
          </div>
          <div className="ms-stack-md">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--ms-space-3)' }}>
              <Input
                label={zh ? '渠道名称' : 'Channel name'}
                value={editor.name}
                onChange={(e) => setEditor({ ...editor, name: e.target.value })}
              />
              <Input
                label={zh ? '唯一标识 (Slug)' : 'Slug'}
                value={editor.slug}
                disabled={Boolean(editor.id)}
                onChange={(e) => setEditor({ ...editor, slug: e.target.value.toLowerCase() })}
              />
              <Select
                label={zh ? '投递协议' : 'Delivery protocol'}
                value={editor.deliveryProtocol}
                onChange={(e) => setEditor({ ...editor, deliveryProtocol: e.target.value as CustomChannelDeliveryProtocol })}
              >
                <option value="webhook_v1">Webhook v1 API（凯文说 / 自建站）</option>
                <option value="git_markdown">Git + Markdown（GitHub 静态博客）</option>
                <option value="manual_handoff">规范化人工交接（通用站点）</option>
              </Select>
              <Select
                label={zh ? '正文格式' : 'Content format'}
                value={editor.formatSpec.contentFormat}
                onChange={(e) => setEditor({
                  ...editor,
                  formatSpec: { ...editor.formatSpec, contentFormat: e.target.value as CustomChannelFormatSpec['contentFormat'] }
                })}
              >
                <option value="markdown">Markdown</option>
                <option value="mdx">MDX</option>
                <option value="html">HTML</option>
                <option value="plain_text">Plain Text</option>
              </Select>
            </div>

            <Input
              label={zh ? '渠道说明' : 'Description'}
              value={editor.description}
              onChange={(e) => setEditor({ ...editor, description: e.target.value })}
            />

            {editor.deliveryProtocol === 'webhook_v1' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--ms-space-3)' }}>
                <Input
                  label="Webhook Endpoint URL"
                  placeholder="https://kevinsay.top/api/maxsocial/publish"
                  value={editor.deliveryConfig.endpointUrl ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, endpointUrl: e.target.value } })}
                />
                <Input
                  label={zh ? 'Bearer Token / HMAC 密钥（加密保存）' : 'Bearer Token / HMAC Secret'}
                  type="password"
                  placeholder={editor.id ? (zh ? '留空保留已保存密钥' : 'Leave blank to keep existing') : ''}
                  value={editor.secret}
                  onChange={(e) => setEditor({ ...editor, secret: e.target.value })}
                />
              </div>
            ) : editor.deliveryProtocol === 'git_markdown' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--ms-space-3)' }}>
                <Input
                  label="GitHub Owner"
                  placeholder="your-username"
                  value={editor.deliveryConfig.repoOwner ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, repoOwner: e.target.value } })}
                />
                <Input
                  label="GitHub Repo"
                  placeholder="my-blog"
                  value={editor.deliveryConfig.repoName ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, repoName: e.target.value } })}
                />
                <Input
                  label={zh ? '分支' : 'Branch'}
                  value={editor.deliveryConfig.branch ?? 'main'}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, branch: e.target.value } })}
                />
                <Input
                  label={zh ? '文件路径模板' : 'File path template'}
                  value={editor.deliveryConfig.pathTemplate ?? 'content/posts/{{yyyy}}-{{mm}}-{{slug}}.md'}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, pathTemplate: e.target.value } })}
                />
                <Input
                  label={zh ? '博客线上前缀（可选）' : 'Site base URL (optional)'}
                  placeholder="https://blog.example.com/posts"
                  value={editor.deliveryConfig.siteBaseUrl ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, siteBaseUrl: e.target.value } })}
                />
                <Input
                  label="GitHub PAT (repo contents:write)"
                  type="password"
                  placeholder={editor.id ? (zh ? '留空保留已保存 Token' : 'Leave blank to keep existing') : ''}
                  value={editor.secret}
                  onChange={(e) => setEditor({ ...editor, secret: e.target.value })}
                />
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 'var(--ms-space-3)' }}>
                <Input
                  label={zh ? '目标后台发布页 URL' : 'Target Admin URL'}
                  placeholder="https://kevinsay.top/admin/new"
                  value={editor.deliveryConfig.adminUrl ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, adminUrl: e.target.value } })}
                />
                <Input
                  label={zh ? '交接操作说明' : 'Handoff instructions'}
                  value={editor.deliveryConfig.handoffInstructions ?? ''}
                  onChange={(e) => setEditor({ ...editor, deliveryConfig: { ...editor.deliveryConfig, handoffInstructions: e.target.value } })}
                />
              </div>
            )}

            <div>
              <div className="ms-row-actions" style={{ justifyContent: 'space-between', marginBottom: 'var(--ms-space-2)' }}>
                <strong>{zh ? '扩展字段规范（Custom Fields）' : 'Custom Field Rules'}</strong>
                <Button size="sm" variant="secondary" onClick={addCustomField}>
                  <Plus size={13} aria-hidden="true" />
                  <span>{zh ? '添加字段' : 'Add field'}</span>
                </Button>
              </div>
              <div className="ms-stack-sm">
                {editor.formatSpec.customFields.map((field, idx) => (
                  <div
                    key={`${field.key}-${idx}`}
                    style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 120px 1fr auto', gap: 'var(--ms-space-2)', alignItems: 'end' }}
                  >
                    <Input label="Key" value={field.key} onChange={(e) => updateCustomField(idx, { key: e.target.value })} />
                    <Input label={zh ? '显示名' : 'Label'} value={field.label} onChange={(e) => updateCustomField(idx, { label: e.target.value })} />
                    <Select
                      label={zh ? '类型' : 'Type'}
                      value={field.type}
                      onChange={(e) => updateCustomField(idx, { type: e.target.value as CustomChannelField['type'] })}
                    >
                      <option value="text">text</option>
                      <option value="textarea">textarea</option>
                      <option value="select">select</option>
                      <option value="boolean">boolean</option>
                      <option value="number">number</option>
                      <option value="url">url</option>
                    </Select>
                    <Input
                      label={field.type === 'select' ? (zh ? '选项（逗号分隔）' : 'Options (csv)') : (zh ? '正则校验（可选）' : 'Regex (optional)')}
                      value={field.type === 'select' ? (field.options ?? []).join(', ') : (field.pattern ?? '')}
                      onChange={(e) => field.type === 'select'
                        ? updateCustomField(idx, { options: e.target.value.split(/[,，]/u).map((s) => s.trim()).filter(Boolean) })
                        : updateCustomField(idx, { pattern: e.target.value || undefined })}
                    />
                    <div className="ms-row-actions">
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 'var(--ms-text-xs)' }}>
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => updateCustomField(idx, { required: e.target.checked })}
                        />
                        {zh ? '必填' : 'Req'}
                      </label>
                      <Button size="sm" variant="secondary" onClick={() => removeCustomField(idx)}>
                        <Trash2 size={13} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <label className="ms-field">
              <span className="ms-field__label">
                {zh ? '输出格式模板（支持 {{title}} / {{body}} / {{date}} / {{tags_json}} / {{fields.<key>}}）' : 'Output template'}
              </span>
              <textarea
                className="ms-input"
                rows={8}
                style={{ fontFamily: 'monospace' }}
                value={editor.formatSpec.outputTemplate}
                onChange={(e) => setEditor({ ...editor, formatSpec: { ...editor.formatSpec, outputTemplate: e.target.value } })}
              />
            </label>
          </div>
        </Panel>
      ) : null}

      {composeChannel ? (
        <Panel>
          <div className="ms-row-actions" style={{ justifyContent: 'space-between', marginBottom: 'var(--ms-space-3)' }}>
            <div>
              <h3 style={{ margin: 0 }}>{zh ? `按规范发布 → ${composeChannel.name}` : `Publish to ${composeChannel.name}`}</h3>
              <p style={{ margin: '2px 0 0', fontSize: 'var(--ms-text-xs)', color: 'var(--ms-text-muted)' }}>
                {protocolLabel(composeChannel.deliveryProtocol, zh)}
              </p>
            </div>
            <div className="ms-row-actions">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setComposeChannel(null)}>
                {zh ? '关闭' : 'Close'}
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleValidatePreview()}>
                <Sparkles size={14} aria-hidden="true" />
                <span>{zh ? '校验并预览输出' : 'Validate & preview'}</span>
              </Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void handlePublishNow()}>
                <Send size={14} aria-hidden="true" />
                <span>{zh ? '确认发布' : 'Confirm publish'}</span>
              </Button>
            </div>
          </div>
          <div className="ms-stack-md">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--ms-space-3)' }}>
              <Input
                label={zh ? '标题' : 'Title'}
                value={composeForm.title}
                onChange={(e) => setComposeForm({ ...composeForm, title: e.target.value })}
              />
              <Input
                label={zh ? '标签（逗号或空格分隔）' : 'Tags'}
                value={composeForm.tags}
                onChange={(e) => setComposeForm({ ...composeForm, tags: e.target.value })}
              />
              <Input
                label={zh ? '封面图 URL（可选）' : 'Cover URL (optional)'}
                value={composeForm.coverUrl}
                onChange={(e) => setComposeForm({ ...composeForm, coverUrl: e.target.value })}
              />
            </div>

            {composeChannel.formatSpec.customFields.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--ms-space-3)' }}>
                {composeChannel.formatSpec.customFields.map((field) => {
                  const val = composeForm.customFields[field.key];
                  if (field.type === 'select' && field.options?.length) {
                    return (
                      <Select
                        key={field.key}
                        label={`${field.label}${field.required ? ' *' : ''}`}
                        value={String(val ?? '')}
                        onChange={(e) => setComposeForm({ ...composeForm, customFields: { ...composeForm.customFields, [field.key]: e.target.value } })}
                      >
                        <option value="">{zh ? '请选择' : 'Select...'}</option>
                        {field.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                      </Select>
                    );
                  }
                  if (field.type === 'boolean') {
                    return (
                      <label key={field.key} style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 22 }}>
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => setComposeForm({ ...composeForm, customFields: { ...composeForm.customFields, [field.key]: e.target.checked } })}
                        />
                        <span>{field.label}</span>
                      </label>
                    );
                  }
                  return (
                    <Input
                      key={field.key}
                      label={`${field.label}${field.required ? ' *' : ''}`}
                      placeholder={field.placeholder}
                      value={String(val ?? '')}
                      onChange={(e) => setComposeForm({ ...composeForm, customFields: { ...composeForm.customFields, [field.key]: e.target.value } })}
                    />
                  );
                })}
              </div>
            ) : null}

            <label className="ms-field">
              <span className="ms-field__label">
                {zh ? `正文 (${composeChannel.formatSpec.contentFormat.toUpperCase()})` : `Body (${composeChannel.formatSpec.contentFormat})`}
              </span>
              <textarea
                className="ms-input"
                rows={8}
                value={composeForm.body}
                onChange={(e) => setComposeForm({ ...composeForm, body: e.target.value })}
              />
            </label>

            {preview ? (
              <div className="ms-stack-sm">
                <div className="ms-row-actions">
                  <Badge tone={preview.valid ? 'success' : 'danger'}>
                    {preview.valid ? (zh ? '格式规范校验通过' : 'Format spec passed') : (zh ? `发现 ${preview.issues.length} 项格式问题` : `${preview.issues.length} validation issues`)}
                  </Badge>
                  {preview.targetPath ? <Badge tone="neutral">{preview.targetPath}</Badge> : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void navigator.clipboard?.writeText(preview.rendered)}
                  >
                    {zh ? '复制渲染结果' : 'Copy rendered output'}
                  </Button>
                </div>
                {preview.issues.length > 0 ? (
                  <ul className="ms-inline-error" style={{ margin: 0, paddingLeft: 18 }}>
                    {preview.issues.map((issue, i) => <li key={i}>{issue.field}: {issue.message}</li>)}
                  </ul>
                ) : null}
                <pre
                  style={{
                    padding: 'var(--ms-space-3)',
                    background: 'var(--ms-surface-subtle)',
                    borderRadius: 'var(--ms-radius-md)',
                    overflowX: 'auto',
                    fontSize: 'var(--ms-text-xs)',
                    whiteSpace: 'pre-wrap'
                  }}
                >
                  {preview.rendered}
                </pre>
              </div>
            ) : null}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
