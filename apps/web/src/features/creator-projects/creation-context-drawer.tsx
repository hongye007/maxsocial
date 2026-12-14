'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { InspirationItemRecord } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Drawer, Input } from '../../ui/primitives';
import type { Brief } from './creator-api';
import { useCreatorCopy } from './creator-copy';

export function CreativeBriefFields({ brief, onChange }: { brief: Brief; onChange: (brief: Brief) => void }) {
  const { locale } = useI18n();
  const ui = useCreatorCopy();
  const tr = (cn: string, en: string) => locale === 'zh-CN' ? cn : en;
  return <>
    <div className="cw-brief-core">
      <Input label={ui('创作主题')} name="topic" value={brief.topic}
        maxLength={200} onChange={event => onChange({ ...brief, topic: event.target.value })} />
      {([
        ['objective', '创作目标'], ['audience', '目标受众'], ['coreArgument', '核心观点'], ['angle', '内容角度']
      ] as const).map(([key, label]) => <label className="ms-field" key={key}>
        <span className="ms-field__label">{ui(label)}</span>
        <textarea className="ms-input cw-brief-field-note" rows={2} name={key} maxLength={4000} value={brief[key]}
          onChange={event => onChange({ ...brief, [key]: event.target.value })} />
      </label>)}
    </div>
    <details className="cw-brief-advanced">
      <summary>{tr('执行细节', 'Execution details')}</summary>
      <Input label={tr('成功标准', 'Success signal')} name="successSignal" value={brief.successSignal ?? ''}
        onChange={event => onChange({ ...brief, successSignal: event.target.value })} />
      {([
        ['outline', '内容结构', 'Outline'], ['constraints', '制作约束', 'Constraints'],
        ['resourceNeeds', '生产资源', 'Resources'], ['openQuestions', '待确认事项', 'Open questions']
      ] as const).map(([key, cn, en]) => <label className="ms-field" key={key}>
        <span className="ms-field__label">{tr(cn, en)}</span>
        <textarea className="ms-textarea" value={(brief[key] ?? []).join('\n')}
          onChange={event => onChange({ ...brief, [key]: event.target.value.split('\n') })} />
      </label>)}
      <Input label={tr('表现形式', 'Format')} value={brief.format} readOnly={Boolean(brief.creationPreset)}
        onChange={event => onChange({ ...brief, format: event.target.value })} />
      <Input label={tr('内容语言', 'Content language')} value={brief.language}
        onChange={event => onChange({ ...brief, language: event.target.value })} />
    </details>
  </>;
}

type ContextDrawerProps =
  | { kind: 'inspiration'; sources: InspirationItemRecord[]; selected: string[]; onApply: (selected: string[]) => void; onClose: () => void }
  | { kind: 'brief'; brief: Brief; onApply: (brief: Brief) => void; onClose: () => void };

export function CreationContextDrawer(props: ContextDrawerProps) {
  const { locale } = useI18n();
  const tr = (cn: string, en: string) => locale === 'zh-CN' ? cn : en;
  const form = useRef<HTMLFormElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(props.kind === 'inspiration' ? props.selected : []);
  const [brief, setBrief] = useState(props.kind === 'brief' ? props.brief : null);
  const search = query.trim().toLocaleLowerCase(locale);
  const results = props.kind === 'inspiration' ? props.sources.filter(source =>
    [source.title, source.platform, source.sourceUrl, ...source.tags].filter(Boolean).join(' ').toLocaleLowerCase(locale).includes(search)) : [];

  useEffect(() => { form.current?.querySelector('input')?.focus(); }, []);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (props.kind === 'inspiration') props.onApply(selected);
    else if (brief) props.onApply(brief);
  }

  return <Drawer isOpen onClose={props.onClose} className="cw-project-source-drawer cw-intake-drawer"
    title={props.kind === 'inspiration' ? tr('关联灵感', 'Link inspiration') : tr('编辑创作简报', 'Edit creative brief')}>
    <form className="cw-intake-form" onSubmit={apply} ref={form}>
      {props.kind === 'inspiration' && <div className="cw-intake-search">
        <Input type="search" label={tr('搜索灵感', 'Search inspiration')} value={query}
          onChange={event => setQuery(event.target.value)} />
      </div>}
      <div className="cw-intake-content">
        {props.kind === 'brief' && brief && <CreativeBriefFields brief={brief} onChange={setBrief} />}
        {props.kind === 'inspiration' && (results.length ? <ul className="cw-intake-inspirations">
          {results.map(source => <li key={source.id}>
            <label className="cw-intake-inspiration">
              <input type="checkbox" checked={selected.includes(source.id)}
                onChange={event => setSelected(value => event.target.checked ? [...value, source.id] : value.filter(id => id !== source.id))} />
              <span>
                <strong>{source.title}</strong>
                {(source.platform || source.sourceUrl) && <small>{source.platform || source.sourceUrl}</small>}
              </span>
            </label>
          </li>)}
        </ul> : <p className="cw-intake-empty">{props.sources.length ?
          tr('没有匹配的灵感。', 'No matching inspiration.') : tr('还没有已保存的灵感。', 'No saved inspiration yet.')}</p>)}
      </div>
      <footer className="cw-intake-footer">
        {props.kind === 'inspiration' && <span role="status">{tr(`已选 ${selected.length} 条`, `${selected.length} selected`)}</span>}
        <Button size="sm" variant="ghost" onClick={props.onClose}>{tr('取消', 'Cancel')}</Button>
        <Button size="sm" variant="primary" type="submit">
          {props.kind === 'inspiration' ? tr('应用选择', 'Apply selection') : tr('应用简报', 'Apply brief')}
        </Button>
      </footer>
    </form>
  </Drawer>;
}
