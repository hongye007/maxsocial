'use client';

import Link from 'next/link';
import { LayoutTemplate, Plus } from 'lucide-react';
import {
  builtinFilmThemes,
  narrationCombinations,
  narrationDensities,
  narrationDensityLabels,
  narrationToneLabels,
  narrationTones,
  soundMoodCatalog,
  type CreationTemplateInput,
  type CreationTemplateRecord,
  type NarrationDensity,
  type NarrationTone,
} from '@maxsocial/shared';
import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Drawer, Input, Select } from '../../ui/primitives';

const emptyDraft = (): CreationTemplateInput => ({
  slug: '',
  name: '',
  summary: '',
  format: 'video',
  source: { kind: 'none', url: '', period: 'weekly', pickTop: 5 },
  direction: {
    genre: '宣传 / 种草',
    narrationCombination: narrationCombinations[0]?.title[0] ?? '',
    narrationDensity: 'full',
    narrationTone: 'conversational',
    audience: '',
    angle: '',
    instructions: '',
  },
  production: {
    styleId: builtinFilmThemes[0]?.id ?? 'paper-studio',
    renderEngine: 'html-player',
    aspect: '9:16',
    mode: 'open',
    bgmId: soundMoodCatalog[0]?.id ?? 'upbeat-product',
    platforms: ['youtube', 'tiktok'],
  },
});

function slugifyName(name: string) {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || `template-${Date.now().toString(36).slice(-5)}`;
}

export function CreationTemplateLibrary({ workspaceId }: { workspaceId: string }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  const [templates, setTemplates] = useState<CreationTemplateRecord[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ isNew: boolean; draft: CreationTemplateInput; origin?: 'starter' | 'workspace' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  async function load() {
    setError('');
    try {
      const items = await apiRequest<CreationTemplateRecord[]>(`/workspaces/${workspaceId}/creation-templates`);
      setTemplates(items);
    } catch (caught) {
      setError((caught as Error).message);
      setTemplates([]);
    }
  }

  useEffect(() => {
    void load();
  }, [workspaceId]);

  const themeName = (styleId?: string) => {
    if (!styleId) return zh ? '按题材自动选样式' : 'Auto style';
    const theme = builtinFilmThemes.find((item) => item.id === styleId);
    return theme ? theme.name : styleId;
  };

  const bgmName = (bgmId?: string) => {
    if (!bgmId) return zh ? '无配乐' : 'No BGM';
    const bed = soundMoodCatalog.find((item) => item.id === bgmId);
    return bed ? (zh ? bed.name[0] : bed.name[1]) : bgmId;
  };

  const sourceLabel = (source: CreationTemplateInput['source']) => {
    if (source.kind === 'github_trending') return zh ? `自动拉取 GitHub ${source.period === 'daily' ? '日榜' : '周榜'} Top ${source.pickTop ?? 5}` : `Auto GitHub Trending Top ${source.pickTop ?? 5}`;
    if (source.kind === 'url') return source.url ? `${zh ? '固定网址' : 'URL'} · ${source.url}` : (zh ? '新建时输入产品/网页链接' : 'Provide webpage URL');
    return zh ? '新建时输入主题或素材' : 'Topic or uploaded material';
  };

  async function handleSave() {
    if (!editing) return;
    setSaving(true);
    setFormError('');
    try {
      const payload: CreationTemplateInput = {
        ...editing.draft,
        slug: editing.isNew ? (editing.draft.slug.trim() || slugifyName(editing.draft.name)) : editing.draft.slug,
        source: {
          kind: editing.draft.source.kind,
          ...(editing.draft.source.kind === 'url' && editing.draft.source.url?.trim() ? { url: editing.draft.source.url.trim() } : {}),
          ...(editing.draft.source.kind === 'github_trending' ? {
            url: `https://github.com/trending?since=${editing.draft.source.period ?? 'weekly'}`,
            period: editing.draft.source.period ?? 'weekly',
            pickTop: editing.draft.source.pickTop ?? 5,
          } : {}),
        },
      };
      if (editing.isNew) {
        await apiRequest(`/workspaces/${workspaceId}/creation-templates`, { method: 'POST', body: payload });
      } else {
        await apiRequest(`/workspaces/${workspaceId}/creation-templates/${encodeURIComponent(payload.slug)}`, { method: 'PATCH', body: payload });
      }
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(slug: string) {
    setSaving(true);
    setFormError('');
    try {
      await apiRequest(`/workspaces/${workspaceId}/creation-templates/${encodeURIComponent(slug)}`, { method: 'DELETE' });
      setEditing(null);
      await load();
    } catch (caught) {
      setFormError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!templates) return <p role="status">{zh ? '正在加载创作模板…' : 'Loading creation templates…'}</p>;
  if (error) return <p role="alert">{zh ? '无法加载创作模板：' : 'Could not load templates: '}{error}</p>;

  const q = query.trim().toLocaleLowerCase();
  const visible = templates.filter((item) => {
    if (!q) return true;
    return [item.name, item.slug, item.summary, item.direction.genre, item.direction.audience, themeName(item.production.styleId)]
      .join(' ')
      .toLocaleLowerCase()
      .includes(q);
  });

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
        <p className="cw-asset-count" style={{ margin: 0 }}>
          {zh
            ? `共 ${visible.length} 套创作模板 · 将取材、编导结构、样式与声音打包复用，新建作品直接套用`
            : `${visible.length} creation templates · Bundle source, direction, style and sound into reusable workflows`}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <input
            type="search"
            className="ms-input"
            aria-label={zh ? '搜索创作模板' : 'Search templates'}
            placeholder={zh ? '搜索模板名称、体裁或样式' : 'Search templates'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={{ width: '220px' }}
          />
          <Button
            size="sm"
            onClick={() => {
              setFormError('');
              setEditing({ isNew: true, draft: emptyDraft() });
            }}
          >
            <Plus size={15} aria-hidden="true" />
            {zh ? '新建模板' : 'New template'}
          </Button>
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="cw-empty">{zh ? '没有匹配的创作模板。' : 'No matching templates.'}</p>
      ) : (
        <div className="cw-skill-grid">
          {visible.map((item) => (
            <article className="cw-skill-card" key={item.slug}>
              <header>
                <span className="cw-skill-icon">
                  <LayoutTemplate size={20} aria-hidden="true" />
                </span>
                <div>
                  <h2>{item.name}</h2>
                  <code>
                    {item.direction.targetSeconds ? `${item.direction.targetSeconds}s` : (zh ? '自适应时长' : 'Auto duration')} · {item.production.aspect} · {themeName(item.production.styleId)}
                  </code>
                </div>
              </header>
              <p>{item.summary}</p>
              <p className="cw-skill-card__hint">
                {sourceLabel(item.source)} · {zh ? narrationDensityLabels[item.direction.narrationDensity].zh : narrationDensityLabels[item.direction.narrationDensity].en} · {bgmName(item.production.bgmId)}
              </p>
              <div className="cw-skill-card__footer">
                <div className="cw-asset-tags">
                  <Link className="cw-asset-control" href={`/projects?new=1&creationTemplate=${encodeURIComponent(item.slug)}`}>
                    {zh ? '用此模板新建' : 'Use template'}
                  </Link>
                </div>
                <button
                  type="button"
                  className="cw-asset-control"
                  onClick={() => {
                    setFormError('');
                    setEditing({
                      isNew: false,
                      origin: item.origin,
                      draft: {
                        slug: item.slug,
                        name: item.name,
                        summary: item.summary,
                        format: item.format,
                        source: { ...item.source },
                        direction: { ...item.direction },
                        production: { ...item.production },
                      },
                    });
                  }}
                >
                  {zh ? '编辑' : 'Edit'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Drawer
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing?.isNew ? (zh ? '新建创作模板' : 'New Creation Template') : (zh ? '编辑创作模板' : 'Edit Creation Template')}
        description={editing && !editing.isNew ? editing.draft.slug : (zh ? '纯配置驱动，无需改代码即可沉淀固定栏目流程' : 'Declarative workflow configuration')}
        className="cw-skill-drawer"
      >
        {editing && (
          <div className="cw-skill-drawer__content" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {formError && <p className="ms-inline-error" role="alert">{formError}</p>}

            <Input
              label={zh ? '模板名称' : 'Template name'}
              value={editing.draft.name}
              placeholder={zh ? '例如：每周 AI 工具速报' : 'e.g. Weekly AI Tools Roundup'}
              onChange={(event) => setEditing((cur) => cur ? { ...cur, draft: { ...cur.draft, name: event.target.value } } : cur)}
            />

            {editing.isNew && (
              <Input
                label={zh ? '模板标识（可选，留空自动生成）' : 'Slug (optional)'}
                value={editing.draft.slug}
                placeholder="weekly-ai-tools"
                onChange={(event) => setEditing((cur) => cur ? { ...cur, draft: { ...cur.draft, slug: event.target.value } } : cur)}
              />
            )}

            <Input
              label={zh ? '一句话简介' : 'Summary'}
              value={editing.draft.summary}
              placeholder={zh ? '说明这个模板适合什么栏目与出片效果' : 'What this template produces'}
              onChange={(event) => setEditing((cur) => cur ? { ...cur, draft: { ...cur.draft, summary: event.target.value } } : cur)}
            />

            <Select
              label={zh ? '取材方式' : 'Source'}
              value={editing.draft.source.kind}
              onChange={(event) => setEditing((cur) => cur ? {
                ...cur,
                draft: { ...cur.draft, source: { ...cur.draft.source, kind: event.target.value as CreationTemplateInput['source']['kind'] } },
              } : cur)}
            >
              <option value="none">{zh ? '新建时输入主题或上传素材' : 'Manual topic / uploads'}</option>
              <option value="url">{zh ? '网页调研（官网或指定链接）' : 'Website research (URL)'}</option>
              <option value="github_trending">{zh ? '自动拉取 GitHub Trending 榜单' : 'Auto-fetch GitHub Trending'}</option>
            </Select>

            {editing.draft.source.kind === 'url' && (
              <Input
                label={zh ? '默认取材网址（留空则新建时填写）' : 'Default URL (optional)'}
                value={editing.draft.source.url ?? ''}
                placeholder="https://example.com"
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, source: { ...cur.draft.source, url: event.target.value } },
                } : cur)}
              />
            )}

            {editing.draft.source.kind === 'github_trending' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <Select
                  label={zh ? '榜单周期' : 'Period'}
                  value={editing.draft.source.period ?? 'weekly'}
                  onChange={(event) => setEditing((cur) => cur ? {
                    ...cur,
                    draft: { ...cur.draft, source: { ...cur.draft.source, period: event.target.value as 'daily' | 'weekly' } },
                  } : cur)}
                >
                  <option value="weekly">{zh ? '周榜 (weekly)' : 'Weekly'}</option>
                  <option value="daily">{zh ? '日榜 (daily)' : 'Daily'}</option>
                </Select>
                <Input
                  label={zh ? '选取条数' : 'Top N'}
                  type="number"
                  min={1}
                  max={10}
                  value={String(editing.draft.source.pickTop ?? 5)}
                  onChange={(event) => setEditing((cur) => cur ? {
                    ...cur,
                    draft: { ...cur.draft, source: { ...cur.draft.source, pickTop: Number(event.target.value) || 5 } },
                  } : cur)}
                />
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <Select
                label={zh ? '口播密度' : 'Narration density'}
                value={editing.draft.direction.narrationDensity}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, direction: { ...cur.draft.direction, narrationDensity: event.target.value as NarrationDensity } },
                } : cur)}
              >
                {narrationDensities.map((density) => (
                  <option key={density} value={density}>
                    {zh ? narrationDensityLabels[density].zh : narrationDensityLabels[density].en}
                  </option>
                ))}
              </Select>
              <Select
                label={zh ? '表达口吻' : 'Narration tone'}
                value={editing.draft.direction.narrationTone}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, direction: { ...cur.draft.direction, narrationTone: event.target.value as NarrationTone } },
                } : cur)}
              >
                {narrationTones.map((tone) => (
                  <option key={tone} value={tone}>
                    {zh ? narrationToneLabels[tone].zh : narrationToneLabels[tone].en}
                  </option>
                ))}
              </Select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <Select
                label={zh ? '编导结构' : 'Direction structure'}
                value={editing.draft.direction.narrationCombination ?? ''}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, direction: { ...cur.draft.direction, narrationCombination: event.target.value } },
                } : cur)}
              >
                {narrationCombinations.map((combo) => (
                  <option key={combo.title[0]} value={combo.title[0]}>
                    {zh ? combo.title[0] : combo.title[1]}
                  </option>
                ))}
              </Select>
              <Input
                label={zh ? '目标时长（秒，留空不限）' : 'Target seconds (optional)'}
                type="number"
                min={10}
                max={300}
                placeholder={zh ? '不限（按内容自然决定）' : 'Auto'}
                value={editing.draft.direction.targetSeconds ? String(editing.draft.direction.targetSeconds) : ''}
                onChange={(event) => {
                  const raw = event.target.value.trim();
                  const parsed = raw ? Number(raw) : undefined;
                  setEditing((cur) => cur ? {
                    ...cur,
                    draft: { ...cur.draft, direction: { ...cur.draft.direction, targetSeconds: parsed && Number.isFinite(parsed) ? parsed : undefined } },
                  } : cur);
                }}
              />
            </div>

            <Input
              label={zh ? '目标受众' : 'Target audience'}
              value={editing.draft.direction.audience}
              placeholder={zh ? '例如：开发者与效率工具爱好者' : 'Target audience'}
              onChange={(event) => setEditing((cur) => cur ? {
                ...cur,
                draft: { ...cur.draft, direction: { ...cur.draft.direction, audience: event.target.value } },
              } : cur)}
            />

            <label className="ms-field">
              <span className="ms-field-label">{zh ? '编导与口播规则（自然语言）' : 'Direction instructions'}</span>
              <textarea
                className="ms-input"
                rows={3}
                value={editing.draft.direction.instructions}
                placeholder={zh ? '例如：每条只讲一个最直观的用途，不读参数清单，结尾落到行动入口。' : 'Editorial rules'}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, direction: { ...cur.draft.direction, instructions: event.target.value } },
                } : cur)}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <Select
                label={zh ? '视频样式' : 'Video style'}
                value={editing.draft.production.styleId ?? ''}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, production: { ...cur.draft.production, styleId: event.target.value || undefined } },
                } : cur)}
              >
                {builtinFilmThemes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.name}
                  </option>
                ))}
              </Select>
              <Select
                label={zh ? '默认画幅' : 'Aspect ratio'}
                value={editing.draft.production.aspect}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, production: { ...cur.draft.production, aspect: event.target.value as '9:16' | '16:9' | '4:5' } },
                } : cur)}
              >
                <option value="9:16">9:16 竖屏</option>
                <option value="16:9">16:9 横屏</option>
                <option value="4:5">4:5 信息流</option>
              </Select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <Select
                label={zh ? '制作模式' : 'Production mode'}
                value={editing.draft.production.mode}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, production: { ...cur.draft.production, mode: event.target.value as 'constrained' | 'open' } },
                } : cur)}
              >
                <option value="constrained">{zh ? '受限模式（复用标准组件更稳）' : 'Constrained (consistent)'}</option>
                <option value="open">{zh ? '开放模式（允许临时设计镜头）' : 'Open (bespoke scenes)'}</option>
              </Select>
              <Select
                label={zh ? '默认配乐' : 'Default BGM'}
                value={editing.draft.production.bgmId ?? ''}
                onChange={(event) => setEditing((cur) => cur ? {
                  ...cur,
                  draft: { ...cur.draft, production: { ...cur.draft.production, bgmId: event.target.value || undefined } },
                } : cur)}
              >
                <option value="">{zh ? '无配乐' : 'No BGM'}</option>
                {soundMoodCatalog.map((bed) => (
                  <option key={bed.id} value={bed.id}>
                    {zh ? bed.name[0] : bed.name[1]}
                  </option>
                ))}
              </Select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
              <div>
                {!editing.isNew && (
                  <Button variant="secondary" size="sm" disabled={saving} onClick={() => void handleDelete(editing.draft.slug)}>
                    {zh ? '删除模板' : 'Delete'}
                  </Button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <Button variant="secondary" size="sm" disabled={saving} onClick={() => setEditing(null)}>
                  {zh ? '取消' : 'Cancel'}
                </Button>
                <Button
                  size="sm"
                  disabled={saving || !editing.draft.name.trim() || !editing.draft.summary.trim() || !editing.draft.direction.audience.trim()}
                  onClick={() => void handleSave()}
                >
                  {saving ? (zh ? '保存中…' : 'Saving…') : (zh ? '保存模板' : 'Save template')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}
