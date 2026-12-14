import { useState } from 'react';
import { AssetFilterBar } from './asset-filter-bar';
import { assetMatches } from './asset-filters';
import { narrationCombinations, narrationPatterns, type NarrationPattern } from '@maxsocial/shared';

const groups = [
  ['hooks', '开场', 'Hooks'],
  ['bodies', '展开', 'Body'],
  ['endings', '收尾', 'Endings'],
  ['combinations', '组合示例', 'Combinations'],
] as const;

export function NarrationLibrary({ zh, compact = false }: { zh: boolean; compact?: boolean }) {
  const [group, setGroup] = useState<typeof groups[number][0]>('hooks');
  const [feedback, setFeedback] = useState('');
  const [query, setQuery] = useState('');
  const locale = zh ? 0 : 1;
  const patterns =
    group === 'combinations'
      ? []
      : narrationPatterns[group].filter((item) => assetMatches('builtin', JSON.stringify(item), 'all', query));
  const combinations = narrationCombinations.filter((item) => assetMatches('builtin', JSON.stringify(item), 'all', query));
  const count = group === 'combinations' ? combinations.length : patterns.length;
  const names = new Map<string, NarrationPattern['title']>(
    Object.values(narrationPatterns)
      .flat()
      .map((pattern) => [pattern.id, pattern.title])
  );

  async function copy(pattern: NarrationPattern) {
    try {
      await navigator.clipboard.writeText([pattern.title[locale], pattern.method[locale], pattern.example[locale]].join('\n'));
      setFeedback(zh ? '已复制 ' + pattern.title[0] : 'Copied ' + pattern.title[1]);
    } catch {
      setFeedback(zh ? '复制未完成，可以手动选中文字。' : 'Copy failed. You can select the text manually.');
    }
  }

  return (
    <section className={compact ? 'cw-narration-embedded' : undefined} aria-label={zh ? '口播结构参考' : 'Narration structures'}>
      <AssetFilterBar
        query={query}
        onQuery={setQuery}
        placeholder={zh ? '搜索口播方法或示例' : 'Search narration methods or examples'}
        segments={{
          label: zh ? '口播阶段' : 'Narration stage',
          value: group,
          options: groups.map(([value, cn, en]) => ({ value, label: zh ? cn : en })),
          onChange: (value) => {
            setGroup(value as typeof group);
            setFeedback('');
          },
        }}
        count={count}
        hasFilters={Boolean(query) || group !== 'hooks'}
        onReset={() => {
          setQuery('');
          setGroup('hooks');
        }}
      />

      {compact ? (
        <ul className="cw-narration-list">
          {group === 'combinations'
            ? combinations.map((combination) => (
                <li key={combination.hook} className="cw-narration-item">
                  <div className="cw-narration-item__head">
                    <strong>{combination.title[locale]}</strong>
                  </div>
                  <p className="cw-narration-item__method">
                    {[combination.hook, combination.body, combination.ending].map((id) => names.get(id)?.[locale]).join(' → ')}
                  </p>
                </li>
              ))
            : patterns.map((pattern) => (
                <li key={pattern.id} className="cw-narration-item">
                  <div className="cw-narration-item__head">
                    <strong>{pattern.title[locale]}</strong>
                    <button className="cw-asset-control" type="button" onClick={() => void copy(pattern)}>
                      {zh ? '复制' : 'Copy'}
                    </button>
                  </div>
                  <p className="cw-narration-item__method">{pattern.method[locale]}</p>
                  <p className="cw-narration-item__example">“{pattern.example[locale]}”</p>
                </li>
              ))}
        </ul>
      ) : (
        <div className="cw-skill-grid">
          {group === 'combinations'
            ? combinations.map((combination) => (
                <article className="cw-skill-card" key={combination.hook}>
                  <header>
                    <h2>{combination.title[locale]}</h2>
                  </header>
                  <p>{[combination.hook, combination.body, combination.ending].map((id) => names.get(id)?.[locale]).join(' → ')}</p>
                </article>
              ))
            : patterns.map((pattern) => (
                <article className="cw-skill-card" key={pattern.id}>
                  <header>
                    <h2>{pattern.title[locale]}</h2>
                  </header>
                  <p>{pattern.method[locale]}</p>
                  <p>“{pattern.example[locale]}”</p>
                  <div>
                    <button className="cw-asset-control" type="button" onClick={() => void copy(pattern)}>
                      {zh ? '复制' : 'Copy'}
                    </button>
                  </div>
                </article>
              ))}
        </div>
      )}

      {!count && (
        <p className="cw-empty">
          {zh ? '没有匹配的口播方法，试试其他关键词。' : 'No matching narration methods. Try another keyword.'}
        </p>
      )}
      {feedback && (
        <p role="status" className="cw-asset-count">
          {feedback}
        </p>
      )}
    </section>
  );
}
