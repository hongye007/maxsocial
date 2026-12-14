import { createHash } from 'node:crypto';
import { creationChannels } from '@maxsocial/shared';
import type { PrismaService } from '../prisma.service.js';

export type RouteConfig = { providerId?: string; primaryProviderId?: string; strategy?: 'single' | 'fallback' | 'parallel'; fallbackProviderIds?: string[]; enabledProviderIds?: string[] };

export type ChannelConfig = { name?: string; url?: string; model?: string; credentialEnv?: string; encryptedKey?: string; defaultVoice?: { id: string; name: string } };
export const pixabayCredentialKeys = ['creation_channel.imageGallery.pixabay', 'creation_channel.videoGallery.pixabay', 'creation_channel.gallery.pixabay'];
export const elevenLabsCredentialKeys = ['creation_channel.transcription.elevenlabs', 'creation_channel.voice.elevenlabs'];

export function storedChannelKey(values: ReadonlyMap<string, unknown>, key: string): string | undefined {
  const stored = (candidate: string) => (values.get(candidate) as ChannelConfig | undefined)?.encryptedKey;
  if (stored(key)) return stored(key);
  if (pixabayCredentialKeys.includes(key)) return pixabayCredentialKeys.map(stored).find(Boolean);
  if (key === 'creation_channel.transcription.elevenlabs') return stored('creation_channel.voice.elevenlabs');
  return undefined;
}

export const configDigest = ({ defaultVoice: _defaultVoice, ...connection }: ChannelConfig) =>
  createHash('sha256').update(JSON.stringify(connection)).digest('hex');

type SettingsReader = Pick<PrismaService, 'systemSetting'>;

export async function readCreationChannelStatus(db: SettingsReader, workspaceId: string) {
  const settings = await db.systemSetting.findMany({ where: { workspaceId, key: { startsWith: 'creation_channel.' } } });
  const values = new Map(settings.map(setting => [setting.key, setting.value]));
  return creationChannels.map(channel => {
    const key = `creation_channel.${channel.capability}.${channel.id}`;
    const config = values.get(key) as ChannelConfig | undefined;
    const encryptedKey = storedChannelKey(values, key);
    const route = values.get(`creation_channel.${channel.capability}.default`) as RouteConfig | undefined;
    const credentialEnv = config?.credentialEnv ?? channel.credentialEnv;
    const primaryProviderId = route?.primaryProviderId ?? route?.providerId;
    const enabledProviderIds = route?.enabledProviderIds ?? (primaryProviderId ? [primaryProviderId] : []);
    const test = values.get(`${key}.test`) as { digest: string; status: string; testedAt: string } | undefined;
    const currentTest = (config || encryptedKey) && test?.digest === configDigest({ ...config, encryptedKey }) ? test : undefined;
    return {
      ...channel,
      name: config?.name || channel.name,
      providerName: channel.name,
      url: config?.url ?? '',
      credentialEnv,
      model: config?.model ?? '',
      defaultVoice: config?.defaultVoice ?? null,
      configured: Boolean(config),
      credentialAvailable: Boolean(encryptedKey || process.env[channel.credentialEnv]),
      hasSavedKey: Boolean(encryptedKey),
      testStatus: currentTest?.status ?? 'untested',
      testedAt: currentTest?.testedAt ?? null,
      isDefault: primaryProviderId === channel.id,
      isEnabled: enabledProviderIds.includes(channel.id),
      routeStrategy: route?.strategy ?? (channel.capability.endsWith('Gallery') || channel.capability === 'gallery' ? 'parallel' : 'single'),
      fallbackProviderIds: route?.fallbackProviderIds ?? [],
      enabledProviderIds
    };
  });
}

export async function readCreationToolsForCopilot(db: SettingsReader, workspaceId: string) {
  const channels = await readCreationChannelStatus(db, workspaceId);
  return channels
    .filter(channel => channel.configured || channel.isDefault || channel.isEnabled || channel.fallbackProviderIds.includes(channel.id))
    .map(channel => ({
      capability: channel.capability,
      providerId: channel.id,
      providerName: channel.providerName,
      name: channel.name,
      model: channel.model || null,
      ...(channel.defaultVoice ? { defaultVoice: channel.defaultVoice } : {}),
      configured: channel.configured,
      credentialAvailable: channel.credentialAvailable,
      connectionStatus: channel.testStatus,
      isDefault: channel.isDefault,
      isEnabled: channel.isEnabled,
      routeStrategy: channel.routeStrategy,
      fallbackOrder: channel.fallbackProviderIds.indexOf(channel.id) + 1 || null
    }));
}
