export type AppInfo = { version: string; commit: string; buildId: string; builtAt: string };

export const appInfo: AppInfo = JSON.parse(process.env.NEXT_PUBLIC_APP_INFO ?? '{"version":"0.0.0","commit":"","buildId":"development","builtAt":""}');

export function readAppInfo(value: unknown): AppInfo | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (!['version', 'commit', 'buildId', 'builtAt'].every(key => typeof item[key] === 'string')) return null;
  if (!item.buildId || !Number.isFinite(Date.parse(item.builtAt as string))) return null;
  return item as AppInfo;
}

export function hasNewBuild(current: AppInfo, latest: AppInfo) {
  return latest.buildId !== current.buildId && Date.parse(latest.builtAt) > Date.parse(current.builtAt);
}

function parseSemver(version: string): { major: number; minor: number; patch: number; pre: string | null; preNum: number } | null {
  const m = version.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.?(\d+)?)?$/i);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4]?.toLowerCase() ?? null,
    preNum: m[5] ? Number(m[5]) : 0
  };
}

export function hasNewDesktopVersion(installedVersion: string | undefined, latestVersion: string | undefined): boolean {
  if (!installedVersion || !latestVersion) return false;
  const cur = parseSemver(installedVersion);
  const next = parseSemver(latestVersion);
  if (!cur || !next) return installedVersion.trim() !== latestVersion.trim();
  if (next.major !== cur.major) return next.major > cur.major;
  if (next.minor !== cur.minor) return next.minor > cur.minor;
  if (next.patch !== cur.patch) return next.patch > cur.patch;
  if (cur.pre && !next.pre) return true;
  if (!cur.pre && next.pre) return false;
  if (cur.pre !== next.pre) return (next.pre ?? '') > (cur.pre ?? '');
  return next.preNum > cur.preNum;
}

const DEFAULT_DOWNLOADS_BASE_URL = 'https://common-public.cn-nb2.rains3.com/maxsocial/downloads';

export function buildDownloadUrl(filename: string, baseUrl = process.env.NEXT_PUBLIC_DOWNLOADS_BASE_URL || DEFAULT_DOWNLOADS_BASE_URL): string {
  const cleanBase = (baseUrl ?? '').trim().replace(/\/+$/, '');
  const cleanFile = filename.replace(/^\/+/, '');
  return cleanBase ? `${cleanBase}/${cleanFile}` : `/downloads/${cleanFile}`;
}
