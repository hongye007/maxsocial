'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { addInspirationSource, type InspirationItemRecord } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Drawer, Input } from '../../ui/primitives';

export type TrendingSource = {
  title: string;
  url: string;
  description: string;
  origin: string;
  save: (title?: string) => Promise<{ inspirationItem: InspirationItemRecord }>;
  createWork: () => void;
};

export function TrendingSourceDrawer({ mode, source, items, onClose, onSaved }: {
  mode: 'view' | 'save';
  source: TrendingSource;
  items: InspirationItemRecord[];
  onClose: () => void;
  onSaved: (item: InspirationItemRecord) => void;
}) {
  const { locale } = useI18n();
  const text = (cn: string, en: string) => locale === 'zh-CN' ? cn : en;
  const available = items.filter(item => !item.archivedAt);
  const [selectedDestination, setDestination] = useState<'existing' | 'new'>(() => available.length ? 'existing' : 'new');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(() => available.length === 1 ? available[0].id : '');
  const [name, setName] = useState(() => source.title.trim().slice(0, 200));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const search = query.trim().toLocaleLowerCase();
  const matching = available.filter(item => item.title.toLocaleLowerCase().includes(search));
  const destination = available.length ? selectedDestination : 'new';
  const existing = destination === 'existing' ? matching.find(item => item.id === target) : undefined;
  const canSave = destination === 'existing' ? Boolean(existing) : Boolean(name.trim());

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !canSave) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      const item = existing
        ? await addInspirationSource(existing, { url: source.url, title: source.title.slice(0, 200) })
        : (await source.save(name.trim())).inspirationItem;
      if (item.archivedAt) {
        setError(text('这条来源已在归档灵感中。请恢复该灵感，或选择一条已有灵感。', 'This source is archived. Restore its inspiration or choose an existing one.'));
        return;
      }
      onSaved(item);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text('收藏失败', 'Could not save'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const sourceSummary = (
    <div className="cw-discovery-source">
      <div className="cw-discovery-source-meta">
        <span>{source.origin}</span>
        <a href={source.url} target="_blank" rel="noreferrer">
          {text('查看原文', 'Open original')} <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
      <strong>{source.title}</strong>
    </div>
  );

  return <Drawer className={mode === 'save' ? 'cw-discovery-drawer cw-discovery-drawer--capture' : 'cw-discovery-drawer'}
    isOpen onClose={() => { if (!pending.current) onClose(); }}
    title={mode === 'save' ? text('收藏到灵感', 'Save to inspiration') : text('热榜详情', 'Trending details')}>
    {mode === 'view' ? <>
      {sourceSummary}
      <p className="cw-discovery-description">{source.description}</p>
      <Button onClick={() => { onClose(); source.createWork(); }} variant="primary">{text('创建作品', 'Create project')}</Button>
    </> : <form className="cw-discovery-capture" onSubmit={event => void save(event)}>
      <div className="cw-discovery-capture-body">
        {sourceSummary}
        <fieldset disabled={saving} className="cw-discovery-destination">
          <legend>{text('收藏位置', 'Save to')}</legend>
          {available.length > 0 ? (
            <div className="ms-segmented-control cw-discovery-destination-switch" role="group" aria-label={text('选择收藏方式', 'Choose how to save')}>
              <button type="button" aria-pressed={destination === 'existing'} onClick={() => { setDestination('existing'); setError(''); }}>
                {text('已有灵感', 'Existing inspiration')}
              </button>
              <button type="button" aria-pressed={destination === 'new'} onClick={() => { setDestination('new'); setError(''); }}>
                {text('新建灵感', 'New inspiration')}
              </button>
            </div>
          ) : null}
          {destination === 'existing' ? <>
            {available.length > 5 || query ? (
              <Input type="search" label={text('搜索灵感', 'Search inspirations')} value={query}
                onChange={event => { setQuery(event.target.value); setError(''); }}
                onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
            ) : null}
            {matching.length > 0 ? (
              <div className="cw-discovery-targets">
                {matching.map(item => <label key={item.id}>
                  <input type="radio" name="inspiration-target" checked={target === item.id}
                    onChange={() => { setTarget(item.id); setError(''); }} />
                  <span>{item.title}</span>
                </label>)}
              </div>
            ) : (
              <div className="cw-discovery-target-empty" role="status">
                <p>{text('未找到匹配的灵感。', 'No matching inspirations.')}</p>
                <Button size="sm" variant="ghost" onClick={() => setQuery('')}>{text('清除搜索', 'Clear search')}</Button>
              </div>
            )}
          </> : (
            <Input label={text('灵感名称', 'Inspiration name')} maxLength={200} value={name}
              onChange={event => { setName(event.target.value); setError(''); }} required />
          )}
        </fieldset>
      </div>
      <div className="cw-discovery-capture-footer">
        {error && <p className="ms-inline-error" role="alert">{error}</p>}
        <div className="cw-discovery-capture-actions">
          <Button disabled={saving} onClick={onClose} variant="ghost">{text('取消', 'Cancel')}</Button>
          <Button disabled={!canSave} isLoading={saving} type="submit" variant="primary">
            {destination === 'existing' ? text('添加到灵感', 'Add to inspiration') : text('新建并收藏', 'Create and save')}
          </Button>
        </div>
      </div>
    </form>}
  </Drawer>;
}
