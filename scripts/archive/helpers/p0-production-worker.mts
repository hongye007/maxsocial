// Separate processes prove that recovery uses the persisted output journal.
import { appendFile, readFile } from 'node:fs/promises';
import { runRuntimeTick } from '../../../apps/runtime-cli/src/runtime-runner.js';
import { executeRuntimeTask } from '../../../apps/runtime-cli/src/runtime-executor.js';
import { RuntimeClient } from '../../../apps/runtime-cli/src/runtime-client.js';
const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
process.env.MAXSOCIAL_RUNTIME_ARTIFACTS = input.artifactRoot;
process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT = input.directory;
const result = await runRuntimeTick(input.config, {
  client: new RuntimeClient(input.proxyUrl, 1500), providerManifest: input.providers,
  execute: async (task, options) => {
    if (input.recoveryOnly) throw new Error('Acceptance forbids re-execution during checkpoint recovery.');
    await appendFile(input.counterFile, `${task.id}:${process.pid}\n`);
    return executeRuntimeTask(task, options);
  }
});
console.log(JSON.stringify(result));
