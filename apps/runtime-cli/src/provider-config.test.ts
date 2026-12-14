import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  loadLocalProviderConfig,
  createRuntimeProviderManifest,
  summarizeRuntimeProviderManifest,
  resolveProviderConfigPath,
  testLocalProviderConfig,
  toLocalProviderStatus,
  upsertLocalExecutorProfile,
  upsertLocalProviderConfig
} from './provider-config.js';
import { getLocalProviderDefinition, listLocalProviderDefinitions } from './provider-registry.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-provider-config-'));
const runtimeConfigPath = join(tempDir, 'runtime.json');
const providerConfigPath = join(tempDir, 'providers.json');

try {
  assert.equal(resolveProviderConfigPath({ MAXSOCIAL_PROVIDER_CONFIG: providerConfigPath }), providerConfigPath);
  assert.equal(
    resolveProviderConfigPath({ MAXSOCIAL_RUNTIME_CONFIG: runtimeConfigPath }),
    join(tempDir, 'providers.json')
  );

  const providers = listLocalProviderDefinitions();
  assert.ok(providers.some((provider) => provider.id === 'doubao_voice'));
  assert.equal(getLocalProviderDefinition('hyperframes')?.kind, 'render');
  assert.equal(getLocalProviderDefinition('missing'), null);

  const fakeBinDir = join(tempDir, 'bin');
  await mkdir(fakeBinDir);
  const fakeCodexPath = join(fakeBinDir, 'codex');
  await writeFile(fakeCodexPath, `#!${process.execPath}\nconsole.log("codex-cli auto-profile-test");\n`);
  await chmod(fakeCodexPath, 0o755);

  const autoManifest = createRuntimeProviderManifest(await loadLocalProviderConfig(join(tempDir, 'missing.json')), {
    PATH: fakeBinDir
  }).find((provider) => provider.providerId === 'codex_cli');
  assert.equal(autoManifest?.configured, true);
  assert.equal(autoManifest?.profiles?.[0]?.id, 'auto_codex_cli');
  assert.equal(autoManifest?.profiles?.[0]?.isDefault, true);
  assert.equal(autoManifest?.profiles?.[0]?.commandName, 'codex');

  const saved = await upsertLocalProviderConfig(
    {
      providerId: 'doubao_voice',
      credentialMode: 'local_env',
      credentialEnv: 'DOUBAO_API_KEY',
      settings: {
        voice: 'zh_female',
        format: 'wav'
      }
    },
    providerConfigPath
  );

  assert.equal(saved.providers.doubao_voice.credentialEnv, 'DOUBAO_API_KEY');
  assert.equal(saved.providers.doubao_voice.settings.voice, 'zh_female');

  const profileSaved = await upsertLocalExecutorProfile(
    {
      id: 'chief_editor_codex',
      displayName: 'Chief Editor Codex',
      providerId: 'codex_cli',
      commandName: 'codex',
      fixedArgs: ['--config', 'model="gpt-5"'],
      enabled: true,
      isDefault: true
    },
    providerConfigPath
  );
  assert.equal(profileSaved.executorProfiles.chief_editor_codex.commandName, 'codex');
  assert.deepEqual(profileSaved.executorProfiles.chief_editor_codex.fixedArgs, ['--config', 'model="gpt-5"']);

  const raw = await readFile(providerConfigPath, 'utf8');
  assert.equal(raw.includes('secret-value'), false);
  assert.equal(raw.includes('DOUBAO_API_KEY'), true);

  const loaded = await loadLocalProviderConfig(providerConfigPath);
  assert.equal(loaded.executorProfiles.chief_editor_codex.isDefault, true);

  const manifestWithProfile = createRuntimeProviderManifest(loaded, {
    PATH: process.env.PATH ?? ''
  }).find((provider) => provider.providerId === 'codex_cli');
  assert.equal(manifestWithProfile?.profiles?.[0]?.id, 'chief_editor_codex');
  assert.equal(manifestWithProfile?.profiles?.[0]?.commandName, 'codex');
  assert.deepEqual(manifestWithProfile?.profiles?.[0]?.fixedArgs, ['--config', 'model="gpt-5"']);

  const status = toLocalProviderStatus('doubao_voice', loaded, {
    DOUBAO_API_KEY: 'secret-value'
  });

  assert.equal(status.providerId, 'doubao_voice');
  assert.equal(status.configured, true);
  assert.equal(status.credentialMode, 'local_env');
  assert.equal(status.credentialEnv, 'DOUBAO_API_KEY');
  assert.equal(status.credentialAvailable, true);
  assert.equal(JSON.stringify(status).includes('secret-value'), false);

  const missingEnvResult = testLocalProviderConfig('doubao_voice', loaded, {});
  assert.equal(missingEnvResult.ok, false);
  assert.equal(missingEnvResult.checks.some((check) => check.id === 'credential_env_present' && !check.ok), true);
  const missingEnvManifest = summarizeRuntimeProviderManifest(createRuntimeProviderManifest(loaded, {}), true);
  assert.equal(missingEnvManifest.providerSummaryStatus, 'incomplete');
  assert.deepEqual(missingEnvManifest.configuredProviderIds, ['doubao_voice']);
  assert.deepEqual(missingEnvManifest.missingCredentialProviderIds, ['doubao_voice']);

  const presentEnvResult = testLocalProviderConfig('doubao_voice', loaded, {
    DOUBAO_API_KEY: 'secret-value'
  });
  assert.equal(presentEnvResult.ok, true);
  assert.equal(JSON.stringify(presentEnvResult).includes('secret-value'), false);
  const presentEnvManifest = summarizeRuntimeProviderManifest(
    createRuntimeProviderManifest(loaded, { DOUBAO_API_KEY: 'secret-value' }),
    true
  );
  assert.equal(presentEnvManifest.providerSummaryStatus, 'ready');
  assert.deepEqual(presentEnvManifest.configuredProviderIds, ['doubao_voice']);
  assert.deepEqual(presentEnvManifest.missingCredentialProviderIds, []);

  assert.throws(
    () => toLocalProviderStatus('unknown_provider', loaded, {}),
    /Unknown local provider/
  );
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('provider config tests passed');
