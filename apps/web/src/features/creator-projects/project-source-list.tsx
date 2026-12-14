'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useI18n } from '../../lib/i18n/i18n-provider';
import type { CreatorContext } from './creator-api';

type Source = CreatorContext['project']['sourceSnapshots'][number];

export function ProjectSourceList({ sources }: { sources: Source[] }) {
  const { locale } = useI18n();
  const zh = locale === 'zh-CN';
  if (!sources.length) return <p className="cw-library-empty">{zh ? '这个项目还没有保存来源。' : 'This project has no saved sources.'}</p>;

  return <ul className="cw-library-list cw-project-source-list">
    {sources.map(({ id, snapshot, inspirationItemId }) => {
      const url = snapshot.url && /^https?:\/\//i.test(snapshot.url) ? snapshot.url : null;
      const ranked = snapshot.githubRank !== undefined;
      return <li className="cw-source-row" key={id}>
        {ranked && <span className="cw-source-rank" aria-label={(zh ? '榜单第 ' : 'Rank ') + snapshot.githubRank}>
          {String(snapshot.githubRank).padStart(2, '0')}
        </span>}
        <div className="cw-source-copy">
          <h3>{snapshot.title}</h3>
          {snapshot.content && <p>{snapshot.content}</p>}
          <div className="cw-project-source-actions">
            {inspirationItemId && <Link className="cw-project-source-link" href={'/discovery?' + new URLSearchParams({ inspirationId: inspirationItemId })}>
              {zh ? '查看原灵感' : 'View original inspiration'}
            </Link>}
            {url && <a className="cw-project-source-link" href={url} target="_blank" rel="noreferrer"
              aria-label={(ranked ? (zh ? '打开仓库 ' : 'Open repository ') : (zh ? '打开原文 ' : 'Open source ')) + snapshot.title}>
              {ranked ? (zh ? '打开仓库' : 'Open repository') : (zh ? '打开原文' : 'Open source')}{' '}
              <ArrowUpRight aria-hidden="true"/>
            </a>}
          </div>
        </div>
      </li>;
    })}
  </ul>;
}
