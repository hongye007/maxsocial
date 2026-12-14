import { spawn, type ChildProcess } from 'node:child_process';
import { access, readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { contentRoot, prepareContentRoot, validateContentRootChange } from './content-root';

export type LocalProfile = { node: string; project: string; environmentFile: string; apiUrl: string; webUrl: string; postgresContainer: string; docker: string; outboundProxy?: string; storagePath?: string; newContentStore?: true; runtimeEnvironment?: Record<string, string> };
export function validateLocalProfile(value: unknown): LocalProfile {
  if (!value || typeof value !== 'object') throw new Error('Invalid local desktop profile.');
  const p = value as LocalProfile;
  if (![p.node, p.project, p.environmentFile, p.docker].every(v => typeof v === 'string' && isAbsolute(v)) || !/^maxsocial-[a-zA-Z0-9_-]+$/.test(p.postgresContainer)) throw new Error('Local desktop paths/container are invalid.');
  if (p.storagePath !== undefined && (typeof p.storagePath !== 'string' || !isAbsolute(p.storagePath))) throw new Error('Invalid local storage path.');
  if (p.newContentStore !== undefined && p.newContentStore !== true) throw new Error('Invalid new content store setting.');
  for (const address of [p.apiUrl, p.webUrl]) { const u = new URL(address); if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new Error('Local services must use loopback origins.'); }
  if (new URL(p.apiUrl).origin === new URL(p.webUrl).origin) throw new Error('Local services require distinct ports.');
  const allowed = new Set(['MAXSOCIAL_RECIPE_PROJECT_ROOT', 'MAXSOCIAL_GITHUB_VIDEO_SKILL_DIR', 'MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED']);
  if (p.runtimeEnvironment && Object.entries(p.runtimeEnvironment).some(([key, value]) => !allowed.has(key) || typeof value !== 'string' || (key.endsWith('_DIR') || key.endsWith('_ROOT') ? !isAbsolute(value) : !['true', 'false'].includes(value)))) throw new Error('Invalid local Runtime environment.');
  if (p.outboundProxy !== undefined) {
    if (typeof p.outboundProxy !== 'string' || p.outboundProxy.length > 500) throw new Error('Invalid outbound proxy URL.');
    if (p.outboundProxy) {
      const proxy = new URL(p.outboundProxy);
      if (!['http:', 'https:'].includes(proxy.protocol) || !proxy.hostname || proxy.username || proxy.password || proxy.pathname !== '/' || proxy.search || proxy.hash) throw new Error('Invalid outbound proxy URL.');
    }
  }
  return p;
}
export class LocalServices {
  private child: ChildProcess | null = null;
  private launch: { userData: string; launcher: string; expectedWeb: string; documents: string } | null = null;
  async start(userData: string, launcher: string, expectedWeb: string, documents: string) {
    this.launch = { userData, launcher, expectedWeb, documents };
    const profileFile = join(userData, 'local-services.json');
    const raw = await readFile(profileFile, 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error; });
    if (!raw) return;
    const profile = validateLocalProfile(JSON.parse(raw));
    const hasEnvFile = await access(profile.environmentFile).then(() => true).catch(() => false);
    if (!hasEnvFile) return;
    if (new URL(profile.webUrl).origin !== new URL(expectedWeb).origin) throw new Error('Desktop URL differs from the installed local profile.');
    const root = await contentRoot(profile, documents);
    await prepareContentRoot(root);
    await mkdir(userData, { recursive: true, mode: 0o700 }); await chmod(profileFile, 0o600);
    const log = createWriteStream(join(userData, 'local-services.log'), { flags: 'a', mode: 0o600 });
    this.child = spawn(profile.node, [launcher, profileFile, root.value], { cwd: profile.project, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    this.child.stdout!.pipe(log); this.child.stderr!.pipe(log);
    await new Promise<void>((accept, reject) => {
      const timer = setTimeout(() => { this.child?.kill('SIGTERM'); reject(new Error('Local services startup timed out.')); }, 150000);
      this.child!.once('message', message => { if (message && typeof message === 'object' && 'ready' in message && message.ready === true) { clearTimeout(timer); accept(); } });
      this.child!.once('error', () => { clearTimeout(timer); reject(new Error('Local launcher could not start.')); });
      this.child!.once('exit', code => { clearTimeout(timer); if (code !== null) reject(new Error('Local services could not start. See local-services.log.')); });
    });
  }
  async setOutboundProxy(value: string) {
    if (!this.launch) throw new Error('Local services are not configured.');
    const profileFile = join(this.launch.userData, 'local-services.json');
    const profile = validateLocalProfile(JSON.parse(await readFile(profileFile, 'utf8')));
    const next = { ...profile, outboundProxy: value };
    await writeFile(profileFile, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await chmod(profileFile, 0o600);
    await this.stop();
    await this.start(this.launch.userData, this.launch.launcher, this.launch.expectedWeb, this.launch.documents);
    return { configured: Boolean(value) };
  }
  async setStoragePath(value: string) {
    if (!this.launch || !isAbsolute(value)) throw new Error('Invalid local storage path.');
    const profileFile = join(this.launch.userData, 'local-services.json');
    const profile = validateLocalProfile(JSON.parse(await readFile(profileFile, 'utf8')));
    const current = await contentRoot(profile, this.launch.documents);
    if (current.value === value) return current;
    await validateContentRootChange(current.value, value);
    const next = { ...profile, storagePath: value };
    await writeFile(profileFile, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    await chmod(profileFile, 0o600);
    await this.stop();
    await this.start(this.launch.userData, this.launch.launcher, this.launch.expectedWeb, this.launch.documents);
    return { value, source: 'configured' as const };
  }
  async stop() {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    await new Promise<void>(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(killTimer);
        resolve();
      };
      child.once('exit', finish);
      const killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* already exited */ }
        finish();
      }, 5000);
      try { child.kill('SIGTERM'); } catch { finish(); }
    });
  }
}
