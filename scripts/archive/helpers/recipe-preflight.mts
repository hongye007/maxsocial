import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runRuntimeTick } from '../../../apps/runtime-cli/src/runtime-runner.js';
import type { RuntimeConfig } from '../../../apps/runtime-cli/src/config.js';
import type { RuntimeProviderManifestEntry } from '../../../apps/runtime-cli/src/runtime-client.js';

// Existing production/recovery smokes must satisfy the same gate as the work UI.
// Inspections have no render artifacts and are not counted as production executions.
export async function prepareRecipeFixture(input: { api: string; token: string; workspaceId: string; projectId: string; directory: string; config: RuntimeConfig; providers: RuntimeProviderManifestEntry[]; artifactRoot: string }) {
  const response = await fetch(`${input.api}/workspaces/${input.workspaceId}/content-projects/${input.projectId}/preparation-checks`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${input.token}` }, body: JSON.stringify({ preparedProjectDirectory: input.directory, requestKey: randomUUID() }) });
  assert.equal(response.status, 201, await response.clone().text());
  const check = await response.json();
  const previous = process.env.MAXSOCIAL_RUNTIME_ARTIFACTS;
  process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = input.artifactRoot;
  try { assert.equal((await runRuntimeTick(input.config, { providerManifest: input.providers })).status, 'completed'); }
  finally { if (previous === undefined) delete process.env.MAXSOCIAL_RUNTIME_ARTIFACTS; else process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = previous; }
  const read = await fetch(`${input.api}/workspaces/${input.workspaceId}/content-projects/${input.projectId}/production-preflight`, { headers: { authorization: `Bearer ${input.token}` } });
  const record = (await read.json()).preparationChecks.find((entry: { id: string }) => entry.id === check.id);
  assert.equal(record?.result?.preparation?.ready, true, JSON.stringify(record?.result));
  return check.id as string;
}
