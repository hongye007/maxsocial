import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { create, extract, list } from 'tar';
import { z } from 'zod';
import { Prisma, PrismaClient } from '@maxsocial/db';
import { fileDigest } from '../publishing/offline-bundle.js';

const fileSchema = z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), byteSize: z.number().int().nonnegative() });
const backupManifestSchema = z.object({
  schema: z.literal('maxsocial.backup.v1'), createdAt: z.string(), databaseIdentity: z.string(), applicationSchemaSha256: z.string(),
  postgresVersion: z.string(), tables: z.array(z.object({ name: z.string(), rows: z.number().int().nonnegative() })),
  migrations: z.array(z.object({ migration_name: z.string(), checksum: z.string() })),
  database: fileSchema, artifacts: fileSchema, files: z.array(fileSchema)
});
export type BackupManifest = z.infer<typeof backupManifestSchema>;
type PgToolOptions = { url: string; container?: string };
const id = (value: string) => { if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error('Invalid stored identity.'); return value; };
const safe = (path: string) => /^[a-zA-Z0-9_./-]+$/.test(path) && !path.startsWith('/') && path.split('/').every(p => p && p !== '.' && p !== '..');
export function databaseIdentity(url: string) { const parsed = new URL(url); return createHash('sha256').update(`${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`).digest('hex'); }

// Credentials go through the child environment or a private Docker env-file, never argv/logs.
async function pgTool(tool: 'pg_dump' | 'pg_restore', options: PgToolOptions, args: string[], output?: string, input?: string) {
  const url = new URL(options.url), privateDir = await mkdtemp(join(tmpdir(), 'maxsocial-pg-'));
  const values: Record<string, string> = { PGHOST: options.container ? '127.0.0.1' : url.hostname, PGPORT: options.container ? '5432' : url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGCONNECT_TIMEOUT: '15' };
  const sslmode = url.searchParams.get('sslmode'); if (sslmode) values.PGSSLMODE = sslmode;
  if (Object.values(values).some(value => /[\r\n\0]/.test(value))) throw new Error('Invalid database connection environment.');
  try {
    const envFile = join(privateDir, 'postgres.env'); await writeFile(envFile, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n'), { mode: 0o600 });
    const child = options.container ? spawn('docker', ['exec', ...(input ? ['-i'] : []), '--env-file', envFile, options.container, tool, ...args], { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }) : spawn(tool, args, { env: { ...process.env, ...values }, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    child.stderr!.resume(); if (!output) child.stdout!.resume();
    const completion = new Promise<void>((accept, reject) => { child.once('error', () => reject(new Error(`${tool} could not start.`))); child.once('exit', code => code === 0 ? accept() : reject(new Error(`${tool} failed; restore target must remain quarantined.`))); });
    try { await Promise.all([completion, ...(output ? [pipeline(child.stdout!, createWriteStream(output, { mode: 0o600 }))] : []), ...(input ? [pipeline(createReadStream(input), child.stdin!)] : [])]); }
    catch { child.kill('SIGTERM'); throw new Error(`${tool} failed; restore target must remain quarantined.`); }
  } finally { await rm(privateDir, { recursive: true, force: true }); }
}

export async function createBackup(options: PgToolOptions & { output: string; artifactRoot: string; applicationSchemaSha256: string }) {
  const output = resolve(options.output), staging = `${output}.partial`;
  if (await lstat(output).catch(() => null) || await lstat(staging).catch(() => null)) throw new Error('Backup destination must be new.');
  await mkdir(staging, { recursive: true, mode: 0o700 });
  const db = new PrismaClient({ datasources: { db: { url: options.url } } });
  try {
    const manifest = await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '10s'");
      const tableNames = await tx.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
      if (!tableNames.length || tableNames.some(t => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t.tablename))) throw new Error('Application schema is unavailable.');
      await tx.$executeRawUnsafe(`LOCK TABLE ${tableNames.map(t => `"public"."${t.tablename}"`).join(', ')} IN SHARE MODE`);
      const [snapshot] = await tx.$queryRaw<Array<{ snapshot: string }>>`SELECT pg_export_snapshot() AS snapshot`;
      const [version] = await tx.$queryRaw<Array<{ version: string }>>`SELECT current_setting('server_version') AS version`;
      const tables = [];
      for (const { tablename } of tableNames) { const [count] = await tx.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "public"."${tablename}"`); tables.push({ name: tablename, rows: Number(count.count) }); }
      const migrations = await tx.$queryRaw<Array<{ migration_name: string; checksum: string }>>`SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`;
      const files: BackupManifest['files'] = [];
      const references = new Map<string, { byteSize: number; sha256?: string }>();
      const uploads = await tx.storageObject.findMany({ where: { backend: 'creator_upload', state: 'committed' } });
      for (const upload of uploads) references.set(`${id(upload.workspaceId)}/${id(upload.key)}`, { byteSize: upload.byteSize, sha256: upload.sha256 });
      const externalAssets = await tx.externalPublishAsset.findMany();
      for (const asset of externalAssets) references.set(`${id(asset.workspaceId)}/${id(asset.id)}`, { byteSize: asset.byteSize, sha256: asset.sha256 });
      const artifacts = await tx.agentArtifact.findMany({ where: { storageUrl: { startsWith: 'maxsocial-artifact://' } } });
      for (const artifact of artifacts) {
        if (artifact.storageUrl !== `maxsocial-artifact://${artifact.id}`) throw new Error('Invalid managed artifact reference.');
        const metadata = artifact.metadata as { production?: { sha256?: string } } | null;
        references.set(`${id(artifact.workspaceId)}/${id(artifact.id)}`, { byteSize: artifact.byteSize, sha256: metadata?.production?.sha256 });
      }
      const exports = await tx.auditEvent.findMany({ where: { action: 'offline_handoff.exported' } });
      for (const event of exports) {
        const metadata = event.metadata as { exportId?: string; byteSize?: number; sha256?: string } | null;
        if (!event.workspaceId || !metadata?.exportId || !metadata.sha256 || !Number.isSafeInteger(metadata.byteSize)) throw new Error('Invalid offline export record.');
        references.set(`${id(event.workspaceId)}/offline-exports/${id(metadata.exportId)}/handoff.tar`, { byteSize: metadata.byteSize!, sha256: metadata.sha256 });
      }
      const copied = join(staging, 'managed'); await mkdir(copied, { mode: 0o700 });
      for (const [path, expected] of references) {
        const source = join(options.artifactRoot, path), info = await lstat(source);
        if (!info.isFile() || info.isSymbolicLink() || info.size !== expected.byteSize) throw new Error('Referenced managed bytes are unavailable.');
        const target = join(copied, path); await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
        const digest = await fileDigest(target);
        if (digest.byteSize !== expected.byteSize || expected.sha256 && digest.sha256 !== expected.sha256) throw new Error('Referenced managed checksum mismatch.');
        files.push({ path, ...digest });
      }
      files.sort((a, b) => a.path.localeCompare(b.path));
      await pgTool('pg_dump', options, ['--format=custom', '--no-owner', '--no-acl', '--schema=public', `--snapshot=${snapshot.snapshot}`], join(staging, 'database.dump'));
      await create({ cwd: copied, file: join(staging, 'artifacts.tar'), portable: true, noMtime: true }, files.map(f => f.path));
      await rm(copied, { recursive: true });
      return { schema: 'maxsocial.backup.v1' as const, createdAt: new Date().toISOString(), databaseIdentity: databaseIdentity(options.url), applicationSchemaSha256: options.applicationSchemaSha256, postgresVersion: version.version, tables, migrations, database: { path: 'database.dump', ...await fileDigest(join(staging, 'database.dump')) }, artifacts: { path: 'artifacts.tar', ...await fileDigest(join(staging, 'artifacts.tar')) }, files };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20 * 60 * 1000, maxWait: 15000 });
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    const manifestSha256 = (await fileDigest(join(staging, 'manifest.json'))).sha256;
    await rename(staging, output); return { directory: output, manifestSha256, managedFiles: manifest.files.length, tables: manifest.tables.length };
  } catch (error) { await rm(staging, { recursive: true, force: true }); throw error; }
  finally { await db.$disconnect(); }
}

export async function verifyArtifactArchive(path: string, files: BackupManifest['files']) {
  const expected = new Map(files.map(file => [file.path, file])), seen = new Set<string>();
  let invalid = files.some(file => !safe(file.path)) || expected.size !== files.length;
  await list({ file: path, strict: true, onReadEntry: entry => {
    const info = expected.get(entry.path);
    if (entry.type !== 'File' || !info || seen.has(entry.path)) invalid = true;
    seen.add(entry.path); const hash = createHash('sha256'); let bytes = 0;
    entry.on('data', (chunk: Buffer) => { hash.update(chunk); bytes += chunk.length; });
    entry.on('end', () => { if (!info || bytes !== info.byteSize || hash.digest('hex') !== info.sha256) invalid = true; });
  } });
  if (invalid || seen.size !== expected.size) throw new Error('Artifact archive inventory or file checksum mismatch.');
}

export async function verifyBackup(directory: string, expectedManifestSha256: string) {
  if (!/^[a-f0-9]{64}$/.test(expectedManifestSha256) || (await fileDigest(join(directory, 'manifest.json'))).sha256 !== expectedManifestSha256) throw new Error('Backup manifest differs from trusted checksum.');
  const manifest = backupManifestSchema.parse(JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')));
  if (manifest.database.path !== 'database.dump' || manifest.artifacts.path !== 'artifacts.tar' || manifest.files.some(f => !safe(f.path)) || new Set(manifest.files.map(f => f.path)).size !== manifest.files.length || manifest.tables.some(t => !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t.name)) || new Set(manifest.tables.map(t => t.name)).size !== manifest.tables.length) throw new Error('Invalid backup inventory.');
  for (const file of [manifest.database, manifest.artifacts]) {
    const path = join(directory, file.path), info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Backup entries must be regular files.');
    const digest = await fileDigest(path);
    if (digest.sha256 !== file.sha256 || digest.byteSize !== file.byteSize) throw new Error('Backup archive checksum mismatch.');
  }
  await verifyArtifactArchive(join(directory, 'artifacts.tar'), manifest.files);
  return manifest;
}

export async function restoreBackup(options: PgToolOptions & { directory: string; expectedManifestSha256: string; artifactRoot: string; applicationSchemaSha256: string }) {
  const manifest = await verifyBackup(options.directory, options.expectedManifestSha256);
  if (manifest.applicationSchemaSha256 !== options.applicationSchemaSha256) throw new Error('Application schema version does not match backup.');
  if (databaseIdentity(options.url) === manifest.databaseIdentity) throw new Error('Restore cannot target the source database.');
  const target = resolve(options.artifactRoot), staging = `${target}.partial`;
  if (await lstat(target).catch(() => null) || await lstat(staging).catch(() => null)) throw new Error('Restore artifact destination must be new.');
  const db = new PrismaClient({ datasources: { db: { url: options.url } } });
  try {
    const objects = await db.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' UNION ALL SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' UNION ALL SELECT oid FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema')) objects`;
    if (Number(objects[0].count)) throw new Error('Restore database must be empty; existing databases are never overwritten.');
    await mkdir(staging, { recursive: true, mode: 0o700 });
    await extract({ file: join(options.directory, 'artifacts.tar'), cwd: staging, strict: true });
    for (const file of manifest.files) { const info = await lstat(join(staging, file.path)); const digest = await fileDigest(join(staging, file.path)); if (!info.isFile() || info.isSymbolicLink() || digest.sha256 !== file.sha256 || digest.byteSize !== file.byteSize) throw new Error('Restored managed checksum mismatch.'); }
    // A fresh PostgreSQL database already contains public; the dump recreates it.
    // No CASCADE: an unexpected object added concurrently makes this fail safely.
    await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS public');
    await pgTool('pg_restore', options, ['--no-owner', '--no-acl', '--exit-on-error', '--dbname=' + decodeURIComponent(new URL(options.url).pathname.slice(1))], undefined, join(options.directory, 'database.dump'));
    for (const table of manifest.tables) { if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table.name)) throw new Error('Invalid table inventory.'); const [count] = await db.$queryRawUnsafe<Array<{ count: bigint }>>(`SELECT COUNT(*) AS count FROM "public"."${table.name}"`); if (Number(count.count) !== table.rows) throw new Error('Restored row count mismatch.'); }
    const migrations = await db.$queryRaw<Array<{ migration_name: string; checksum: string }>>`SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`;
    if (JSON.stringify(migrations) !== JSON.stringify(manifest.migrations)) throw new Error('Restored migration history mismatch.');
    await rename(staging, target);
    return { status: 'restored', managedFiles: manifest.files.length, tables: manifest.tables.length, artifactRoot: target, externalDeliveryEnabled: false };
  } catch (error) { await rm(staging, { recursive: true, force: true }); throw error; }
  finally { await db.$disconnect(); }
}
