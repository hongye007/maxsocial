import { load } from 'cheerio';

export type GithubTrendingSource = 'github' | 'tl1';

export type GithubTrendingItem = {
  rank: number;
  owner: string;
  name: string;
  url: string;
  description: string;
  language: string | null;
  totalStars: number;
  forks: number;
  starsPeriod: number;
  date: string | null;
  mainFunction: string | null;
  techFeatures: string | null;
  useCases: string | null;
  isAi: boolean;
  importedAt: string | null;
  sources: GithubTrendingSource[];
};

export type Tl1Bootstrap = {
  stats: {
    total: number;
    dates: number;
    latestDate: string;
    aiCount: number;
    languages: Array<{ language: string; count: number }>;
  };
  dates: Array<{ date: string; count: number; aiCount: number }>;
};

type Tl1Item = {
  date?: string;
  owner?: string;
  name?: string;
  url?: string;
  description?: string;
  totalStars?: number;
  starsPeriod?: number;
  language?: string;
  mainFunction?: string;
  techFeatures?: string;
  useCases?: string;
  isAi?: string | boolean;
  importedAt?: string;
};

export function parseGithubTrendingHtml(html: string): GithubTrendingItem[] {
  const $ = load(html);

  return $('article.Box-row')
    .map((index, element): GithubTrendingItem | null => {
      const article = $(element);
      const repositoryLink = article.find('h2 a[href]').first();
      const repositoryPath = repositoryLink.attr('href')?.trim() ?? '';
      const [owner, name] = repositoryPath.replace(/^\//, '').split('/');

      if (!owner || !name) return null;

      const metaText = normalizeText(article.find('.f6').text());
      const periodMatch = metaText.match(/([\d,]+)\s+stars?\s+(?:today|this week|this month)/i);

      return {
        rank: index + 1,
        owner,
        name,
        url: `https://github.com/${owner}/${name}`,
        description: normalizeText(article.find('p').first().text()),
        language: normalizeNullable(article.find('[itemprop="programmingLanguage"]').first().text()),
        totalStars: parseCount(article.find(`a[href="/${owner}/${name}/stargazers"]`).first().text()),
        forks: parseCount(article.find(`a[href="/${owner}/${name}/forks"]`).first().text()),
        starsPeriod: parseCount(periodMatch?.[1] ?? '0'),
        date: null,
        mainFunction: null,
        techFeatures: null,
        useCases: null,
        isAi: inferAiProject(`${owner} ${name} ${article.find('p').first().text()}`),
        importedAt: null,
        sources: ['github'] as GithubTrendingSource[]
      } satisfies GithubTrendingItem;
    })
    .get()
    .filter((item): item is GithubTrendingItem => item !== null);
}

export function parseTl1Bootstrap(html: string): Tl1Bootstrap {
  const $ = load(html);
  const script = $('script')
    .toArray()
    .map((element) => $(element).html()?.trim() ?? '')
    .find((content) => content.startsWith('window.__BOOTSTRAP__='));

  if (!script) {
    throw new Error('TL1 GitHub Trending bootstrap data was not found.');
  }

  const json = script.slice('window.__BOOTSTRAP__='.length).replace(/;\s*$/, '');
  const parsed = JSON.parse(json) as Partial<Tl1Bootstrap>;

  if (!parsed.stats?.latestDate || !Array.isArray(parsed.dates)) {
    throw new Error('TL1 GitHub Trending bootstrap data is incomplete.');
  }

  return parsed as Tl1Bootstrap;
}

export function parseTl1Items(payload: unknown): GithubTrendingItem[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { items?: unknown }).items)) {
    throw new Error('TL1 GitHub Trending response is invalid.');
  }

  return ((payload as { items: Tl1Item[] }).items ?? [])
    .map((item, index) => {
      if (!item.owner || !item.name) return null;

      return {
        rank: index + 1,
        owner: item.owner,
        name: item.name,
        url: item.url || `https://github.com/${item.owner}/${item.name}`,
        description: item.description?.trim() ?? '',
        language: normalizeNullable(item.language),
        totalStars: toNonNegativeInteger(item.totalStars),
        forks: 0,
        starsPeriod: toNonNegativeInteger(item.starsPeriod),
        date: item.date ?? null,
        mainFunction: normalizeNullable(item.mainFunction),
        techFeatures: normalizeNullable(item.techFeatures),
        useCases: normalizeNullable(item.useCases),
        isAi: item.isAi === true || item.isAi === 'yes',
        importedAt: item.importedAt ?? null,
        sources: ['tl1'] as GithubTrendingSource[]
      } satisfies GithubTrendingItem;
    })
    .filter((item): item is GithubTrendingItem => item !== null);
}

function inferAiProject(value: string) {
  return /\b(ai|agent|llm|machine learning|deep learning|neural|transformer|copilot|voice cloning|text-to-speech)\b/i.test(
    value
  );
}

function parseCount(value: string) {
  return toNonNegativeInteger(Number(value.replace(/[^\d]/g, '')));
}

function toNonNegativeInteger(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

function normalizeText(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeNullable(value: string | undefined) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}
