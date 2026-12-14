import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { upsertLocalProviderConfig } from './provider-config.js';
import { createRuntimeDoctorReport } from './runtime-doctor.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-doctor-'));
const previousEnv = {
  MAXSOCIAL_HOME: process.env.MAXSOCIAL_HOME,
  MAXSOCIAL_RUNTIME_CONFIG: process.env.MAXSOCIAL_RUNTIME_CONFIG,
  MAXSOCIAL_PROVIDER_CONFIG: process.env.MAXSOCIAL_PROVIDER_CONFIG,
  MAXSOCIAL_RUNTIME_LOG: process.env.MAXSOCIAL_RUNTIME_LOG,
  MAXSOCIAL_RUNTIME_PID: process.env.MAXSOCIAL_RUNTIME_PID,
  MAXSOCIAL_ARTIFACT_DIR: process.env.MAXSOCIAL_ARTIFACT_DIR,
  MAXSOCIAL_LAUNCH_AGENTS_DIR: process.env.MAXSOCIAL_LAUNCH_AGENTS_DIR,
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  DOUBAO_API_KEY: process.env.DOUBAO_API_KEY
};

try {
  process.env.MAXSOCIAL_HOME = tempDir;
  process.env.MAXSOCIAL_RUNTIME_CONFIG = join(tempDir, 'runtime.json');
  process.env.MAXSOCIAL_PROVIDER_CONFIG = join(tempDir, 'providers.json');
  process.env.MAXSOCIAL_RUNTIME_LOG = join(tempDir, 'runtime.log');
  process.env.MAXSOCIAL_RUNTIME_PID = join(tempDir, 'runtime.pid');
  process.env.MAXSOCIAL_ARTIFACT_DIR = join(tempDir, 'artifacts');
  process.env.MAXSOCIAL_LAUNCH_AGENTS_DIR = join(tempDir, 'LaunchAgents');
  process.env.PATH = '';
  process.env.HOME = tempDir;
  delete process.env.DOUBAO_API_KEY;

  await upsertLocalProviderConfig({
    providerId: 'doubao_voice',
    credentialMode: 'local_env',
    credentialEnv: 'DOUBAO_API_KEY',
    settings: {
      voice: 'zh_male_liufei_uranus_bigtts'
    }
  });

  const report = await createRuntimeDoctorReport();
  const reportText = JSON.stringify(report);

  assert.equal(report.providerConfigExists, true);
  assert.equal(report.providerSummary.providerSummaryStatus, 'incomplete');
  assert.equal(report.providerSummary.configuredProviderCount, 1);
  assert.deepEqual(report.providerSummary.configuredProviderIds, ['doubao_voice']);
  assert.deepEqual(report.providerSummary.missingCredentialProviderIds, ['doubao_voice']);
  assert.equal(reportText.includes('zh_male_liufei_uranus_bigtts'), false);
  assert.deepEqual(report.renderEngines.map(e => [e.id, e.mode, e.defaultEngine]), [
    ['html-player', 'builtin', true]
  ]);
  assert.ok(report.renderEngines.find(e => e.id === 'html-player')?.licenseNote.includes('MIT'));
} finally {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime doctor tests passed');
