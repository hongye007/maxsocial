import { realpath, readdir, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';

export async function validatePreparedProjectDirectory(directory: string) {
  const configuredRoot = process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT;
  if (!configuredRoot) throw new Error('Configure MAXSOCIAL_RECIPE_PROJECT_ROOT on the Runtime to grant access to trusted prepared projects.');
  const root = await realpath(resolve(configuredRoot));
  const source = await realpath(resolve(directory));
  const within = relative(root, source);
  if (within.startsWith('..') || isAbsolute(within)) throw new Error('Prepared project is outside the configured Runtime project root.');
  async function rejectLinks(path: string): Promise<void> {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (['node_modules', '.git', '.hyperframes', 'renders'].includes(entry.name)) continue;
      const child = join(path, entry.name);
      if ((await lstat(child)).isSymbolicLink()) throw new Error('Prepared projects must not contain symbolic links.');
      if (entry.isDirectory()) await rejectLinks(child);
    }
  }
  await rejectLinks(source);
  return source;
}
