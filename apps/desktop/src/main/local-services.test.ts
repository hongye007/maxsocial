import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateLocalProfile } from './local-services';
import { contentRoot, prepareContentRoot, validateContentRootChange } from './content-root';
const profile = { node: '/node', project: '/project', environmentFile: '/private/env.json', apiUrl: 'http://127.0.0.1:4000', webUrl: 'http://127.0.0.1:3000', postgresContainer: 'maxsocial-local', docker: '/docker' };
assert.equal(validateLocalProfile(profile).webUrl, profile.webUrl);
for (const bad of [{ ...profile, apiUrl: 'https://example.com' }, { ...profile, node: 'node' }, { ...profile, postgresContainer: 'other-project' }, { ...profile, webUrl: profile.apiUrl }, { ...profile, runtimeEnvironment: { DATABASE_URL: 'secret' } }]) assert.throws(() => validateLocalProfile(bad));
assert.doesNotThrow(() => validateLocalProfile({ ...profile, runtimeEnvironment: { MAXSOCIAL_RECIPE_PROJECT_ROOT: '/trusted/projects' } }));
assert.doesNotThrow(() => validateLocalProfile({ ...profile, outboundProxy: 'http://127.0.0.1:7892' }));
assert.doesNotThrow(() => validateLocalProfile({ ...profile, outboundProxy: '' }));
for (const outboundProxy of ['ftp://proxy.example.com', 'http://user:password@127.0.0.1:7892']) assert.throws(() => validateLocalProfile({ ...profile, outboundProxy }));
console.log('desktop profile validates local proxy settings and rejects unsafe URLs');

const temp = await mkdtemp(join(tmpdir(), 'maxsocial-content-root-'));
const originalEnvironment = process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
delete process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
try {
  const environmentFile = join(temp, 'environment.json');
  const documents = join(temp, 'Documents');
  const defaultPath = join(documents, 'MaxSocial');
  const oldPath = join(temp, '.maxsocial', 'server-artifacts');
  const selected = join(temp, 'selected');
  await writeFile(environmentFile, '{}');
  const fresh = await contentRoot({ environmentFile }, documents, temp);
  assert.deepEqual(fresh, { source: 'default', value: defaultPath });
  await assert.rejects(stat(defaultPath), { code: 'ENOENT' });
  await prepareContentRoot(fresh);
  assert.ok((await stat(defaultPath)).isDirectory());

  await mkdir(oldPath, { recursive: true });
  assert.deepEqual(await contentRoot({ environmentFile }, documents, temp), fresh);
  const existing = join(oldPath, 'existing.mp4');
  await writeFile(existing, 'legacy bytes');
  assert.deepEqual(await contentRoot({ environmentFile }, documents, temp), { value: oldPath, source: 'legacy' });
  assert.deepEqual(await contentRoot({ environmentFile, newContentStore: true }, documents, temp), fresh);
  await assert.rejects(validateContentRootChange(oldPath, defaultPath), /empty/);
  assert.equal(await readFile(existing, 'utf8'), 'legacy bytes');

  await writeFile(environmentFile, JSON.stringify({ MAXSOCIAL_SERVER_ARTIFACT_DIR: oldPath }));
  const custom = await contentRoot({ environmentFile, storagePath: selected }, documents, temp);
  assert.deepEqual(custom, { source: 'configured', value: selected });
  await assert.rejects(prepareContentRoot(custom), /unavailable/);
  await assert.rejects(stat(selected), { code: 'ENOENT' });
  assert.deepEqual(await contentRoot({ environmentFile }, documents, temp), { value: oldPath, source: 'configured' });
} finally {
  if (originalEnvironment !== undefined) process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR = originalEnvironment;
  await rm(temp, { recursive: true, force: true });
}
