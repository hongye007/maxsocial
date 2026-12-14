import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileDigest } from '../apps/api/src/publishing/offline-bundle.js';
import { createBackup, restoreBackup, verifyBackup } from '../apps/api/src/operations/backup.js';
import { loadServerEnv } from '../packages/config/dist/index.js';
const env = loadServerEnv();
const [action, directory, manifestSha256] = process.argv.slice(2);
if (!directory || !['create', 'verify', 'restore'].includes(action)) throw new Error('Usage: backup:store create DIRECTORY | verify DIRECTORY TRUSTED_MANIFEST_SHA256 | restore DIRECTORY TRUSTED_MANIFEST_SHA256');
const applicationSchemaSha256 = (await fileDigest(new URL('../packages/db/prisma/schema.prisma', import.meta.url).pathname)).sha256;
if (action === 'create') console.log(JSON.stringify(await createBackup({ url: env.DATABASE_URL, container: process.env.MAXSOCIAL_PG_CONTAINER, output: directory, artifactRoot: process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR ?? join(homedir(), '.maxsocial/server-artifacts'), applicationSchemaSha256 })));
if (action === 'verify') { const manifest = await verifyBackup(directory, manifestSha256); console.log(JSON.stringify({ status: 'verified', files: manifest.files.length, tables: manifest.tables.length })); }
if (action === 'restore') {
  const url = process.env.MAXSOCIAL_RESTORE_DATABASE_URL, artifactRoot = process.env.MAXSOCIAL_RESTORE_ARTIFACT_DIR;
  if (!url || !artifactRoot) throw new Error('Explicit MAXSOCIAL_RESTORE_DATABASE_URL and MAXSOCIAL_RESTORE_ARTIFACT_DIR are required; targets must be new and empty.');
  console.log(JSON.stringify(await restoreBackup({ url, container: process.env.MAXSOCIAL_RESTORE_PG_CONTAINER, directory, expectedManifestSha256: manifestSha256, artifactRoot, applicationSchemaSha256 })));
}
