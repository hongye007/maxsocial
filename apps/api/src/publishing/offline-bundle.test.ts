import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { extract } from 'tar';
import { buildOfflineBundle, fileDigest, offlineExportDirectory } from './offline-bundle.js';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
const root = await mkdtemp(join(tmpdir(), 'offline-bundle-test-'));
const original = process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR = join(root, 'managed');
const run = promisify(execFile);
try {
  const file = managedArtifactPath('workspace', 'artifact'); await mkdir(join(root, 'managed/workspace'), { recursive: true }); await writeFile(file, 'real bytes');
  const source = { path: 'media/final.mp4', artifactId: 'artifact', ...await fileDigest(file) };
  const bundle = await buildOfflineBundle('workspace', 'export', { packageId: 'package', businessReleaseComplete: false }, [source], { 'platforms/youtube/title.txt': '中文标题' });
  const independent = join(root, 'independent'); await mkdir(independent);
  await extract({ cwd: independent, file: join(offlineExportDirectory('workspace', 'export'), 'handoff.tar') });
  await rm(join(root, 'managed'), { recursive: true }); // Validator cannot access source bytes or server.
  const verify = () => run(process.execPath, [join(independent, 'verify.mjs'), independent, bundle.manifestSha256]);
  assert.equal(JSON.parse((await verify()).stdout).status, 'passed');
  const media = join(independent, 'media/final.mp4'), bytes = await readFile(media);
  await writeFile(media, Buffer.alloc(bytes.length, 65)); await assert.rejects(verify, /Checksum mismatch/); await writeFile(media, bytes);
  await writeFile(join(independent, 'unexpected.txt'), 'extra'); await assert.rejects(verify, /Unexpected/); await rm(join(independent, 'unexpected.txt'));
  await rm(media); await assert.rejects(verify); await symlink(file, media); await assert.rejects(verify, /Symlink forbidden/); await rm(media); await writeFile(media, bytes);
  await assert.rejects(run(process.execPath, [join(independent, 'verify.mjs'), independent, '0'.repeat(64)]), /trusted expected checksum/);
  await mkdir(join(root, 'managed/workspace'), { recursive: true }); await writeFile(file, 'fake bytes');
  await assert.rejects(buildOfflineBundle('workspace', 'corrupt', {}, [source], {}), /checksum mismatch/);
  await assert.rejects(buildOfflineBundle('workspace', 'traversal', {}, [{ ...source, path: '../escape' }], {}), /Invalid bundle paths/);
  await assert.rejects(buildOfflineBundle('workspace', 'duplicate', {}, [source], { 'media/final.mp4': 'overwrite' }), /Invalid bundle paths/);
  console.log('offline bundle independent verification, exact files, trusted digest, corruption, symlink and path fencing passed');
} finally { if (original === undefined) delete process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR; else process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR = original; await rm(root, { recursive: true, force: true }); }
