import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { create } from 'tar';
import { fileDigest } from '../publishing/offline-bundle.js';
import { databaseIdentity, verifyArtifactArchive, verifyBackup } from './backup.js';
const root = await mkdtemp(join(tmpdir(), 'maxsocial-backup-unit-'));
try {
  const files = join(root, 'source'); await mkdir(files); await writeFile(join(files, 'asset'), 'persistent bytes');
  await create({ cwd: files, file: join(root, 'artifacts.tar') }, ['asset']); await writeFile(join(root, 'database.dump'), 'fixture dump');
  const manifest = { schema: 'maxsocial.backup.v1', createdAt: new Date().toISOString(), databaseIdentity: 'source', applicationSchemaSha256: 'schema', postgresVersion: '16', tables: [{ name: 'Asset', rows: 1 }], migrations: [], files: [{ path: 'asset', ...await fileDigest(join(files, 'asset')) }], database: { path: 'database.dump', ...await fileDigest(join(root, 'database.dump')) }, artifacts: { path: 'artifacts.tar', ...await fileDigest(join(root, 'artifacts.tar')) } };
  const save = async () => { await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest)); return (await fileDigest(join(root, 'manifest.json'))).sha256; };
  const trusted = await save(); await verifyBackup(root, trusted);
  assert.equal(databaseIdentity('postgresql://u:p@localhost:5432/db'), databaseIdentity('postgresql://u:other@localhost/db'));
  await assert.rejects(verifyBackup(root, '0'.repeat(64)), /trusted checksum/);
  const dump = await readFile(join(root, 'database.dump')); await writeFile(join(root, 'database.dump'), Buffer.alloc(dump.length)); await assert.rejects(verifyBackup(root, trusted), /archive checksum/); await writeFile(join(root, 'database.dump'), dump);
  await assert.rejects(verifyArtifactArchive(join(root, 'artifacts.tar'), []), /inventory/);
  await assert.rejects(verifyArtifactArchive(join(root, 'artifacts.tar'), [{ ...manifest.files[0], path: '../escape' }]), /inventory/);
  await assert.rejects(verifyArtifactArchive(join(root, 'artifacts.tar'), [manifest.files[0], manifest.files[0]]), /inventory/);
  await assert.rejects(verifyArtifactArchive(join(root, 'artifacts.tar'), [{ ...manifest.files[0], sha256: '0'.repeat(64) }]), /inventory/);
  await symlink('asset', join(files, 'link')); await create({ cwd: files, file: join(root, 'symlink.tar') }, ['link']);
  await assert.rejects(verifyArtifactArchive(join(root, 'symlink.tar'), [{ ...manifest.files[0], path: 'link' }]), /inventory/);
  manifest.database.path = '../database.dump'; await assert.rejects(verifyBackup(root, await save()), /inventory/);
  console.log('backup trusted manifest, exact inventory, dump/file corruption, path, duplicates and symlink tests passed');
} finally { await rm(root, { recursive: true, force: true }); }
