import type { Prisma } from '@maxsocial/db';
import { readEffectiveRuntimeCapabilities, runtimeCanClaimPreferredProvider } from '../local-runtime/local-runtime.service.js';

export const productionProviders = {
  voiceover: 'doubao_voice',
  render: 'hyperframes',
  media_pipeline: 'openmontage'
} as const;

export type ProductionKind = keyof typeof productionProviders;

export function assessProductionRuntimes(
  runtimes: Array<{
    id: string; name: string; status: string; disabledAt: Date | null;
    lastHeartbeatAt: Date | null; capabilities: Prisma.JsonValue; providerManifest: Prisma.JsonValue | null;
  }>,
  kind: ProductionKind,
  now = Date.now()
) {
  const providerId = productionProviders[kind];
  const candidates = runtimes.map((runtime) => {
    const fresh = runtime.lastHeartbeatAt !== null && now - runtime.lastHeartbeatAt.getTime() <= 120_000;
    const available = runtime.status === 'online' && !runtime.disabledAt && fresh;
    const compatible = readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes('task_lease_v1');
    const capable = readEffectiveRuntimeCapabilities(runtime.capabilities, runtime.providerManifest).includes(kind);
    const manifest = Array.isArray(runtime.providerManifest) ? runtime.providerManifest : [];
    const provider = manifest.find((entry) => entry && typeof entry === 'object' && !Array.isArray(entry) && entry.providerId === providerId);
    const credentialsReady = provider && typeof provider === 'object' && !Array.isArray(provider)
      ? provider.credentialMode !== 'local_env' || provider.credentialAvailable === true : false;
    const configured = runtimeCanClaimPreferredProvider(runtime, providerId) && credentialsReady;
    return {
      id: runtime.id, name: runtime.name,
      ready: Boolean(available && capable && configured && compatible),
      reason: !available ? 'offline_or_stale' : !compatible ? 'runtime_upgrade_required' : !capable ? 'missing_capability' : !configured ? 'provider_unconfigured' : 'ready'
    };
  });
  return { providerId, ready: candidates.some((runtime) => runtime.ready), runtimes: candidates };
}
