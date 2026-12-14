import { ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@maxsocial/db';
import { z } from 'zod';
import { decryptCreationKey } from '../system-settings/creation-channel-connection.js';
import { readYouTubeOAuthConfig } from './youtube-api.js';

export const youtubeOAuthSettingKey = 'publishing.youtube.oauth';
export const youtubeOAuthInput = z.object({
  clientId: z.string().trim().regex(/^[a-z0-9_-]+\.apps\.googleusercontent\.com$/iu).max(256),
  clientSecret: z.string().trim().min(1).max(512)
}).strict();

type SettingsReader = Pick<Prisma.TransactionClient, 'systemSetting'>;
const storedYouTubeOAuth = youtubeOAuthInput.extend({ clientSecret: z.string().min(1) });

export async function readWorkspaceYouTubeOAuth(db: SettingsReader, workspaceId: string) {
  const setting = await db.systemSetting.findUnique({
    where: { workspaceId_key: { workspaceId, key: youtubeOAuthSettingKey } }
  });
  return setting ? storedYouTubeOAuth.parse(setting.value) : null;
}

export function youtubeRedirectUri() {
  const explicit = process.env.MAXSOCIAL_YOUTUBE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const base = new URL(process.env.API_URL ?? 'http://localhost:4000');
  base.pathname = base.pathname.replace(/\/+$/u, '') + '/publishing/youtube/oauth/callback';
  base.search = '';
  base.hash = '';
  return base.href;
}

export async function requireWorkspaceYouTubeOAuth(db: SettingsReader, workspaceId: string) {
  const setting = await readWorkspaceYouTubeOAuth(db, workspaceId);
  if (setting) return {
    client_id: setting.clientId,
    client_secret: decryptCreationKey(setting.clientSecret),
    redirect_uri: youtubeRedirectUri()
  };
  const config = readYouTubeOAuthConfig();
  if (!config) throw new ServiceUnavailableException('YouTube OAuth credentials have not been configured.');
  return config;
}

// Keep OAuth attempts and changes to the workspace client serialized.
export async function lockYouTubeOAuth(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR NO KEY UPDATE`;
}
