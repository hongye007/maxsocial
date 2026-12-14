import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

const googleApi = 'https://www.googleapis.com';
export const youtubeScopes = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly'
];

export function readYouTubeOAuthConfig() {
  const clientId = process.env.MAXSOCIAL_YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.MAXSOCIAL_YOUTUBE_CLIENT_SECRET;
  const redirectUri = process.env.MAXSOCIAL_YOUTUBE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) return null;
  return { client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri };
}

export function youtubeOAuthConfig() {
  const config = readYouTubeOAuthConfig();
  if (!config) throw new ServiceUnavailableException('YouTube OAuth is not configured on this server.');
  return config;
}

export class YouTubeResponseError extends Error {
  constructor(readonly status: number, operation: string) {
    super(`YouTube ${operation} returned HTTP ${status}.`);
  }
}

export class YouTubeApi {
  constructor(private readonly request: typeof fetch = fetch) {}

  async token(fields: Record<string, string>, { client_id, client_secret, redirect_uri } = youtubeOAuthConfig()) {
    const response = await this.request('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ client_id, client_secret, ...(fields.code ? { redirect_uri } : {}), ...fields }),
      signal: AbortSignal.timeout(15_000), redirect: 'error'
    });
    if (!response.ok) throw new YouTubeResponseError(response.status, 'authorization');
    return z.object({
      access_token: z.string().min(1), refresh_token: z.string().min(1).optional()
    }).parse(await response.json());
  }

  async channel(token: string) {
    const response = await this.get('/youtube/v3/channels?part=snippet&mine=true', token);
    const data = z.object({
      nextPageToken: z.string().optional(),
      items: z.array(z.object({ id: z.string().regex(/^UC[\w-]{22}$/u), snippet: z.object({ title: z.string().min(1) }) }))
    }).parse(await response.json());
    if (data.items.length !== 1 || data.nextPageToken) {
      throw new BadGatewayException('Authorize exactly one YouTube channel.');
    }
    return { id: data.items[0].id, title: data.items[0].snippet.title };
  }

  async startUpload(token: string, size: number, metadata: object) {
    const response = await this.request(`${googleApi}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4' },
      body: JSON.stringify(metadata), signal: AbortSignal.timeout(20_000), redirect: 'error'
    });
    if (!response.ok) throw new YouTubeResponseError(response.status, 'upload initialization');
    return trustedSessionUrl(response.headers.get('location') ?? '');
  }

  async putUpload(token: string, session: string, total: number, upload?: { bytes: Uint8Array<ArrayBuffer>; start: number }) {
    const response = await this.request(trustedSessionUrl(session), {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'content-range': upload ? `bytes ${upload.start}-${total - 1}/${total}` : `bytes */${total}`,
        ...(upload ? { 'content-type': 'video/mp4' } : {})
      },
      body: upload?.bytes ?? new Uint8Array(0), signal: AbortSignal.timeout(upload ? 120_000 : 20_000), redirect: 'manual'
    });
    if (response.status === 308) {
      const range = response.headers.get('range');
      const match = range?.match(/^bytes=0-(\d+)$/u);
      if (range && !match) throw new BadGatewayException('YouTube returned an invalid upload offset.');
      const offset = match ? Number(match[1]) + 1 : 0;
      if (!Number.isSafeInteger(offset) || offset >= total) throw new BadGatewayException('YouTube has not confirmed the upload result.');
      return { kind: 'incomplete', offset } as const;
    }
    if (response.status === 404 || response.status === 410) return { kind: 'unknown' } as const;
    if (!response.ok) throw new YouTubeResponseError(response.status, 'upload');
    const { id } = z.object({ id: z.string().regex(/^[\w-]{11}$/u) }).parse(await response.json());
    return { kind: 'uploaded', id } as const;
  }

  async video(token: string, id: string) {
    const response = await this.get(`/youtube/v3/videos?part=snippet,status,processingDetails&id=${encodeURIComponent(id)}`, token);
    const data = z.object({ items: z.array(z.object({
      id: z.string(),
      snippet: z.object({ channelId: z.string() }),
      status: z.object({ uploadStatus: z.string(), privacyStatus: z.enum(['private', 'unlisted', 'public']) }),
      processingDetails: z.object({ processingStatus: z.string() }).optional()
    })) }).parse(await response.json());
    return data.items.find((item) => item.id === id);
  }

  private async get(path: string, token: string) {
    const response = await this.request(googleApi + path, {
      headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000), redirect: 'error'
    });
    if (!response.ok) throw new YouTubeResponseError(response.status, 'lookup');
    return response;
  }
}

function trustedSessionUrl(value: string) {
  const url = URL.parse(value);
  if (!url || url.origin !== googleApi || url.username || url.password || url.pathname !== '/upload/youtube/v3/videos'
    || !url.searchParams.get('upload_id')) throw new BadGatewayException('YouTube returned an invalid resumable upload URL.');
  return url.href;
}
