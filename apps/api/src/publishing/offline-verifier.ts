// Shipped verbatim in every bundle; requires only Node.js, no server or dependencies.
export const offlineVerifier = String.raw`import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join, relative } from 'node:path';
const root = await realpath(resolve(process.argv[2] || '.'));
const valid = (name) => typeof name === 'string' && /^[a-zA-Z0-9_./-]+$/.test(name) && !name.startsWith('/') && name.split('/').every(p => p && p !== '.' && p !== '..');
const hash = async (path) => { const h = createHash('sha256'); for await (const chunk of createReadStream(path)) h.update(chunk); return h.digest('hex'); };
try {
  const paths = [];
  async function walk(dir) { for (const entry of await readdir(dir)) { const path = join(dir, entry), info = await lstat(path); if (info.isSymbolicLink()) throw Error('Symlink forbidden: ' + relative(root, path)); if (info.isDirectory()) await walk(path); else if (info.isFile()) paths.push(relative(root, path).split('\\').join('/')); else throw Error('Non-file entry'); } }
  await walk(root);
  const sums = new Map();
  for (const line of (await readFile(join(root, 'SHA256SUMS'), 'utf8')).trim().split('\n')) {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match || !valid(match[2]) || sums.has(match[2]) || match[2] === 'SHA256SUMS') throw Error('Invalid or duplicate checksum entry');
    sums.set(match[2], match[1]);
  }
  for (const name of ['manifest.json', 'verify.mjs', 'README.txt']) if (!sums.has(name)) throw Error('Missing required file: ' + name);
  if (paths.length !== sums.size + 1 || paths.some(p => p !== 'SHA256SUMS' && !sums.has(p))) throw Error('Unexpected or missing files');
  for (const [name, expected] of sums) if (await hash(join(root, name)) !== expected) throw Error('Checksum mismatch: ' + name);
  if (process.argv[3] && process.argv[3] !== sums.get('manifest.json')) throw Error('Manifest does not match trusted expected checksum');
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  if (manifest.schema !== 'maxsocial.offline-handoff.v1' || !Array.isArray(manifest.files)) throw Error('Unknown manifest schema');
  const payload = [...sums.keys()].filter(p => !['manifest.json','verify.mjs','README.txt'].includes(p));
  if (payload.length !== manifest.files.length || new Set(manifest.files.map(f => f.path)).size !== payload.length) throw Error('Manifest coverage mismatch');
  for (const f of manifest.files) {
    if (!valid(f.path) || !payload.includes(f.path) || sums.get(f.path) !== f.sha256 || (await lstat(join(root, f.path))).size !== f.byteSize) throw Error('Manifest mismatch: ' + f.path);
  }
  console.log(JSON.stringify({ status: 'passed', exportId: manifest.exportId, packageId: manifest.packageId, projectId: manifest.projectId, files: sums.size, manifestSha256: sums.get('manifest.json'), businessReleaseComplete: manifest.businessReleaseComplete }));
} catch (error) { console.error('FAIL offline handoff: ' + error.message); process.exitCode = 1; }
`;
