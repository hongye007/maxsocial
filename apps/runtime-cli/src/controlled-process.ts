import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';

// A daemon SIGKILL cannot run finally blocks. This independent guard kills only its owned
// process group when the daemon dies, preventing an orphan command from outliving its lease.
export function guardProcessTree(child: ChildProcess): () => void {
  if (!child.pid || process.platform === 'win32') return () => undefined;
  const code = `const parent=Number(process.argv[1]),group=Number(process.argv[2]);setInterval(()=>{try{process.kill(parent,0)}catch{let ids=new Set([group]);try{const rows=require('node:child_process').execFileSync('ps',['-A','-o','pid=,ppid='],{encoding:'utf8',timeout:2000}).trim().split('\\n').map(s=>s.trim().split(/\\s+/).map(Number));for(let i=0;i<rows.length;i++)for(const[p,pp]of rows)if(ids.has(pp))ids.add(p)}catch{}for(const id of [...ids].reverse()){try{process.kill(-id,'SIGKILL')}catch{}try{process.kill(id,'SIGKILL')}catch{}}process.exit(0)}try{process.kill(-group,0)}catch{process.exit(0)}},200);`;
  const guard = spawn(process.execPath, ['-e', code, String(process.pid), String(child.pid)], { detached: true, stdio: 'ignore', windowsHide: true });
  guard.unref(); guard.on('error', () => { void stopProcessTree(child); });
  return () => { try { guard.kill('SIGTERM'); } catch { /* Already exited. */ } };
}

export async function stopProcessTree(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    await new Promise<void>((resolve) => { const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); killer.once('close', () => resolve()); killer.once('error', () => resolve()); });
    return;
  }
  const ids = new Set([child.pid]);
  try {
    const tree = await promisify(execFile)('ps', ['-A', '-o', 'pid=,ppid='], { timeout: 2000, maxBuffer: 4 * 1024 * 1024 });
    const rows = tree.stdout.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number));
    for (let pass = 0; pass < rows.length; pass++) for (const [pid, parent] of rows) if (ids.has(parent)) ids.add(pid);
  } catch { /* Group termination below remains available. */ }
  const signalAll = (signal: NodeJS.Signals) => { for (const pid of [...ids].reverse()) { try { process.kill(-pid, signal); } catch { /* Not a group leader. */ } try { process.kill(pid, signal); } catch { /* Already stopped. */ } } };
  signalAll('SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, 300));
  signalAll('SIGKILL');
}

export async function runControlledProcess(command: string, args: readonly string[], options: {
  signal?: AbortSignal; timeout?: number; maxBuffer?: number; cwd?: string; env?: NodeJS.ProcessEnv; onOutput?: (text: string, stream: 'stdout' | 'stderr') => void;
} = {}): Promise<{ stdout: string; stderr: string }> {
  options.signal?.throwIfAborted();
  const child = spawn(command, [...args], { cwd: options.cwd, env: options.env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const stopGuard = guardProcessTree(child);
  let stdout = ''; let stderr = ''; let failure: Error | undefined; let stopping: Promise<void> | undefined;
  function stop(error: Error) { failure ??= error; stopping ??= stopProcessTree(child); }
  const abort = () => stop(options.signal?.reason instanceof Error ? options.signal.reason : new Error('Task cancelled.'));
  options.signal?.addEventListener('abort', abort, { once: true });
  const timer = options.timeout ? setTimeout(() => stop(new Error(`Process timed out after ${options.timeout}ms.`)), options.timeout) : undefined;
  const max = options.maxBuffer ?? 8 * 1024 * 1024;
  child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); options.onOutput?.(chunk.toString(), 'stdout'); if (Buffer.byteLength(stdout) > max) stop(new Error('Process output exceeded its limit.')); });
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); options.onOutput?.(chunk.toString(), 'stderr'); if (Buffer.byteLength(stderr) > max) stop(new Error('Process output exceeded its limit.')); });
  try {
    const code = await new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
    if (stopping) await stopping;
    if (failure || code !== 0) throw Object.assign(failure ?? new Error(`Process exited with code ${code}.`), { stdout, stderr });
    return { stdout, stderr };
  } finally { stopGuard(); clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
}
