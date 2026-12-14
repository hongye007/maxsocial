import type { LocalCliProviderId } from '@maxsocial/shared';

export type LocalProviderId =
  | LocalCliProviderId
  | 'doubao_voice'
  | 'hyperframes'
  | 'openmontage';
export type LocalProviderKind = 'cli_agent' | 'voice' | 'render' | 'media_pipeline';
export type LocalCredentialMode = 'none' | 'local_env';

export interface LocalProviderDefinition {
  id: LocalProviderId;
  name: string;
  kind: LocalProviderKind;
  capabilities: string[];
  credentialModes: LocalCredentialMode[];
  defaultCredentialEnv?: string;
  summary: string;
}

const localProviderDefinitions: LocalProviderDefinition[] = [
  {
    id: 'codex_cli',
    name: 'Codex CLI',
    kind: 'cli_agent',
    capabilities: ['local_cli_agent'],
    credentialModes: ['none'],
    summary: 'Discovered local Codex CLI executor for text agent tasks.'
  },
  {
    id: 'claude_cli',
    name: 'Claude Code',
    kind: 'cli_agent',
    capabilities: ['local_cli_agent'],
    credentialModes: ['none'],
    summary: 'Discovered local Claude Code executor for text agent tasks.'
  },
  {
    id: 'opencode_cli',
    name: 'OpenCode',
    kind: 'cli_agent',
    capabilities: ['local_cli_agent'],
    credentialModes: ['none'],
    summary: 'Discovered local OpenCode executor for text agent tasks.'
  },
  {
    id: 'antigravity_cli',
    name: 'Antigravity CLI',
    kind: 'cli_agent',
    capabilities: ['local_cli_agent'],
    credentialModes: ['none'],
    summary: 'Google Antigravity CLI (agy) for text agent tasks using its local sign-in.'
  },
  {
    id: 'doubao_voice',
    name: 'Doubao Voice',
    kind: 'voice',
    capabilities: ['voiceover'],
    credentialModes: ['local_env'],
    defaultCredentialEnv: 'DOUBAO_API_KEY',
    summary: 'Local Doubao TTS adapter for /api/v3/tts/unidirectional with speaker zh_male_liufei_uranus_bigtts.'
  },
  {
    id: 'hyperframes',
    name: 'HyperFrames',
    kind: 'render',
    capabilities: ['render'],
    credentialModes: ['none'],
    summary: 'Local HyperFrames CLI render adapter, guarded by an explicit real-render environment gate.'
  },
  {
    id: 'openmontage',
    name: 'OpenMontage',
    kind: 'media_pipeline',
    capabilities: ['media_pipeline'],
    credentialModes: ['none', 'local_env'],
    summary: 'Local media pipeline provider reference for future OpenMontage orchestration.'
  }
];

export function listLocalProviderDefinitions(): LocalProviderDefinition[] {
  return localProviderDefinitions.map((provider) => ({ ...provider }));
}

export function getLocalProviderDefinition(providerId: string): LocalProviderDefinition | null {
  return localProviderDefinitions.find((provider) => provider.id === providerId) ?? null;
}
