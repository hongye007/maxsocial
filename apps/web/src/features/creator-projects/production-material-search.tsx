'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '../../ui/primitives';

export const materialSearchPrefix = '[production-material-search] ';

export type Candidate = { title: string; url: string; license?: string };
type SearchPage = {
  title: string;
  index?: number;
  imageinfo?: Array<{ descriptionurl?: string; mime?: string; extmetadata?: { LicenseShortName?: { value?: string } } }>;
};

export function ProductionMaterialSearch({ query, zh, onContinue, disabled, savedResults, onResults }: {
  query: string;
  zh: boolean;
  onContinue?: () => void;
  disabled: boolean;
  savedResults?: Candidate[];
  onResults?: (candidates: Candidate[]) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (savedResults) return;
    const controller = new AbortController();
    const endpoint = new URL('https://commons.wikimedia.org/w/api.php');
    endpoint.search = new URLSearchParams({
      action: 'query', generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '6',
      prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiextmetadatafilter: 'LicenseShortName',
      format: 'json', formatversion: '2', origin: '*'
    }).toString();

    void fetch(endpoint, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]), credentials: 'omit' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Material search failed');
        const data = await response.json() as { error?: unknown; query?: { pages?: SearchPage[] } };
        if (data.error) throw new Error('Material search failed');
        return (data.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((page) => {
          const info = page.imageinfo?.[0];
          if (!info?.mime?.startsWith('image/') || !info.descriptionurl?.startsWith('https://commons.wikimedia.org/')) return [];
          return [{
            title: page.title.replace(/^File:/, ''),
            url: info.descriptionurl,
            license: info.extmetadata?.LicenseShortName?.value
          }];
        });
      })
      .then((results) => { if (!controller.signal.aborted) setCandidates(results); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt, query, savedResults]);

  const publishResults = useEffectEvent((results: Candidate[]) => onResults?.(results));
  useEffect(() => {
    if (!savedResults && candidates !== null) publishResults(candidates);
  }, [candidates, savedResults]);
  const results = savedResults ?? candidates;

  return (
    <section className="cw-material-search" aria-label={zh ? '素材搜索结果' : 'Material search results'}>
      <p>{zh ? '维基共享资源' : 'Wikimedia Commons'} · {query}</p>
      {error && !savedResults ? (
        <div className="ms-row-actions">
          <span role="status">{zh ? '暂时无法访问素材库。' : 'The material library is temporarily unavailable.'}</span>
          <Button size="sm" onClick={() => { setError(false); setAttempt((value) => value + 1); }}>{zh ? '重试搜索' : 'Retry search'}</Button>
        </div>
      ) : results === null ? <p role="status">{zh ? '正在搜索公开素材…' : 'Searching public materials…'}</p>
        : results.length ? (
          <ul>
            {results.map(({ title, url, license }) => (
              <li key={url}><a href={url} target="_blank" rel="noreferrer">{title}</a>
                <small>{license ?? (zh ? '许可见来源页' : 'See source for license')}</small></li>
            ))}
          </ul>
        ) : <p>{zh ? '没有搜到匹配素材。' : 'No matching materials found.'}</p>}
      {results?.length ? <p>{zh ? '请到来源页核对内容和许可，再选入制作。' : 'Check the content and license on the source page before using it.'}</p> : null}
      {onContinue && <Button size="sm" variant="primary" disabled={disabled} onClick={onContinue}>
        {zh ? '打开制作配置' : 'Open production setup'}
      </Button>}
    </section>
  );
}
