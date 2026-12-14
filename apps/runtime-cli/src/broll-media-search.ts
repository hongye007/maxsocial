import { createHash } from 'node:crypto';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { runControlledProcess } from './controlled-process.js';

export type BrollOrientation = 'landscape' | 'portrait' | 'any';

export interface BrollAssetRecord {
  id: string;
  query: string;
  kind: 'image' | 'video';
  provider: 'pexels' | 'mixkit' | 'openverse' | 'wikimedia' | 'local';
  sourceUrl: string;
  downloadUrl: string;
  localPath: string;
  title: string;
  author?: string;
  license: string;
  width?: number;
  height?: number;
  sha256: string;
  byteSize: number;
}

export interface BrollSearchOptions {
  outDir: string;
  limit?: number;
  preferVideo?: boolean;
  /** Enforces matching aspect orientation ('landscape' rejects vertical clips; 'portrait' prefers vertical). */
  orientation?: BrollOrientation;
  excludeUrls?: Set<string>;
  pexelsApiKey?: string;
  fetchImpl?: typeof fetch;
}

const USER_AGENT = 'MaxSocialBrollFetcher/1.0 (https://maxsocial.app; media-research)';

function stripHtml(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ').trim();
  return cleaned || undefined;
}

function safeSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 32) || 'clip';
}

async function searchPexels(
  query: string,
  apiKey: string,
  preferVideo: boolean,
  limit: number,
  orientation: BrollOrientation,
  fetchImpl: typeof fetch
): Promise<Array<{ kind: 'image' | 'video'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }>> {
  const results: Array<{ kind: 'image' | 'video'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }> = [];
  const orientationParam = orientation === 'any' ? '' : `&orientation=${orientation}`;
  if (preferVideo) {
    const res = await fetchImpl(
      `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}${orientationParam}&per_page=${Math.max(4, limit * 2)}`,
      { headers: { Authorization: apiKey, 'User-Agent': USER_AGENT } }
    );
    if (res.ok) {
      const data = await res.json() as {
        videos?: Array<{
          url?: string; width?: number; height?: number; user?: { name?: string };
          video_files?: Array<{ link?: string; width?: number; height?: number; file_type?: string }>;
        }>;
      };
      for (const video of data.videos ?? []) {
        const file = (video.video_files ?? [])
          .filter(f => f.file_type === 'video/mp4' && f.link && (f.width ?? 0) >= 720)
          .sort((a, b) => (a.width ?? 0) - (b.width ?? 0))[0];
        if (file?.link && video.url) {
          results.push({
            kind: 'video',
            sourceUrl: video.url,
            downloadUrl: file.link,
            title: query,
            author: video.user?.name,
            license: 'Pexels License',
            width: file.width ?? video.width,
            height: file.height ?? video.height
          });
        }
      }
    }
  }
  if (results.length < limit) {
    const res = await fetchImpl(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}${orientationParam}&per_page=${Math.max(4, limit * 2)}`,
      { headers: { Authorization: apiKey, 'User-Agent': USER_AGENT } }
    );
    if (res.ok) {
      const data = await res.json() as {
        photos?: Array<{
          url?: string; width?: number; height?: number; photographer?: string; alt?: string;
          src?: { large2x?: string; large?: string; original?: string };
        }>;
      };
      for (const photo of data.photos ?? []) {
        const downloadUrl = photo.src?.large2x ?? photo.src?.large ?? photo.src?.original;
        if (downloadUrl && photo.url) {
          results.push({
            kind: 'image',
            sourceUrl: photo.url,
            downloadUrl,
            title: photo.alt || query,
            author: photo.photographer,
            license: 'Pexels License',
            width: photo.width,
            height: photo.height
          });
        }
      }
    }
  }
  return results;
}

const nonModernPhotoPattern = /\b(?:newspaper|screenshot|diagram|logo|map|scan|archive|vintage|poster|cartoon|vector|clipart|icon|chart|document|page)\b/iu;

async function searchMixkitVideos(
  query: string,
  limit: number,
  fetchImpl: typeof fetch
): Promise<Array<{ provider: 'mixkit'; kind: 'video'; sourceUrl: string; downloadUrl: string; title: string; license: string }>> {
  const words = query.trim().toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);
  const tagCandidates = [...new Set([
    words.join('-'),
    ...words.filter(w => w.length >= 4)
  ])].slice(0, 3);

  const out: Array<{ provider: 'mixkit'; kind: 'video'; sourceUrl: string; downloadUrl: string; title: string; license: string }> = [];
  const seen = new Set<string>();

  for (const tag of tagCandidates) {
    if (out.length >= limit * 3) break;
    const pageUrl = `https://mixkit.co/free-stock-video/${encodeURIComponent(tag)}/`;
    try {
      const res = await fetchImpl(pageUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
        signal: AbortSignal.timeout(10_000)
      });
      if (!res.ok) continue;
      const html = await res.text();
      const matches = html.match(/https:\/\/assets\.mixkit\.co\/videos\/\d+\/\d+-(?:720|1080|medium)\.mp4/gu) ?? [];
      for (const mp4Url of matches) {
        // Prefer 720p for fast download and smooth headless seeking; fall back to 1080p if listed
        const preferred = mp4Url.replace(/-1080\.mp4$/u, '-720.mp4');
        const idMatch = /\/videos\/(\d+)\//u.exec(mp4Url);
        const videoId = idMatch?.[1] ?? preferred;
        if (seen.has(videoId)) continue;
        seen.add(videoId);
        out.push({
          provider: 'mixkit',
          kind: 'video',
          sourceUrl: pageUrl,
          downloadUrl: preferred,
          title: `Mixkit Stock Video (${tag} #${videoId})`,
          license: 'Mixkit Stock Video Free License'
        });
        if (out.length >= limit * 3) break;
      }
    } catch {
      // Try next tag
    }
  }
  return out;
}

async function searchOpenversePhotos(
  query: string,
  limit: number,
  fetchImpl: typeof fetch
): Promise<Array<{ provider: 'openverse'; kind: 'image'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }>> {
  const url =
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}` +
    `&category=photograph&license_type=commercial&extension=jpg&page_size=${Math.max(10, limit * 5)}`;
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return [];
    const data = await res.json() as {
      results?: Array<{
        title?: string;
        url?: string;
        foreign_landing_url?: string;
        creator?: string;
        license?: string;
        license_version?: string;
        width?: number;
        height?: number;
      }>;
    };
    const out: Array<{ provider: 'openverse'; kind: 'image'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }> = [];
    for (const item of data.results ?? []) {
      const title = item.title?.trim() || query;
      if (nonModernPhotoPattern.test(title)) continue;
      if (!item.url || !item.foreign_landing_url) continue;
      const w = item.width ?? 0;
      const h = item.height ?? 0;
      if (w > 0 && h > 0 && (w < 800 || h < 600)) continue;
      if (w > 0 && h > 0) {
        const ratio = w / h;
        if (ratio > 2.3 || ratio < 0.4) continue;
      }
      out.push({
        provider: 'openverse',
        kind: 'image',
        sourceUrl: item.foreign_landing_url,
        downloadUrl: item.url,
        title,
        author: item.creator?.trim() || undefined,
        license: item.license ? `CC ${item.license.toUpperCase()} ${item.license_version ?? ''}`.trim() : 'Openverse Commercial',
        width: w || undefined,
        height: h || undefined
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchWikimediaImages(
  query: string,
  limit: number,
  fetchImpl: typeof fetch
): Promise<Array<{ kind: 'image'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }>> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}` +
    `&gsrnamespace=6&gsrlimit=${Math.max(8, limit * 4)}` +
    `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1440&format=json`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) return [];
  const data = await res.json() as {
    query?: {
      pages?: Record<string, {
        title?: string;
        imageinfo?: Array<{
          url?: string; thumburl?: string; descriptionurl?: string;
          width?: number; height?: number; mime?: string;
          extmetadata?: {
            Artist?: { value?: string };
            LicenseShortName?: { value?: string };
          };
        }>;
      }>;
    };
  };
  const pages = Object.values(data.query?.pages ?? {});
  const candidates: Array<{ kind: 'image'; sourceUrl: string; downloadUrl: string; title: string; author?: string; license: string; width?: number; height?: number }> = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = info.mime ?? '';
    if (!/^image\/(jpeg|png|webp)$/iu.test(mime)) continue;
    const w = info.width ?? 0;
    const h = info.height ?? 0;
    // Skip tiny thumbnails, extreme banners, or icon sprites
    if (w < 900 || h < 600) continue;
    const ratio = w / h;
    if (ratio > 2.4 || ratio < 0.38) continue;
    const downloadUrl = info.thumburl ?? info.url;
    const sourceUrl = info.descriptionurl ?? info.url;
    if (!downloadUrl || !sourceUrl) continue;
    const title = (page.title ?? query).replace(/^File:/u, '');
    if (nonModernPhotoPattern.test(title)) continue;
    candidates.push({
      kind: 'image',
      sourceUrl,
      downloadUrl,
      title,
      author: stripHtml(info.extmetadata?.Artist?.value),
      license: stripHtml(info.extmetadata?.LicenseShortName?.value) ?? 'Wikimedia Commons',
      width: w,
      height: h
    });
  }
  return candidates;
}

async function probeVideoDimensions(filePath: string): Promise<{ width?: number; height?: number }> {
  try {
    const { stdout } = await runControlledProcess('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-of', 'csv=p=0:s=x',
      filePath
    ], { timeout: 8000 });
    const [w, h] = stdout.trim().split('x').map(Number);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { width: w, height: h };
  } catch {
    // Fallback when ffprobe is unavailable (e.g. unit tests with fake buffers)
  }
  return {};
}

function matchesOrientation(width: number | undefined, height: number | undefined, orientation: BrollOrientation): boolean {
  if (orientation === 'any' || !width || !height) return true;
  if (orientation === 'landscape') return width >= height;
  return height >= width;
}

/**
 * Searches licensed stock B-roll (Pexels when API key is present, Mixkit free HD videos,
 * Openverse commercial photos, Wikimedia Commons fallback),
 * downloads and hashes the assets locally, enforces orientation when requested, and returns full provenance records.
 */
export async function fetchBrollAssetsForQuery(
  query: string,
  options: BrollSearchOptions
): Promise<BrollAssetRecord[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? 1;
  const orientation: BrollOrientation = options.orientation ?? 'any';
  const exclude = options.excludeUrls ?? new Set<string>();
  const apiKey = options.pexelsApiKey ?? process.env.PEXELS_API_KEY?.trim();

  await mkdir(options.outDir, { recursive: true });

  const queryVariants = [query];
  const words = query.trim().split(/\s+/u).filter(Boolean);
  if (words.length > 3) queryVariants.push(words.slice(0, 3).join(' '));
  if (words.length > 2) queryVariants.push(words.slice(0, 2).join(' '));

  const merged: Array<{
    provider: 'pexels' | 'mixkit' | 'openverse' | 'wikimedia';
    kind: 'image' | 'video';
    sourceUrl: string;
    downloadUrl: string;
    title: string;
    author?: string;
    license: string;
    width?: number;
    height?: number;
  }> = [];

  const preferVideo = options.preferVideo ?? true;

  for (const q of queryVariants) {
    if (merged.length >= limit * 4) break;
    if (apiKey) {
      const pexels = await searchPexels(q, apiKey, preferVideo, limit, orientation, fetchImpl);
      merged.push(...pexels.map(item => ({ ...item, provider: 'pexels' as const })));
    }
    if (preferVideo && merged.length < limit * 3) {
      const mixkit = await searchMixkitVideos(q, limit, fetchImpl);
      merged.push(...mixkit);
    }
    if (merged.length < limit * 3) {
      const openverse = await searchOpenversePhotos(q, limit, fetchImpl);
      merged.push(...openverse);
    }
    if (merged.length < limit * 2) {
      const wiki = await searchWikimediaImages(q, limit, fetchImpl);
      merged.push(...wiki.map(item => ({ ...item, provider: 'wikimedia' as const })));
    }
  }

  const saved: BrollAssetRecord[] = [];

  for (const item of merged) {
    if (saved.length >= limit) break;
    if (exclude.has(item.downloadUrl)) continue;
    if (item.provider !== 'mixkit' && exclude.has(item.sourceUrl)) continue;
    try {
      const res = await fetchImpl(item.downloadUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(25_000) });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') ?? '';
      if (item.kind === 'image' && !contentType.includes('image/')) continue;
      if (item.kind === 'video' && !contentType.includes('video/') && !contentType.includes('octet-stream')) continue;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.byteLength < (item.kind === 'video' ? 80_000 : 18_000)) continue;
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const urlExt = extname(new URL(item.downloadUrl).pathname).toLowerCase();
      const ext = item.kind === 'video'
        ? '.mp4'
        : (urlExt === '.png' || urlExt === '.webp' || urlExt === '.jpg' || urlExt === '.jpeg') ? urlExt : '.jpg';
      const filename = `${safeSlug(query)}-${sha256.slice(0, 10)}${ext}`;
      const localPath = join(options.outDir, filename);
      await writeFile(localPath, bytes);
      const probed = item.kind === 'video' && (!item.width || !item.height) && !options.fetchImpl
        ? await probeVideoDimensions(localPath)
        : {};
      const width = item.width ?? probed.width;
      const height = item.height ?? probed.height;
      if (!matchesOrientation(width, height, orientation)) {
        await rm(localPath, { force: true });
        exclude.add(item.downloadUrl);
        continue;
      }
      const info = await stat(localPath);
      if (item.provider !== 'mixkit') exclude.add(item.sourceUrl);
      exclude.add(item.downloadUrl);
      saved.push({
        id: `broll-${sha256.slice(0, 12)}`,
        query,
        kind: item.kind,
        provider: item.provider,
        sourceUrl: item.sourceUrl,
        downloadUrl: item.downloadUrl,
        localPath,
        title: item.title,
        ...(item.author ? { author: item.author } : {}),
        license: item.license,
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
        sha256,
        byteSize: info.size
      });
    } catch {
      // Skip transient download error and try next candidate
    }
  }

  return saved;
}
