import type { NextConfig } from 'next';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { loadPublicWebEnv } from '../../packages/config/dist/index.js';

const rootVersion = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: string }).version ?? '0.0.0';
const version = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;
const releaseChannel = (process.env.MAXSOCIAL_RELEASE_CHANNEL ?? '').toLowerCase();
const showDevIndicators =
  releaseChannel === 'dev' || releaseChannel === 'beta'
    ? true
    : releaseChannel === 'rc' || releaseChannel === 'release'
      ? false
      : rootVersion === '0.0.0' || /-(alpha|beta|dev)\b/i.test(rootVersion);
let commit = '';
try { commit = execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* Source archives may not contain Git metadata. */ }
const appInfo = { version: rootVersion !== '0.0.0' ? rootVersion : version, commit, buildId: randomUUID(), builtAt: new Date().toISOString() };

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: showDevIndicators ? { position: 'bottom-left' } : false,
  allowedDevOrigins: ['localhost', '127.0.0.1'],
  env: { NEXT_PUBLIC_API_URL: loadPublicWebEnv().NEXT_PUBLIC_API_URL, NEXT_PUBLIC_APP_INFO: JSON.stringify(appInfo) },
  transpilePackages: ['@maxsocial/shared'],
  turbopack: {
    // Shared uses NodeNext .js specifiers in source; the built ESM entry preserves those semantics for Turbopack.
    resolveAlias: { '@maxsocial/shared': '@maxsocial/shared/dist-entry' }
  }
};

export default nextConfig;
