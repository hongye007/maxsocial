import { readdir, stat, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function managedArtifactRootDir() {
  return process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR ?? join(homedir(), '.maxsocial', 'server-artifacts');
}

// File paths are derived only from persisted database IDs, never request-supplied paths/URLs.
export function managedArtifactPath(workspaceId: string, artifactId: string) {
  if (![workspaceId, artifactId].every((id) => /^[a-zA-Z0-9_-]+$/.test(id))) throw new Error('Invalid artifact identity.');
  return join(managedArtifactRootDir(), workspaceId, artifactId);
}

const stalePartPattern = /(?:\.chunk\.\d+\.part|\.tmp)$/u;

/** Removes abandoned `.chunk.<n>.part` and `.tmp` files older than maxAgeMs without touching committed artifacts. */
export async function pruneStaleArtifactParts(rootDir = managedArtifactRootDir(), maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
  const cutoff = Date.now() - maxAgeMs;
  let removed = 0;
  const workspaces = await readdir(rootDir, { withFileTypes: true }).catch(() => []);
  for (const ws of workspaces) {
    if (!ws.isDirectory()) continue;
    const wsDir = join(rootDir, ws.name);
    const entries = await readdir(wsDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !stalePartPattern.test(entry.name)) continue;
      const fullPath = join(wsDir, entry.name);
      const info = await stat(fullPath).catch(() => null);
      if (info && info.mtimeMs < cutoff) {
        await unlink(fullPath).catch(() => undefined);
        removed += 1;
      }
    }
  }
  return removed;
}
