import { lstat, mkdir, opendir, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export async function contentRoot(profile: { storagePath?: string; environmentFile: string; newContentStore?: true }, documents: string, home = homedir()) {
  const explicit = profile.storagePath
    ?? (JSON.parse(await readFile(profile.environmentFile, 'utf8')) as { MAXSOCIAL_SERVER_ARTIFACT_DIR?: string }).MAXSOCIAL_SERVER_ARTIFACT_DIR
    ?? process.env.MAXSOCIAL_SERVER_ARTIFACT_DIR;
  if (explicit !== undefined && (typeof explicit !== 'string' || !isAbsolute(explicit))) {
    throw new Error('The MaxSocial storage path must be absolute.');
  }
  const legacy = join(home, '.maxsocial', 'server-artifacts');
  const target = join(documents, 'MaxSocial');
  const legacyExists = !explicit && !profile.newContentStore && await hasEntries(legacy) === true;
  return {
    value: explicit ?? (legacyExists ? legacy : target),
    source: explicit ? 'configured' as const : legacyExists ? 'legacy' as const : 'default' as const
  };
}

async function hasEntries(path: string) {
  try {
    const directory = await opendir(path);
    try { return await directory.read() !== null; }
    finally { await directory.close(); }
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      // A disconnected symlink still represents a previously selected root.
      const entry = await lstat(path).catch((failure: NodeJS.ErrnoException) => {
        if (failure.code === 'ENOENT') return null;
        throw failure;
      });
      if (!entry) return null;
    }
    throw error;
  }
}

export async function prepareContentRoot(root: Awaited<ReturnType<typeof contentRoot>>) {
  if (root.source === 'default') await mkdir(root.value, { recursive: true, mode: 0o700 });
  else if (await hasEntries(root.value) === null) throw new Error('The configured MaxSocial storage directory is unavailable.');
}

export async function validateContentRootChange(current: string, next: string) {
  if (resolve(current) === resolve(next)) return;
  if (await hasEntries(current) !== false || await hasEntries(next) !== false) {
    throw new Error('Storage path changes require an empty current directory and an empty destination.');
  }
  const [source, destination] = await Promise.all([realpath(current), realpath(next)]);
  if (source === destination) throw new Error('Choose a different MaxSocial storage directory.');
}
