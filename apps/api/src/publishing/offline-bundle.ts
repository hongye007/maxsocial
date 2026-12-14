import { createReadStream } from 'node:fs';
import { copyFile, mkdir, rename, rm, lstat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { create } from 'tar';
import { managedArtifactPath } from '../projects/managed-artifacts.js';
import { offlineVerifier } from './offline-verifier.js';

export type BundleSource = { path: string; artifactId: string; byteSize: number; sha256: string };
export function offlineExportDirectory(workspaceId: string, exportId: string) {
  return join(dirname(managedArtifactPath(workspaceId, exportId)), 'offline-exports', exportId);
}
export async function fileDigest(path: string) {
  const hash = createHash('sha256'); let byteSize = 0;
  for await (const chunk of createReadStream(path)) { hash.update(chunk); byteSize += chunk.length; }
  return { sha256: hash.digest('hex'), byteSize };
}
const safePath = (path: string) => /^[a-zA-Z0-9_./-]+$/.test(path) && !path.startsWith('/') && path.split('/').every((part) => part && part !== '.' && part !== '..');

export async function buildOfflineBundle(workspaceId: string, exportId: string, snapshot: Record<string, unknown>, sources: BundleSource[], textFiles: Record<string, string>) {
  const destination = offlineExportDirectory(workspaceId, exportId), temporary = `${destination}.partial`;
  const payload = join(temporary, 'payload'); await mkdir(payload, { recursive: true, mode: 0o700 });
  const entries: Array<{ path: string; byteSize: number; sha256: string }> = [];
  const names = [...sources.map((source) => source.path), ...Object.keys(textFiles)];
  try {
    if (names.some((name) => !safePath(name) || ['manifest.json', 'verify.mjs', 'SHA256SUMS', 'README.txt'].includes(name)) || new Set(names).size !== names.length) throw new Error('Invalid bundle paths.');
    for (const source of sources) {
      const original = managedArtifactPath(workspaceId, source.artifactId);
      const info = await lstat(original);
      if (!info.isFile() || info.isSymbolicLink() || info.size !== source.byteSize || !/^[a-f0-9]{64}$/.test(source.sha256)) throw new Error('Managed artifact is unavailable.');
      const target = join(payload, source.path); await mkdir(dirname(target), { recursive: true });
      await copyFile(original, target);
      const digest = await fileDigest(target);
      if (digest.byteSize !== source.byteSize || digest.sha256 !== source.sha256) throw new Error('Managed artifact checksum mismatch.');
      entries.push({ path: source.path, ...digest });
    }
    for (const [path, value] of Object.entries(textFiles)) {
      await mkdir(dirname(join(payload, path)), { recursive: true }); await writeFile(join(payload, path), value, { mode: 0o600 });
      entries.push({ path, ...await fileDigest(join(payload, path)) });
    }
    entries.sort((a, b) => a.path.localeCompare(b.path));
    const manifest = { ...snapshot, schema: 'maxsocial.offline-handoff.v1', exportId, files: entries };
    await writeFile(join(payload, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
    await writeFile(join(payload, 'verify.mjs'), offlineVerifier, { mode: 0o600 });
    await writeFile(join(payload, 'README.txt'), 'MaxSocial offline handoff snapshot\nExtract this archive into an empty directory. Verify with:\n  node verify.mjs . [trusted-manifest-sha256]\nSHA256SUMS detects corruption; it is not a digital signature. Preserve the manifest checksum returned by MaxSocial separately.\nThis is a versioned snapshot, not authorization or evidence of publishing. Re-export after edits or task state changes. No platform credentials are included.\n', { mode: 0o600 });
    const files = [...entries.map((entry) => entry.path), 'manifest.json', 'verify.mjs', 'README.txt'].sort();
    const sums = [];
    for (const path of files) sums.push(`${(await fileDigest(join(payload, path))).sha256}  ${path}`);
    await writeFile(join(payload, 'SHA256SUMS'), sums.join('\n') + '\n', { mode: 0o600 });
    await create({ cwd: payload, file: join(temporary, 'handoff.tar'), portable: true, noMtime: true }, [...files, 'SHA256SUMS']);
    const archive = await fileDigest(join(temporary, 'handoff.tar'));
    const manifestSha256 = (await fileDigest(join(payload, 'manifest.json'))).sha256;
    await rm(payload, { recursive: true }); await rename(temporary, destination);
    return { ...archive, manifestSha256, exportId, filename: `maxsocial-${exportId}.tar` };
  } catch (error) { await rm(temporary, { recursive: true, force: true }); throw error; }
}
