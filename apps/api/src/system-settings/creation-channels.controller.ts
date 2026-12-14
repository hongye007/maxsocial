import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, BadRequestException } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { configDigest, elevenLabsCredentialKeys, pixabayCredentialKeys, readCreationChannelStatus, storedChannelKey, type ChannelConfig, type RouteConfig } from './creation-channel-status.js';
import { elevenLabsTranscriptionModels, resolveElevenLabsTranscription, transcribeAudioWithElevenLabs } from './elevenlabs-transcription.js';
import { elevenLabsVoiceId, listElevenLabsVoices } from './elevenlabs-voice.js';
import { encryptCreationKey, decryptCreationKey, testCreationConnection, listCreationModels, isElevenLabsModelEndpoint, fetchPixabay, stockResponseError } from './creation-channel-connection.js';
import { creationChannels } from '@maxsocial/shared';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma.service.js';
import { WorkspaceAccessService } from '../workspaces/workspace-access.service.js';
import { parseBody } from '../http/parse-body.js';

const inputSchema = z.object({ providerId: z.string(), name: z.string().trim().max(120).default(''), url: z.string().trim().url().max(500).or(z.literal('')).default(''), model: z.string().trim().max(160).default(''), apiKey: z.string().trim().min(1).max(4096).optional(), credentialEnv: z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/), makeDefault: z.boolean().default(false), defaultVoiceId: elevenLabsVoiceId.nullable().optional() }).strict();
const connectionInputSchema = z.object({ url: z.string().trim().url().max(500), apiKey: z.string().trim().max(4096).optional(), model: z.string().trim().max(160).optional() }).strict();
const routeSchema = z.object({
  strategy: z.enum(['single', 'fallback', 'parallel']),
  primaryProviderId: z.string().optional(),
  fallbackProviderIds: z.array(z.string()).default([]),
  enabledProviderIds: z.array(z.string()).default([])
}).strict();
const transcribeInputSchema = z.object({
  audioBase64: z.string().min(1).max(16 * 1024 * 1024),
  contentType: z.string().trim().min(1).max(120).default('audio/webm'),
  filename: z.string().trim().max(120).optional(),
  languageCode: z.string().trim().regex(/^[a-zA-Z]{2,3}$/).optional()
}).strict();
const capabilityIds = ['language', 'image', 'voice', 'transcription', 'video', 'music', 'gallery', 'imageGallery', 'videoGallery', 'audioGallery', 'talking'] as const;
const stockCapabilities = ['gallery', 'imageGallery', 'videoGallery', 'audioGallery'];
const generationCapabilities = ['image', 'voice', 'transcription', 'video', 'music'];
const maxTranscriptionAudioBytes = 10 * 1024 * 1024;
type SearchTarget = { url: string; headers: Record<string, string> };

function connectionFailure(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  return /^(missing_key|invalid_url|model_missing|invalid_response|http_[0-9]{3}|(?:gemini|pixabay)_invalid_api_key|elevenlabs_(?:invalid_api_key|missing_permissions|workspace_not_found))$/.test(message) ? message : 'connection_failed';
}

@Controller('workspaces/:workspaceId/creation-channels')
export class CreationChannelsController {
  constructor(@Inject(AuthService) private readonly auth: AuthService, @Inject(PrismaService) private readonly prisma: PrismaService, @Inject(WorkspaceAccessService) private readonly access: WorkspaceAccessService) {}

  @Get()
  async list(@Req() req: Request, @Param('workspaceId') workspaceId: string) {
    const session = await this.auth.requireSession(req);
    await this.access.requireMembership(session.userId, workspaceId);
    return { channels: await readCreationChannelStatus(this.prisma, workspaceId) };
  }

  @Post('transcription/transcribe')
  async transcribe(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireMembership(session.userId, workspaceId);
    const input = parseBody(transcribeInputSchema, body);
    const mime = input.contentType.split(';', 1)[0]?.trim().toLowerCase() || '';
    if (!mime.startsWith('audio/') && mime !== 'video/webm') {
      throw new BadRequestException('unsupported_audio_type');
    }
    const audioBuffer = Buffer.from(input.audioBase64, 'base64');
    if (audioBuffer.length === 0 || audioBuffer.length > maxTranscriptionAudioBytes) {
      throw new BadRequestException(audioBuffer.length === 0 ? 'empty_audio' : 'audio_too_large');
    }
    const resolved = await resolveElevenLabsTranscription(this.prisma, workspaceId);
    if (!resolved.ok) throw new BadRequestException(resolved.reason);
    try {
      const ext = mime.includes('mp4') || mime.includes('m4a') ? 'm4a'
        : mime.includes('ogg') ? 'ogg'
          : mime.includes('wav') ? 'wav'
            : mime.includes('mpeg') || mime.includes('mp3') ? 'mp3'
              : 'webm';
      const result = await transcribeAudioWithElevenLabs({
        apiKey: resolved.apiKey,
        model: resolved.model,
        audioBuffer,
        contentType: mime,
        filename: input.filename || `voice-input.${ext}`,
        languageCode: input.languageCode
      });
      await this.prisma.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: session.userId,
          action: 'creation_channel.transcribed',
          entityType: 'SystemSetting',
          metadata: { providerId: result.provider, model: result.model, bytes: audioBuffer.length, textLength: result.text.length }
        }
      });
      return result;
    } catch (error) {
      throw new BadRequestException(connectionFailure(error));
    }
  }

  @Post('voice/elevenlabs/voices')
  async voices(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const { url, apiKey, cursor } = parseBody(connectionInputSchema.extend({ cursor: z.string().max(500).optional() }), body);
    if (!isElevenLabsModelEndpoint(url)) throw new BadRequestException('invalid_url');
    const key = 'creation_channel.voice.elevenlabs';
    const rows = await this.prisma.systemSetting.findMany({ where: { workspaceId, key } });
    const config = rows.find(row => row.key === key)?.value as ChannelConfig | undefined;
    try {
      const secret = apiKey || (config?.encryptedKey ? decryptCreationKey(config.encryptedKey) : process.env.ELEVENLABS_API_KEY);
      if (!secret) throw new Error('missing_key');
      return await listElevenLabsVoices(secret, { cursor });
    } catch (error) { throw new BadRequestException(connectionFailure(error)); }
  }

  @Post(':capability/:providerId/models')
  async models(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('capability') capability: string, @Param('providerId') providerId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const channel = creationChannels.find(item => item.capability === capability && item.id === providerId);
    const elevenLabs = (capability === 'voice' || capability === 'transcription') && providerId === 'elevenlabs';
    if (!channel || (capability !== 'image' && !elevenLabs)) throw new BadRequestException('Online verification is unavailable for this channel.');
    const key = `creation_channel.${capability}.${providerId}`;
    const rows = await this.prisma.systemSetting.findMany({ where: { workspaceId, key: elevenLabs ? { in: elevenLabsCredentialKeys } : key } });
    const values = new Map(rows.map(row => [row.key, row.value]));
    const config = values.get(key) as ChannelConfig | undefined;
    const encryptedKey = storedChannelKey(values, key);
    const draft = body && Object.keys(body).length ? parseBody(connectionInputSchema, body) : undefined;
    const connectionUrl = draft?.url ?? config?.url;
    if (!connectionUrl) throw new BadRequestException('Provide an API URL.');
    if (elevenLabs && !isElevenLabsModelEndpoint(connectionUrl)) throw new BadRequestException('Use the official ElevenLabs API address for online verification.');
    try {
      const secret = draft?.apiKey || (encryptedKey ? decryptCreationKey(encryptedKey) : process.env[channel.credentialEnv]);
      if (!secret) throw new Error('missing_key');
      const models = capability === 'transcription' && providerId === 'elevenlabs'
        ? (await listCreationModels(connectionUrl, secret), [...elevenLabsTranscriptionModels])
        : await listCreationModels(connectionUrl, secret);
      await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'creation_channel.models_synced', entityType: 'SystemSetting', metadata: { capability, providerId, count: models.length } } });
      return { models };
    } catch (error) { throw new BadRequestException(connectionFailure(error)); }
  }

  @Post(':capability/:providerId/test')
  async test(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('capability') capability: string, @Param('providerId') providerId: string, @Body() body?: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const channel = creationChannels.find(item => item.capability === capability && item.id === providerId);
    const elevenLabs = (capability === 'voice' || capability === 'transcription') && providerId === 'elevenlabs';
    const stock = stockCapabilities.some(item => item === capability);
    const gpuWorker = capability === 'video' && providerId === 'gpu_worker';
    const nativeCheck = capability === 'video' && providerId === 'seedance'
      ? { base: 'https://ark.cn-beijing.volces.com/api/v3', path: '/contents/generations/tasks?page_size=1' }
      : capability === 'music' && providerId === 'mureka'
        ? { base: 'https://api.mureka.ai', path: '/v1/account/billing' }
        : undefined;
    if (!channel || (capability !== 'image' && !elevenLabs && !stock && !nativeCheck && !gpuWorker)) throw new BadRequestException('Online verification is unavailable for this channel.');
    const scope = `workspace:${workspaceId}`;
    const key = `creation_channel.${capability}.${providerId}`;
    const rows = await this.prisma.systemSetting.findMany({
      where: {
        workspaceId,
        key: providerId === 'pixabay' ? { in: pixabayCredentialKeys } : elevenLabs ? { in: elevenLabsCredentialKeys } : key
      }
    });
    const values = new Map(rows.map(row => [row.key, row.value]));
    const config = values.get(key) as ChannelConfig | undefined;
    const encryptedKey = storedChannelKey(values, key);
    const draft = body && Object.keys(body).length ? parseBody(stock ? connectionInputSchema.extend({ url: z.literal('').default('') }) : connectionInputSchema, body) : undefined;
    const connectionUrl = draft?.url ?? config?.url;
    if (!connectionUrl && !stock) throw new BadRequestException('Provide an API URL.');
    if (elevenLabs && !isElevenLabsModelEndpoint(connectionUrl ?? '')) throw new BadRequestException('Use the official ElevenLabs API address for online verification.');
    if (nativeCheck && connectionUrl?.replace(/\/$/, '') !== nativeCheck.base) throw new BadRequestException('Use the official API address for this connection test.');
    let status = 'healthy';
    let reason = '';
    try {
      const secret = draft?.apiKey || (encryptedKey ? decryptCreationKey(encryptedKey) : process.env[channel.credentialEnv]);
      if (!secret) throw new Error('missing_key');
      if (stock) {
        const target = getSearchTarget(capability, providerId, capability === 'audioGallery' ? 'piano' : 'nature', secret);
        const response = providerId === 'pixabay' ? await fetchPixabay(target.url)
          : await fetch(target.url, { headers: target.headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(await stockResponseError(providerId, response));
        await response.body?.cancel();
      } else if (gpuWorker) {
        const base = (connectionUrl ?? '').replace(/\/$/, '');
        const response = await fetch(`${base}/health`, {
          headers: secret ? { Authorization: `Bearer ${secret}` } : {},
          redirect: 'error',
          signal: AbortSignal.timeout(10000)
        });
        const bodyData = response.ok ? (await response.json().catch(() => null)) as { ok?: boolean } | null : null;
        if (!response.ok) throw new Error(`http_${response.status}`);
        if (!bodyData?.ok) throw new Error('invalid_response');
      } else if (nativeCheck) {
        const response = await fetch(nativeCheck.base + nativeCheck.path, {
          headers: { Authorization: `Bearer ${secret}` }, redirect: 'error', signal: AbortSignal.timeout(10000)
        });
        const ok = response.ok;
        await response.body?.cancel();
        if (!ok) throw new Error(`http_${response.status}`);
      } else if (capability === 'transcription' && providerId === 'elevenlabs') {
        await listCreationModels(connectionUrl!, secret);
      } else if (draft) {
        const models = await listCreationModels(connectionUrl!, secret);
        if (draft.model && !models.includes(draft.model)) throw new Error('model_missing');
      } else {
        if (elevenLabs && !config?.model) await listCreationModels(connectionUrl!, secret);
        else await testCreationConnection(connectionUrl!, secret, config?.model ?? '');
      }
    } catch (error) {
      status = 'failed';
      reason = connectionFailure(error);
    }
    if (draft) {
      await this.prisma.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'creation_channel.draft_tested', entityType: 'SystemSetting', metadata: { capability, providerId, status, reason } } });
      return { status, reason };
    }
    const value = { digest: configDigest({ ...config, encryptedKey }), status, testedAt: new Date().toISOString() };
    await this.prisma.$transaction(async tx => {
      await tx.systemSetting.upsert({ where: { scope_key: { scope, key: `${key}.test` } }, create: { workspaceId, scope, key: `${key}.test`, value }, update: { value } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'creation_channel.tested', entityType: 'SystemSetting', metadata: { capability, providerId, status, reason } } });
    });
    return { status, reason, channels: (await this.list(req, workspaceId)).channels };
  }

  @Get('gallery/search')
  async search(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query('q') query: string, @Query('capability') requestedCapability = 'gallery') {
    if (!query?.trim() || query.length > 200) throw new BadRequestException('Provide a search query of up to 200 characters.');
    const capability = capabilityIds.includes(requestedCapability as typeof capabilityIds[number]) ? requestedCapability as typeof capabilityIds[number] : 'gallery';
    if (!stockCapabilities.includes(capability)) throw new BadRequestException('This capability does not support stock search.');
    const config = await this.list(req, workspaceId);
    const available = config.channels.filter(channel => channel.capability === capability && channel.isEnabled && channel.credentialAvailable);
    if (!available.length) throw new BadRequestException('Configure and enable at least one stock source first.');
    const q = encodeURIComponent(query.trim());
    const settings = await this.prisma.systemSetting.findMany({ where: { workspaceId,
      OR: [{ key: { startsWith: `creation_channel.${capability}.` } }, { key: { in: pixabayCredentialKeys } }]
    } });
    const values = new Map(settings.map(row => [row.key, row.value]));
    const settled = await Promise.allSettled(available.map(async channel => {
      const encryptedKey = storedChannelKey(values, `creation_channel.${capability}.${channel.id}`);
      let key: string | undefined;
      try { key = encryptedKey ? decryptCreationKey(encryptedKey) : process.env[channel.credentialEnv]; }
      catch { throw new Error(`${channel.name}: credential unavailable.`); }
      if (!key) throw new Error(`${channel.name}: credential unavailable.`);
      const target = getSearchTarget(capability, channel.id, q, key);
      const response = await (channel.id === 'pixabay' ? fetchPixabay(target.url)
        : fetch(target.url, { headers: target.headers, redirect: 'error', signal: AbortSignal.timeout(12000) }))
        .catch(() => { throw new Error(`${channel.name}: connection failed.`); });
      if (!response.ok) {
        const reason = await stockResponseError(channel.id, response);
        throw new Error(`${channel.name}: ${reason === 'pixabay_invalid_api_key' ? 'invalid or missing API key' : `HTTP ${response.status}`}`);
      }
      const data = await response.json() as Record<string, unknown>;
      const items = (data.photos ?? data.hits ?? data.videos ?? data.results ?? []) as Array<Record<string, unknown>>;
      return items.map(item => normalizeSearchResult(item, channel.id, channel.name, capability));
    }));
    const results = settled.flatMap(result => result.status === 'fulfilled' ? result.value : []);
    const failures = settled.flatMap((result, index) => result.status === 'rejected' ? [{ providerId: available[index].id, message: result.reason instanceof Error ? result.reason.message : 'Search failed.' }] : []);
    if (!results.length && failures.length === available.length) throw new BadRequestException(failures.map(failure => failure.message).join('; '));
    const deduplicated = new Map<string, (typeof results)[number]>();
    for (const result of results) {
      const key = result.sourceUrl ? normalizeSourceUrl(result.sourceUrl) : `${result.providerId}:${result.id}`;
      if (!deduplicated.has(key)) deduplicated.set(key, result);
    }
    return { providerIds: available.map(channel => channel.id), failures, results: [...deduplicated.values()] };
  }

  @Patch(':capability/route')
  async saveRoute(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('capability') capability: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    if (!capabilityIds.includes(capability as typeof capabilityIds[number])) throw new BadRequestException('Unknown creation capability.');
    const input = parseBody(routeSchema, body);
    const providers = creationChannels.filter(channel => channel.capability === capability);
    const validIds = new Set<string>(providers.map(channel => channel.id));
    const isStock = stockCapabilities.includes(capability);
    if (isStock && input.strategy !== 'parallel') throw new BadRequestException('Stock sources must use parallel search.');
    if (!isStock && input.strategy === 'parallel') throw new BadRequestException('Generation capabilities use a single primary channel with optional fallback.');
    if (input.primaryProviderId && !validIds.has(input.primaryProviderId)) throw new BadRequestException('Unknown primary channel.');
    if ([...input.fallbackProviderIds, ...input.enabledProviderIds].some(providerId => !validIds.has(providerId))) throw new BadRequestException('Unknown channel in route.');
    if (!isStock && input.fallbackProviderIds.includes(input.primaryProviderId ?? '')) throw new BadRequestException('The primary channel cannot also be a fallback.');
    if (isStock && input.enabledProviderIds.some(providerId => !validIds.has(providerId))) throw new BadRequestException('Unknown stock source.');

    const routeKey = `creation_channel.${capability}.default`;
    const scope = `workspace:${workspaceId}`;
    const route: RouteConfig = isStock
      ? { strategy: 'parallel', enabledProviderIds: [...new Set(input.enabledProviderIds)] }
      : { strategy: input.strategy, providerId: input.primaryProviderId, primaryProviderId: input.primaryProviderId, fallbackProviderIds: input.strategy === 'fallback' ? [...new Set(input.fallbackProviderIds)] : [] };
    await this.prisma.$transaction(async tx => {
      await tx.systemSetting.upsert({ where: { scope_key: { scope, key: routeKey } }, create: { workspaceId, scope, key: routeKey, value: route }, update: { value: route } });
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'creation_channel.route_updated', entityType: 'SystemSetting', metadata: { capability, strategy: route.strategy, primaryProviderId: route.primaryProviderId ?? null, fallbackProviderIds: route.fallbackProviderIds ?? [], enabledProviderIds: route.enabledProviderIds ?? [] } } });
    });
    return this.list(req, workspaceId);
  }

  @Patch(':capability')
  async save(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Param('capability') capability: string, @Body() body: unknown) {
    const session = await this.auth.requireSession(req);
    await this.access.requireRole(session.userId, workspaceId, ['owner', 'admin']);
    const input = parseBody(inputSchema, body);
    if (!capabilityIds.includes(capability as typeof capabilityIds[number]) || !creationChannels.some(c => c.capability === capability && c.id === input.providerId)) throw new BadRequestException('Unknown creation channel.');
    const channel = creationChannels.find(c => c.capability === capability && c.id === input.providerId)!;
    const supportsStoredCredentials = generationCapabilities.includes(capability) || stockCapabilities.includes(capability);
    if (input.apiKey && !supportsStoredCredentials) throw new BadRequestException('Stored credentials are supported for generation and stock channels.');
    if (input.url && generationCapabilities.includes(capability)) {
      const url = new URL(input.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.port && url.port !== '443')) throw new BadRequestException('Use an HTTPS API base URL without credentials, query or fragment.');
    }
    if (input.credentialEnv !== channel.credentialEnv) throw new BadRequestException('Use the registered credential reference for this channel.');
    const key = `creation_channel.${capability}.${input.providerId}`;
    if (input.defaultVoiceId !== undefined && (capability !== 'voice' || input.providerId !== 'elevenlabs')) {
      throw new BadRequestException('Default voice is supported for ElevenLabs.');
    }
    let verifiedVoice: ChannelConfig['defaultVoice'];
    let verifiedKey: string | undefined;
    if (input.defaultVoiceId) {
      if (!isElevenLabsModelEndpoint(input.url)) throw new BadRequestException('invalid_url');
      const rows = await this.prisma.systemSetting.findMany({ where: { workspaceId, key } });
      verifiedKey = (rows.find(row => row.key === key)?.value as ChannelConfig | undefined)?.encryptedKey;
      try {
        const secret = input.apiKey || (verifiedKey ? decryptCreationKey(verifiedKey) : process.env.ELEVENLABS_API_KEY);
        if (!secret) throw new Error('missing_key');
        const { voices } = await listElevenLabsVoices(secret, { id: input.defaultVoiceId });
        verifiedVoice = voices.find(voice => voice.id === input.defaultVoiceId);
      } catch (error) { throw new BadRequestException(connectionFailure(error)); }
      if (!verifiedVoice) throw new BadRequestException('voice_unavailable');
    }
    await this.prisma.$transaction(async tx => {
      const scope = `workspace:${workspaceId}`;
      const previous = await tx.systemSetting.findMany({ where: { workspaceId, key } });
      const previousConfig = previous.find(row => row.key === key)?.value as ChannelConfig | undefined;
      if (verifiedVoice && !input.apiKey && verifiedKey !== previousConfig?.encryptedKey) throw new BadRequestException('voice_credentials_changed');
      const encryptedKey = input.apiKey ? encryptCreationKey(input.apiKey) : previousConfig?.encryptedKey;
      const defaultVoice = input.defaultVoiceId === undefined ? previousConfig?.defaultVoice : verifiedVoice;
      const value = { name: input.name, url: input.url, model: input.model, credentialEnv: input.credentialEnv,
        ...(encryptedKey ? { encryptedKey } : {}), ...(defaultVoice ? { defaultVoice } : {}) };
      await tx.systemSetting.upsert({ where: { scope_key: { scope, key } }, create: { workspaceId, scope, key, value }, update: { value } });
      if (input.makeDefault) {
        const routeKey = `creation_channel.${capability}.default`;
        const route: RouteConfig = { providerId: input.providerId, primaryProviderId: input.providerId, strategy: 'single', fallbackProviderIds: [] };
        await tx.systemSetting.upsert({ where: { scope_key: { scope, key: routeKey } }, create: { workspaceId, scope, key: routeKey, value: route }, update: { value: route } });
      }
      await tx.auditEvent.create({ data: { workspaceId, actorUserId: session.userId, action: 'creation_channel.configured', entityType: 'SystemSetting', metadata: { capability, providerId: input.providerId, makeDefault: input.makeDefault } } });
    });
    return this.list(req, workspaceId);
  }
}

function getSearchTarget(capability: string, providerId: string, query: string, key: string): SearchTarget {
  if (capability === 'videoGallery') {
    if (providerId === 'pexels') return { url: `https://api.pexels.com/videos/search?query=${query}&per_page=12`, headers: { Authorization: key } };
    if (providerId === 'pixabay') return { url: `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${query}&per_page=12`, headers: {} };
  }
  if (capability === 'audioGallery' || providerId === 'freesound') return { url: `https://freesound.org/apiv2/search/text/?query=${query}&page_size=12&fields=id,name,url,previews,username,license`, headers: { Authorization: `Token ${key}` } };
  if (providerId === 'pexels') return { url: `https://api.pexels.com/v1/search?query=${query}&per_page=12`, headers: { Authorization: key } };
  if (providerId === 'pixabay') return { url: `https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${query}&per_page=12`, headers: {} };
  if (providerId === 'unsplash') return { url: `https://api.unsplash.com/search/photos?query=${query}&per_page=12`, headers: { Authorization: `Client-ID ${key}` } };
  throw new BadRequestException(`Unsupported stock source: ${providerId}`);
}

function normalizeSearchResult(item: Record<string, unknown>, providerId: string, providerName: string, capability: string) {
  const src = item.src as Record<string, string> | undefined;
  const urls = item.urls as Record<string, string> | undefined;
  const links = item.links as Record<string, string> | undefined;
  const previews = item.previews as Record<string, string> | undefined;
  const video = Array.isArray(item.videos) ? item.videos[0] as Record<string, unknown> | undefined : undefined;
  const videoFile = video?.video_files && Array.isArray(video.video_files) ? video.video_files[0] as Record<string, unknown> | undefined : undefined;
  const user = item.user as Record<string, unknown> | undefined;
  const imageUrl = src?.medium ?? urls?.small ?? (typeof item.previewURL === 'string' ? item.previewURL : undefined);
  const videoVariants = item.videos as Record<string, { url?: string }> | undefined;
  const videoUrl = typeof videoFile?.link === 'string' ? videoFile.link : typeof videoVariants?.medium?.url === 'string' ? videoVariants.medium.url : undefined;
  const sourceUrl = links?.html ?? item.url ?? item.pageURL;
  return {
    id: String(item.id),
    providerId,
    providerName,
    mediaType: capability === 'videoGallery' ? 'video' : capability === 'audioGallery' || providerId === 'freesound' ? 'audio' : 'image',
    title: String(item.alt ?? item.name ?? item.description ?? ''),
    previewUrl: imageUrl ?? (typeof previews?.['preview-hq-mp3'] === 'string' ? previews['preview-hq-mp3'] : videoUrl),
    sourceUrl: typeof sourceUrl === 'string' ? sourceUrl : undefined,
    author: item.photographer ?? user?.name ?? item.username,
    license: item.license ?? null
  };
}

function normalizeSourceUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return value;
  }
}
