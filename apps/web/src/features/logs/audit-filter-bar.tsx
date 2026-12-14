'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, Search, X } from 'lucide-react';
import type { AuditHistoryOptions } from '@maxsocial/shared';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, Input, Select } from '../../ui/primitives';
import { auditActionLabels, auditEntityLabels } from './audit-labels';
import { auditDateRange, auditTimePresets, hasAuditFilters, type AuditFilters, type AuditTimePreset } from './audit-filters';

export function AuditFilterBar({ filters, options, optionsFailed, onChange, onRetry }: {
  filters: AuditFilters; options?: AuditHistoryOptions; optionsFailed: boolean;
  onChange: (value: AuditFilters) => void; onRetry: () => void;
}) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState(filters.search);
  const [preset, setPreset] = useState<AuditTimePreset>('all');
  const [dates, setDates] = useState({ from: filters.from, to: filters.to });
  const [rangeError, setRangeError] = useState(false);

  useEffect(() => {
    if (search.trim() === filters.search) return;
    const timer = window.setTimeout(() => {
      const value = search.trim();
      onChange({ ...filters, page: 1, search: value });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search, filters, onChange, t]);

  function select(key: 'action' | 'actorId' | 'entityType', value: string) {
    onChange({ ...filters, page: 1, [key]: value });
  }
  function changePreset(value: AuditTimePreset) {
    setPreset(value); setRangeError(false);
    if (value === 'custom') {
      setDates(filters.from || filters.to ? { from: filters.from, to: filters.to } : auditDateRange('7d'));
    } else {
      const range = auditDateRange(value);
      setDates(range); onChange({ ...filters, ...range, page: 1 });
    }
  }
  const actors = options?.actors.map(actor => ({ value: actor.id ?? '__system__', label: actor.id ? actor.name ?? t('settings.audit.formerActor') : t('settings.audit.systemActor') }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const actions = options?.actions.map(action => ({ value: action, label: auditActionLabels[action] ? t(auditActionLabels[action]) : action }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const entities = options?.entityTypes.map(value => ({ value, label: auditEntityLabels[value] ? t(auditEntityLabels[value]) : value }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  return <div className="ms-filter-toolbar" role="search" aria-label={t('settings.audit.filters')}>
    <div className="ms-filter-toolbar__fields">
      <label className="ms-filter-toolbar__search">
        <Search aria-hidden="true" />
        <input type="search" aria-label={t('settings.audit.keyword')} placeholder={t('settings.audit.keywordHint')}
          maxLength={120} value={search} onChange={event => setSearch(event.target.value)} />
      </label>
      <Select name="audit-action" label={t('settings.audit.actionType')} value={filters.action} disabled={!options} onChange={event => select('action', event.target.value)}>
        <option value="">{t('settings.audit.allActions')}</option>{actions?.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </Select>
      <Select name="audit-actor" label={t('settings.audit.actor')} value={filters.actorId} disabled={!options} onChange={event => select('actorId', event.target.value)}>
        <option value="">{t('settings.audit.allActors')}</option>{actors?.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </Select>
      <Select name="audit-entity" label={t('settings.audit.entityType')} value={filters.entityType} disabled={!options} onChange={event => select('entityType', event.target.value)}>
        <option value="">{t('settings.audit.allEntities')}</option>{entities?.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </Select>
    </div>
    <div className="ms-filter-toolbar__secondary">
      <div className="ms-filter-toolbar__time"><CalendarDays aria-hidden="true" />
        <Select name="audit-period" label={t('settings.audit.period')} value={preset} onChange={event => changePreset(event.target.value as AuditTimePreset)}>
          {auditTimePresets.map(value => <option key={value} value={value}>{t(`settings.audit.period.${value}`)}</option>)}
        </Select>
      </div>
      {filters.from || filters.to ? <span className="ms-filter-toolbar__range-hint">{filters.from || '…'} — {filters.to || '…'}</span> : <span className="ms-filter-toolbar__range-hint">{t('settings.audit.instantHint')}</span>}
      {(hasAuditFilters(filters) || search || preset !== 'all') ? <Button size="sm" variant="ghost" onClick={() => {
        setSearch(''); setPreset('all'); setDates({ from: '', to: '' }); setRangeError(false);
        onChange({ page: 1, search: '', action: '', actorId: '', entityType: '', from: '', to: '' });
      }}><X aria-hidden="true" />{t('settings.audit.reset')}</Button> : null}
    </div>
    {preset === 'custom' ? <form className="ms-filter-toolbar__dates" onSubmit={event => {
      event.preventDefault();
      const invalid = Boolean(dates.from && dates.to && dates.to < dates.from);
      setRangeError(invalid);
      if (!invalid) onChange({ ...filters, ...dates, page: 1 });
    }}>
      <Input name="audit-from" label={t('settings.audit.from')} type="date" value={dates.from} max={dates.to || undefined}
        onChange={event => { setRangeError(false); setDates({ ...dates, from: event.target.value }); }} />
      <span aria-hidden="true">—</span>
      <Input name="audit-to" label={t('settings.audit.to')} type="date" value={dates.to} min={dates.from || undefined}
        onChange={event => { setRangeError(false); setDates({ ...dates, to: event.target.value }); }} />
      <Button type="submit" size="sm" disabled={!dates.from && !dates.to}>{t('settings.audit.applyDates')}</Button>
      {rangeError ? <p role="alert" className="ms-inline-error">{t('settings.audit.invalidRange')}</p> : null}
    </form> : null}
    {optionsFailed ? <div className="cw-settings-inline-error" role="alert"><span>{t('settings.audit.optionsFailed')}</span><Button size="sm" onClick={onRetry}>{t('common.refresh')}</Button></div> : null}
  </div>;
}
