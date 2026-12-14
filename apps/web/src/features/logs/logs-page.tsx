'use client';

import { auditActionLabels } from './audit-labels';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AuditHistoryOptions } from '@maxsocial/shared';
import { AuditFilterBar } from './audit-filter-bar';
import { auditQuery, emptyAuditFilters } from './audit-filters';
import { getAuditHistoryOptions, listAuditHistory } from '../../lib/api/client';
import { useI18n } from '../../lib/i18n/i18n-provider';
import { Button, EmptyState, Skeleton } from '../../ui/primitives';

const initialFilters = emptyAuditFilters;

export function LogsPage({ workspaceId }: { workspaceId: string }) {
  const { locale, t } = useI18n();
  const [filters, setFilters] = useState(initialFilters);
  const [result, setResult] = useState<Awaited<ReturnType<typeof listAuditHistory>>>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [options, setOptions] = useState<AuditHistoryOptions>();
  const [optionsFailed, setOptionsFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setOptionsFailed(false);
    void getAuditHistoryOptions(workspaceId).then(value => { if (active) setOptions(value); })
      .catch(() => { if (active) setOptionsFailed(true); });
    return () => { active = false; };
  }, [workspaceId, attempt]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    const query = auditQuery(filters);
    if (filters.search) {
      query.searchActions = Object.keys(auditActionLabels).filter(key => t(auditActionLabels[key]).toLocaleLowerCase(locale).includes(filters.search.toLocaleLowerCase(locale)));
    }
    void listAuditHistory(workspaceId, query)
      .then((value) => { if (active) setResult(value); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [workspaceId, filters, attempt, t, locale]);

  const pages = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 20)));
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section className="cw-settings-audit" aria-labelledby="settings-audit-heading">
      <div className="cw-audit-header">
        <div>
          <h2 id="settings-audit-heading">{t('settings.audit.events')}{result && !loading && !failed ? <span>{result.total} {t('settings.audit.total')}</span> : null}</h2>
        </div>
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
          <RefreshCw aria-hidden="true" />
          {t('common.refresh')}
        </Button>
      </div>
      <AuditFilterBar filters={filters} options={options} optionsFailed={optionsFailed} onChange={setFilters} onRetry={() => setAttempt(value => value + 1)} />
      {loading ? <Skeleton /> : null}
      {failed ? <div className="cw-settings-inline-error" role="alert"><p className="ms-inline-error">{t('logs.error.loadFailed')}</p><Button onClick={() => setAttempt(value => value + 1)}>{t('common.refresh')}</Button></div> : null}
      {!failed && !loading && result ? (
        result.events.length ? (
          <div className="ms-table-shell cw-audit-table"><table className="ms-data-table">
            <thead><tr><th scope="col">{t('settings.audit.events')}</th><th scope="col">{t('settings.audit.actor')}</th><th scope="col">{t('settings.audit.time')}</th></tr></thead>
            <tbody>{result.events.map(event => <tr key={event.id}>
              <td><details className="cw-audit-event"><summary><ShieldCheck aria-hidden="true" /><span>{auditActionLabels[event.action] ? t(auditActionLabels[event.action]) : event.action}</span></summary>
                <dl><div><dt>{t('settings.audit.actionType')}</dt><dd><code>{event.action}</code></dd></div><div><dt>{t('settings.audit.target')}</dt><dd>{event.entityType}{event.entityId ? <code>{event.entityId}</code> : null}</dd></div>
                  <div><dt>{t('settings.audit.id')}</dt><dd><code>{event.id}</code></dd></div></dl>
              </details></td>
              <td>{event.actor?.name ?? t('settings.audit.systemActor')}</td>
              <td><time dateTime={event.createdAt}>{dateFormat.format(new Date(event.createdAt))}</time></td>
            </tr>)}</tbody>
          </table></div>
        ) : <EmptyState title={t('logs.empty.filteredTitle')} description={t('logs.empty.filteredDescription')} />
      ) : null}
      {!failed && !loading && pages > 1 ? (
        <div className="cw-audit-pagination">
          <Button variant="secondary" size="sm" disabled={filters.page === 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}><ArrowLeft aria-hidden="true" />{t('settings.audit.previous')}</Button>
          <span>{filters.page} / {pages}</span>
          <Button variant="secondary" size="sm" disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>{t('settings.audit.next')}<ArrowRight aria-hidden="true" /></Button>
        </div>
      ) : null}
    </section>
  );
}
