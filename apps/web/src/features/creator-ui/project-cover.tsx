'use client';

import { useEffect, useRef, useState } from 'react';
import { getApiBaseUrl, getStoredAuthToken, type AssetRecord, type ContentProjectRecord } from '../../lib/api/client';
import { homeStageLabels, homeStageOrder, type ProjectStage } from './home-attention';


/** Tones are semantic slots; actual colors live in design tokens (creator.css). */
export const COVER_TONES = ['moss', 'amber', 'sky', 'rose', 'violet', 'teal'] as const;
export type CoverTone = (typeof COVER_TONES)[number];

const MAX_COVER_BYTES = 6 * 1024 * 1024;
const COVER_ROLE_PRIORITY = ['cover', 'poster', 'thumbnail', 'keyframe', 'storyboard', 'image'];

export function coverToneFor(seed: string): CoverTone {  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  return COVER_TONES[Math.abs(hash) % COVER_TONES.length]!;
}

/** Auto-generated titles end with a timestamp ("动作复刻作品 · 12-03 15:19"); the poster shows the subject only. */
export function posterTitle(title: string) {
  const subject = title.replace(/\s*[·•|-]\s*\d{1,2}-\d{1,2}(?:\s+\d{1,2}:\d{2})?\s*$/u, '').trim();
  return subject || title;
}

export function projectHasCover(project: ContentProjectRecord) {
  return pickCoverAsset(project.assets ?? []) !== null;
}

/** Picks a lightweight still image from the project to use as its cover. Videos are never downloaded here. */
export function pickCoverAsset(assets: AssetRecord[]): AssetRecord | null {
  const images = assets.filter(asset =>
    asset.contentType.startsWith('image/')
    && asset.byteSize > 0
    && asset.byteSize <= MAX_COVER_BYTES
    && asset.reviewStatus !== 'rejected'
  );
  if (!images.length) return null;
  const rank = (asset: AssetRecord) => {
    const role = `${asset.role} ${asset.kind}`.toLowerCase();
    const index = COVER_ROLE_PRIORITY.findIndex(key => role.includes(key));
    return index === -1 ? COVER_ROLE_PRIORITY.length : index;
  };
  return [...images].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

const MAX_COVER_CACHE_ENTRIES = 48;
const coverUrlCache = new Map<string, string>();
const coverInFlight = new Map<string, Promise<string | null>>();

function getCachedCoverUrl(key: string): string | undefined {
  const hit = coverUrlCache.get(key);
  if (hit) {
    // Refresh LRU order
    coverUrlCache.delete(key);
    coverUrlCache.set(key, hit);
  }
  return hit;
}

function setCachedCoverUrl(key: string, objectUrl: string) {
  if (coverUrlCache.size >= MAX_COVER_CACHE_ENTRIES) {
    const oldestKey = coverUrlCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = coverUrlCache.get(oldestKey);
      coverUrlCache.delete(oldestKey);
      if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    }
  }
  coverUrlCache.set(key, objectUrl);
}

function fetchCoverObjectUrl(cacheKey: string, workspaceId: string, projectId: string, assetId: string): Promise<string | null> {
  const existing = coverInFlight.get(cacheKey);
  if (existing) return existing;
  const token = getStoredAuthToken();
  const promise = fetch(`${getApiBaseUrl()}/workspaces/${workspaceId}/content-projects/${projectId}/assets/${assetId}/content`, {
    headers: token ? { authorization: `Bearer ${token}` } : {}
  })
    .then(response => (response.ok ? response.blob() : null))
    .then(blob => {
      if (!blob) return null;
      const objectUrl = URL.createObjectURL(blob);
      setCachedCoverUrl(cacheKey, objectUrl);
      return objectUrl;
    })
    .catch(() => null)
    .finally(() => {
      coverInFlight.delete(cacheKey);
    });
  coverInFlight.set(cacheKey, promise);
  return promise;
}

function useProjectCoverUrl(workspaceId: string, projectId: string, asset: AssetRecord | null) {
  const cacheKey = asset ? `${workspaceId}:${projectId}:${asset.id}` : '';
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState(() => (cacheKey ? getCachedCoverUrl(cacheKey) ?? '' : ''));

  useEffect(() => {
    if (!cacheKey || !asset) {
      setUrl('');
      return;
    }
    const cached = getCachedCoverUrl(cacheKey);
    if (cached) {
      setUrl(cached);
      return;
    }
    const element = ref.current;
    if (!element) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      void fetchCoverObjectUrl(cacheKey, workspaceId, projectId, asset.id).then(resolved => {
        if (active && resolved) setUrl(resolved);
      });
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [cacheKey, workspaceId, projectId, asset?.id]);

  return { ref, url };
}

export function ProjectCover({ workspaceId, project, stage, platforms, featured }: {
  workspaceId: string;
  project: ContentProjectRecord;
  stage: ProjectStage;
  platforms: string[];
  featured?: boolean;
}) {
  const asset = pickCoverAsset(project.assets ?? []);
  const { ref, url } = useProjectCoverUrl(workspaceId, project.id, asset);
  const stageIndex = homeStageOrder.indexOf(stage) + 1;
  const brief = featured && !url ? (project.brief ?? project.topic?.angle ?? '').trim() : '';
  return (
    <div ref={ref} className="cw-home-cover" data-tone={coverToneFor(project.id)} data-has-image={url ? 'true' : undefined}>
      {url ? <img className="cw-home-cover__img" src={url} alt="" /> : null}
      <span className="cw-home-cover__index" aria-hidden="true">
        {String(stageIndex).padStart(2, '0')}
        <i>/{String(homeStageOrder.length).padStart(2, '0')}</i>
      </span>
      {!url ? (
        <span className="cw-home-cover__copy" aria-hidden="true">
          <span className="cw-home-cover__title">{posterTitle(project.title)}</span>
          {brief ? <span className="cw-home-cover__brief">{brief}</span> : null}
        </span>
      ) : (
        <span className="cw-home-cover__foot">
          {platforms.slice(0, 2).map(platform => (
            <span key={platform} className="cw-home-cover__platform">{platform}</span>
          ))}
          {platforms.length > 2 ? <span className="cw-home-cover__platform">+{platforms.length - 2}</span> : null}
        </span>
      )}
    </div>
  );
}

export function StageTrack({ stage, running, zh }: { stage: ProjectStage; running: boolean; zh: boolean }) {
  const current = homeStageOrder.indexOf(stage);
  const stageName = homeStageLabels[stage];
  return (
    <div className="cw-home-track-row">
      <span className="cw-home-track-row__label">{zh ? stageName[0] : stageName[1]}</span>
      <div className="cw-home-track" role="img" aria-label={zh ? `阶段 ${current + 1}/${homeStageOrder.length}：${stageName[0]}` : `Stage ${current + 1}/${homeStageOrder.length}: ${stageName[1]}`}>
        {homeStageOrder.map((step, index) => (
          <i
            key={step}
            data-state={index < current ? 'done' : index === current ? (running ? 'running' : 'current') : undefined}
            title={zh ? homeStageLabels[step][0] : homeStageLabels[step][1]}
          />
        ))}
      </div>
    </div>
  );
}
