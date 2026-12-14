import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildLaunchAgentPlist,
  getLaunchAgentPlistPath,
  installLaunchAgentPlist,
  readLaunchAgentStatus,
  resolveLaunchAgentsDir,
  uninstallLaunchAgentPlist
} from './runtime-launch-agent.js';

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-launch-agent-'));
const launchAgentsDir = join(tempDir, 'LaunchAgents');
const label = 'com.maxsocial.runtime&test<1>';
const env = { MAXSOCIAL_LAUNCH_AGENTS_DIR: launchAgentsDir };
const plistPath = getLaunchAgentPlistPath(label, env);

try {
  assert.equal(resolveLaunchAgentsDir(env), launchAgentsDir);
  assert.equal(plistPath, join(launchAgentsDir, `${label}.plist`));

  const plist = buildLaunchAgentPlist({
    label,
    programArguments: ['/usr/local/bin/node', '/tmp/maxsocial "runtime".js', 'runtime', 'start'],
    workingDirectory: '/tmp/MaxSocial & Fresh',
    environment: {
      API_URL: 'http://localhost:4000?a=1&b=<2>',
      PATH: '/Users/test/.local/bin:/opt/homebrew/bin:/usr/bin:/bin',
      MAXSOCIAL_RUNTIME_CONFIG: join(tempDir, 'runtime.json'),
      EMPTY_VALUE: ''
    },
    standardOutPath: join(tempDir, 'runtime.stdout.log'),
    standardErrorPath: join(tempDir, 'runtime.stderr.log')
  });

  assert.equal(plist.includes(label), false);
  assert.equal(plist.includes('<string>com.maxsocial.runtime&amp;test&lt;1&gt;</string>'), true);
  assert.equal(plist.includes('/tmp/maxsocial &quot;runtime&quot;.js'), true);
  assert.equal(plist.includes('http://localhost:4000?a=1&amp;b=&lt;2&gt;'), true);
  assert.equal(plist.includes('/Users/test/.local/bin:/opt/homebrew/bin:/usr/bin:/bin'), true);
  assert.equal(plist.includes('EMPTY_VALUE'), false);
  assert.equal(plist.includes('<key>RunAtLoad</key>'), true);
  assert.equal(plist.includes('<key>KeepAlive</key>'), true);
  assert.match(plist, /<key>WorkingDirectory<\/key>\s*<string>\/tmp\/MaxSocial &amp; Fresh<\/string>/);

  await installLaunchAgentPlist(plistPath, plist);
  assert.deepEqual(await readLaunchAgentStatus(plistPath), { installed: true, plistPath });
  assert.equal(await readFile(plistPath, 'utf8'), plist);

  await uninstallLaunchAgentPlist(plistPath);
  assert.deepEqual(await readLaunchAgentStatus(plistPath), { installed: false, plistPath });

  assert.throws(() => getLaunchAgentPlistPath('bad/label', env), /path separators/);
  assert.throws(() => buildLaunchAgentPlist({ programArguments: [] }), /cannot be empty/);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime launch agent tests passed');
