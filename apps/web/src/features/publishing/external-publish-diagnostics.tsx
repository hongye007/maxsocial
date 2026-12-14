import type { ExternalPublishDiagnostic } from '@maxsocial/shared';
import { getRuntimeLocale, t } from '../../lib/i18n';
import { Badge } from '../../ui/primitives';

function formatValue(value: number, diagnostic: ExternalPublishDiagnostic) {
  const size = diagnostic.field === 'size';
  const mib = value / 1024 ** 2;
  const nearLimit = diagnostic.max !== undefined && value > diagnostic.max && (value - diagnostic.max) / 1024 ** 2 < 0.005;
  const inBytes = size && (mib < 0.01 || nearLimit);
  const display = new Intl.NumberFormat(getRuntimeLocale(), { maximumFractionDigits: 2 }).format(size && !inBytes ? mib : value);
  const unit = size
    ? inBytes ? t('publishing.diagnostics.unit.fileBytes') : 'MiB'
    : t(`publishing.diagnostics.unit.${diagnostic.unit}`);
  return `${display} ${unit}`;
}

function getFix(item: ExternalPublishDiagnostic, limit: string, metadataError: boolean) {
  if (item.state === 'pending') return t(metadataError ? 'publishing.diagnostics.metadataError' : 'publishing.diagnostics.reading');
  if (item.state === 'ok') return '';
  if (item.field === 'ratio') return t('publishing.diagnostics.fix.ratio').replace('{limit}', limit);
  if (item.field === 'duration' && item.min !== undefined && typeof item.actual === 'number' && item.actual < item.min) {
    return t('publishing.diagnostics.fix.extend').replace('{limit}', formatValue(item.min, item));
  }
  if (item.max === undefined) return '';
  const key = item.field === 'duration'
    ? item.scope === 'workspace' ? 'trimWorkspace' : 'trim'
    : item.field;
  return t(`publishing.diagnostics.fix.${key}`).replace('{limit}', formatValue(item.max, item));
}

export function PublishDiagnostics({ items, metadataError }: { items: ExternalPublishDiagnostic[]; metadataError: boolean }) {
  if (!items.length) return null;
  return (
    <section className="ms-external-publishing__diagnostics" aria-labelledby="publish-diagnostics">
      <h3 id="publish-diagnostics">{t('publishing.diagnostics.heading')}</h3>
      <ul>
        {items.map((item) => {
          const limit = item.unit === 'ratio'
            ? item.ratioHint && item.ratioHint !== 'any' ? t(`publishing.diagnostics.ratio.${item.ratioHint}`) : ''
            : [
                item.min !== undefined ? `≥ ${formatValue(item.min, item)}` : '',
                item.max !== undefined ? `≤ ${formatValue(item.max, item)}` : ''
              ].filter(Boolean).join(' · ');
          const actual = typeof item.actual === 'number' ? formatValue(item.actual, item) : item.actual;
          const fix = getFix(item, limit, metadataError);
          return (
            <li key={item.field} data-field={item.field} data-state={item.state}>
              <div className="ms-external-publishing__heading">
                <strong>{t(`publishing.diagnostics.field.${item.field}`)}</strong>
                <Badge tone={item.state === 'blocked' ? 'danger' : item.state === 'warning' ? 'warning' : item.state === 'ok' ? 'success' : 'neutral'}>
                  {t(`publishing.diagnostics.state.${item.state}`)}
                </Badge>
              </div>
              <span className="ms-external-publishing__hint">
                {[actual, limit, limit ? t(`publishing.diagnostics.scope.${item.scope}`) : ''].filter(Boolean).join(' · ')}
              </span>
              {fix ? <p>{fix}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
