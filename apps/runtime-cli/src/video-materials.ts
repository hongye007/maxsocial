import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { githubResearchTarget } from '@maxsocial/shared';

export type OfficialImage = { url: string; sha256: string; path: string; title: string; description: string; document?: string;
  media?: 'video'; duration?: number; events?: import('@maxsocial/shared').WebsiteRecordingEvent[] };
type Candidate = { url: string; document: string; title: string; description: string; key?: string };

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function readGitHub(url: string, maximum: number, signal?: AbortSignal, redirects = 0): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { 'user-agent': 'MaxSocial Remotion evidence' }, redirect: 'manual', cache: 'no-store',
    signal: AbortSignal.any([AbortSignal.timeout(maximum > 16 * 1024 * 1024 ? 30_000 : 15_000), ...(signal ? [signal] : [])])
  });
  if (response.status >= 300 && response.status < 400 && redirects > 0) {
    const location = new URL(response.headers.get('location') ?? '/', url);
    await response.body?.cancel();
    if (location.protocol !== 'https:' || location.port || location.username || location.password ||
        !/^(?:(?:objects|user-images|private-user-images)\.githubusercontent\.com|github-production-user-asset-[a-f0-9]+\.s3\.amazonaws\.com)$/i.test(location.hostname)) {
      throw Error('官方演示跳转到了无法验证的地址。');
    }
    return readGitHub(location.href, maximum, signal, redirects - 1);
  }
  if (!response.ok || !response.body) throw Error('官方素材读取失败。');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      length += value.length;
      if (length > maximum) throw Error('官方素材超过单文件限制。');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function imageFormat(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return;
}

// Official README SVGs sometimes wrap real screenshots. Extract the bitmap without executing or rendering the SVG.
function extractImage(bytes: Buffer) {
  if (imageFormat(bytes)) return bytes;
  const embedded = [...bytes.toString('utf8').matchAll(/data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)/giu)]
    .sort((left, right) => right[1].length - left[1].length)[0];
  return embedded ? Buffer.from(embedded[1], 'base64') : Buffer.alloc(0);
}

export async function stageOfficialImages(sources: readonly string[], destination: string, signal?: AbortSignal) {
  const images: OfficialImage[] = [];
  for (const source of sources) {
    const github = githubResearchTarget(source);
    if (!github) continue;
    const path = github.repository.slice('https://github.com/'.length).split('/').map(encodeURIComponent).join('/');
    const base = `https://raw.githubusercontent.com/${path}/${encodeURIComponent(github.ref ?? 'HEAD')}/`;
    const readme = await readGitHub(base + (github.file ?? 'README.md'), 256 * 1024, signal).catch(error => {
      signal?.throwIfAborted();
      if (!github.file) return null;
      throw error;
    });
    if (!readme) continue;
    const markdown = readme.toString('utf8');
    const candidates = [
      ...[...markdown.matchAll(/<img\s[^>]*?\bsrc=["']([^"']+)["'][^>]*?\balt=["']([^"']+)["'][^>]*>/giu)]
        .map(match => ({ path: match[1], description: match[2] })),
      ...[...markdown.matchAll(/!\[([^\]]*)\]\(([^\s)]+)\)/gu)]
        .map(match => ({ path: match[2], description: match[1] }))
    ].filter(item => /^(?:\.\/)?(?:[a-z\d_.-]+\/)*[a-z\d_.-]+\.(?:png|jpe?g|webp|svg)$/iu.test(item.path)
      && !item.path.split('/').includes('..'))
      .filter(item => item.description.trim().length >= 8 && !/二维码|\b(?:QR code|badge)\b/iu.test(item.description))
      .slice(0, 12);
    for (const candidate of candidates) {
      if (images.length >= 8) return images;
      signal?.throwIfAborted();
      const url = base + candidate.path.replace(/^\.\//u, '').split('/').map(encodeURIComponent).join('/');
      if (images.some(image => image.url === url)) continue;
      try {
        const upstream = await readGitHub(url, 16 * 1024 * 1024, signal);
        const bytes = extractImage(upstream);
        const extension = imageFormat(bytes);
        if (!extension) continue;
        const name = `evidence-${images.length + 1}.${extension}`;
        await writeFile(join(destination, name), bytes);
        const description = candidate.description.replace(/&quot;/g, '”').trim();
        const title = description.split(/[：:，,。——]/u, 1)[0].slice(0, 27);
        images.push({ url, sha256: digest(bytes), path: 'assets/' + name, title, description });
      } catch {
        signal?.throwIfAborted();
      }
    }
  }
  return images;
}

export function remotionMaterialScore(text: string, material: Pick<Candidate, 'title' | 'description'>) {
  const words = new Set([...new Intl.Segmenter('zh', { granularity: 'word' }).segment(text.toLowerCase())]
    .filter(word => word.isWordLike && word.segment.length >= 2 && /[a-z\p{Script=Han}]/u.test(word.segment))
    .map(word => word.segment)
    .filter(word => !/^(?:github|agent|项目|官方|截图|视频|画面|界面|素材|可以|需要|用户|支持|通过|查看|多种|不同|真实|整个|工作|流程)$/iu.test(word)));
  const title = material.title.toLowerCase();
  const description = material.description.toLowerCase();
  const relatedTerms = [
    ['工作台', '工作区', '对话首页'], ['审批', '关口', '验收'],
    ['重跑', '重试', '暂停', '退回', '返工'], ['运行详情', '节点状态', '流程状态', '日志'],
    ['流程模板', '内置', 'sop']
  ];
  const direct = [...words].reduce((score, word) => score + (title.includes(word) ? 3 : description.includes(word) ? 1 : 0), 0);
  return direct + relatedTerms.filter(group => group.some(term => text.toLowerCase().includes(term)) &&
    group.some(term => title.includes(term) || description.includes(term))).length * 2;
}

function localPath(raw: string, from: string, extension: RegExp) {
  if (!/^(?:\.{1,2}\/)?(?:[\w.-]+\/)*[\w.-]+$/u.test(raw) || !extension.test(raw)) return;
  const path = posix.normalize(posix.join(posix.dirname(from), raw));
  if (path.startsWith('../') || path.startsWith('/')) return;
  return path;
}

export async function createRemotionMaterialSearch(sources: readonly string[], destination: string, signal?: AbortSignal, websiteImages: readonly OfficialImage[] = []) {
  const candidates = new Map<string, Candidate>();
  const guides: Array<{ base: string; file: string; description: string }> = [];
  const demos: Candidate[] = [];
  const images = new Map<string, OfficialImage>();
  const used = new Map<string, number>();
  for (const image of websiteImages) {
    candidates.set(image.path, { ...image, key: image.path, document: image.document ?? image.url });
    images.set(image.path, image);
  }
  let downloadedDemo: (OfficialImage & { document: string }) | undefined;
  const rejected = new Set<string>();
  const guidesRead = new Set<string>();
  let loadedBytes = 0;
  const fileBudget = 96 * 1024 * 1024;
  const repositoryNames = sources.flatMap(source => githubResearchTarget(source)?.repository.split('/').at(-1) ?? []).map(name =>
    new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'));
  // Only assets under the approved upstream GitHub repository, or video attachments linked by its README.
  function collect(base: string, file: string, markdown: string, isReadme: boolean) {
    const document = base + file;
    const links: Array<{ path: string; alt: string; caption?: string }> = [
      ...[...markdown.matchAll(/<img\s[^>]*>/giu)].map(match => {
        const [tag] = match;
        const next = (match.index ?? 0) + tag.length;
        const caption = markdown.slice(next, next + 400).match(/^\s*(?:<\/picture>\s*)?(?:<\/p>\s*)?<p[^>]*>\s*<sub>([^<]*(?:<code>[^<]*<\/code>[^<]*)*)<\/sub>/iu)?.[1];
        return { path: tag.match(/\bsrc=["']([^"']+)["']/iu)?.[1] ?? '', alt: tag.match(/\balt=["']([^"']+)["']/iu)?.[1] ?? '',
          caption: caption?.replace(/<\/?code>/gu, '') };
      }),
      ...[...markdown.matchAll(/!\[([^\]]*)\]\(([^\s)]+)\)/gu)].map(match => ({ path: match[2], alt: match[1] }))
    ];
    for (const { path: raw, alt, caption } of links) {
      const filePath = localPath(raw, file, /\.(?:png|jpe?g|webp|svg)$/iu);
      if (!filePath || /二维码|\b(?:qr code|badge)\b/iu.test(raw + ' ' + alt)) continue;
      const description = [
        alt.trim() || filePath.split('/').at(-1)!.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
        caption
      ].filter(Boolean).join(' ').slice(0, 360);
      const title = description.split(/[：:，,。——]/u, 1)[0].slice(0, 36);
      const url = base + filePath;
      if (!candidates.has(url)) candidates.set(url, { url, document, title, description });
    }
    if (isReadme) for (const match of markdown.matchAll(/(?<!!)\[([^\]\r\n]+)\]\(([^\s)]+)\)/gu)) {
      const filePath = localPath(match[2], file, /\.md$/iu);
      if (filePath?.startsWith('docs/') && !guides.some(guide => guide.base === base && guide.file === filePath)) {
        guides.push({ base, file: filePath, description: match[1] + ' ' + filePath.replace(/[-_/]/g, ' ') });
      }
    }
    for (const match of markdown.matchAll(/https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]{36}(?![a-z0-9-])/giu)) {
      const context = markdown.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 220);
      if ((!isReadme || /演示|demonstration|product demo|walkthrough/iu.test(context)) && !demos.some(demo => demo.url === match[0])) {
        demos.push({ url: match[0], title: '官方产品演示', description: '官方产品演示 · ' + file, document });
      }
    }
  }
  const read = async (base: string, file: string, isReadme: boolean) => {
    try {
      collect(base, file, (await readGitHub(base + file, 384 * 1024, signal)).toString('utf8'), isReadme);
    } catch { signal?.throwIfAborted(); }
  };
  await Promise.all(sources.map(async source => {
    const github = githubResearchTarget(source);
    if (!github) return;
    const path = github.repository.slice('https://github.com/'.length).split('/').map(encodeURIComponent).join('/');
    const base = `https://raw.githubusercontent.com/${path}/${encodeURIComponent(github.ref ?? 'HEAD')}/`;
    const readme = github.file ?? 'README.md';
    await read(base, readme, true);
    if (readme !== 'README.md' && ![...candidates.values()].some(item => item.document === base + readme)) await read(base, 'README.md', true);
  }));

  async function materialize(candidate: Candidate) {
    const saved = images.get(candidate.key ?? candidate.url);
    if (saved) return saved;
    if (rejected.has(candidate.url) || images.size >= 24 || loadedBytes >= fileBudget) return;
    try {
      const bytes = extractImage(await readGitHub(candidate.url, Math.min(fileBudget - loadedBytes, 16 * 1024 * 1024), signal));
      const extension = imageFormat(bytes);
      if (!extension) throw Error('素材不是可解码的位图。');
      const name = `evidence-${images.size + 1}.${extension}`;
      await writeFile(join(destination, name), bytes);
      const image = { ...candidate, sha256: digest(bytes), path: 'assets/' + name };
      images.set(candidate.url, image);
      loadedBytes += bytes.length;
      return image;
    } catch {
      signal?.throwIfAborted();
      rejected.add(candidate.url);
    }
  }

  return {
    async additionalDemos(query: string) {
      const relevant = guides.filter(guide => !guidesRead.has(guide.base + guide.file))
        .map(guide => ({ guide, score: remotionMaterialScore(query, { title: guide.file, description: guide.description }) }))
        .sort((a, b) => b.score - a.score);
      for (const { guide } of relevant.slice(0, 4)) {
        guidesRead.add(guide.base + guide.file);
        await read(guide.base, guide.file, false);
      }
      const found: OfficialImage[] = [];
      for (const candidate of demos.slice(0, 3)) {
        try {
          const bytes = await readGitHub(candidate.url, 32 * 1024 * 1024, signal, 2);
          if (bytes.subarray(4, 8).toString() !== 'ftyp') continue;
          const sha256 = digest(bytes), name = 'official-demo-' + sha256.slice(0, 12) + '.mp4';
          await writeFile(join(destination, name), bytes);
          found.push({ ...candidate, sha256, path: 'assets/' + name });
        } catch { signal?.throwIfAborted(); }
      }
      return found;
    },
    async search(query: string, avoid: readonly string[], allowOverview: boolean) {
      const terms = repositoryNames.reduce((value, name) => value.replace(name, ' '), query);
      const score = (candidate: Candidate) => remotionMaterialScore(terms, candidate);
      if (![...candidates.values()].some(candidate => score(candidate) >= 3 && !avoid.includes(candidate.url))) {
        const relevant = guides.filter(guide => !guidesRead.has(guide.base + guide.file))
          .map(guide => ({ guide, score: remotionMaterialScore(terms, { title: '', description: guide.description }) }))
          .filter(guide => guide.score > 0).sort((a, b) => b.score - a.score);
        for (const { guide } of relevant.slice(0, Math.min(2, 10 - guidesRead.size))) {
          guidesRead.add(guide.base + guide.file);
          await read(guide.base, guide.file, false);
        }
      }
      const ranked = [...candidates.values()].map(candidate => ({ candidate, score: score(candidate) }))
        .filter(item => item.score >= 2 || allowOverview)
        .sort((a, b) => (b.score - (used.get(b.candidate.key ?? b.candidate.url) ?? 0) * 2) - (a.score - (used.get(a.candidate.key ?? a.candidate.url) ?? 0) * 2)
          || Number(avoid.includes(a.candidate.url)) - Number(avoid.includes(b.candidate.url)));
      for (const item of ranked.slice(0, 4)) {
        const image = await materialize(item.candidate);
        if (image) { const key = item.candidate.key ?? item.candidate.url; used.set(key, (used.get(key) ?? 0) + 1); return { image, matched: item.score >= 2 }; }
      }
    },
    async overviewDemo() {
      if (downloadedDemo) return downloadedDemo;
      for (const candidate of demos.slice(0, 2)) {
        try {
          const bytes = await readGitHub(candidate.url, 32 * 1024 * 1024, signal, 2);
          if (bytes.subarray(4, 8).toString() !== 'ftyp') continue;
          const name = 'official-demo.mp4';
          await writeFile(join(destination, name), bytes);
          downloadedDemo = { ...candidate, sha256: digest(bytes), path: 'assets/' + name };
          return downloadedDemo;
        } catch { signal?.throwIfAborted(); }
      }
    }
  };
}
