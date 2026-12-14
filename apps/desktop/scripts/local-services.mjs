import { URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { readFile, access } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createConnection } from 'node:net';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const profile = JSON.parse(await readFile(process.argv[2], 'utf8'));
const configured = JSON.parse(await readFile(profile.environmentFile, 'utf8'));
for (const flag of ['MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED', 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED', 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED', 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED']) if (configured[flag] === 'true') throw new Error('Local desktop does not enable external delivery.');
if (configured.API_URL !== profile.apiUrl || configured.WEB_URL !== profile.webUrl) throw new Error('Local URL configuration mismatch.');
const env = { ...process.env, ...configured, NODE_ENV: 'production', MAXSOCIAL_API_HOST: '127.0.0.1' }; delete env.ELECTRON_RUN_AS_NODE;
const contentRoot = process.argv[3];
if (!contentRoot || !isAbsolute(contentRoot)) throw new Error('Missing resolved local content directory.');
env.MAXSOCIAL_SERVER_ARTIFACT_DIR = contentRoot;
if (profile.outboundProxy !== undefined) env.MAXSOCIAL_OUTBOUND_PROXY = profile.outboundProxy;
const run = promisify(execFile);
try { await run(profile.docker, ['info', '--format', '{{.ServerVersion}}'], { timeout: 5000 }); }
catch { await run('/usr/bin/open', ['-a', 'Docker']); let ready = false; for (let i = 0; i < 90; i++) { await delay(1000); try { await run(profile.docker, ['info', '--format', '{{.ServerVersion}}'], { timeout: 2000 }); ready = true; break; } catch { /* Docker is starting. */ } } if (!ready) throw new Error('Docker is not ready.'); }
const state = await run(profile.docker, ['inspect', profile.postgresContainer, '--format', '{{.State.Running}}']);
if (state.stdout.trim() !== 'true') await run(profile.docker, ['start', profile.postgresContainer]);
const children = []; let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; process.exitCode = code; children.forEach(child => child.kill('SIGTERM')); process.disconnect?.(); }
process.on('SIGTERM', () => stop()); process.on('SIGINT', () => stop()); process.on('disconnect', () => stop());
async function occupied(address) { const u = new URL(address); return new Promise(resolve => { const socket = createConnection({ host: u.hostname, port: Number(u.port) }); socket.once('connect', () => { socket.destroy(); resolve(true); }); socket.once('error', () => { socket.destroy(); resolve(false); }); socket.setTimeout(1000, () => { socket.destroy(); resolve(true); }); }); }
async function healthy(address, api) { try { const r = await fetch(address + (api ? '/health/db' : '/login'), { signal: AbortSignal.timeout(1500) }); if (!r.ok) return false; return api ? (await r.json()).service === 'database' : (await r.text()).includes('MaxSocial'); } catch { return false; } }
async function ensure(address, api) {
  if (await healthy(address, api)) return;
  if (await occupied(address)) throw new Error('A local service port is occupied by an unhealthy or different service. No process was stopped.');
  const entry = join(profile.project, api ? 'apps/api/dist/main.js' : 'apps/web/node_modules/next/dist/bin/next'); await access(entry);
  const child = spawn(profile.node, api ? [entry] : [entry, 'start', '-H', '127.0.0.1', '-p', String(new URL(address).port)], { cwd: join(profile.project, api ? 'apps/api' : 'apps/web'), env, stdio: ['ignore', 'inherit', 'inherit'] }); children.push(child);
  child.once('error', () => stop(1)); child.once('exit', () => { if (!stopping) stop(1); });
  for (let i = 0; i < 90; i++) { if (stopping) throw new Error('Local service exited.'); if (await healthy(address, api)) return; await delay(500); }
  throw new Error('Local service health timeout.');
}
try { await ensure(profile.apiUrl, true); await ensure(profile.webUrl, false); process.send?.({ ready: true }); console.log('MaxSocial local services ready. External delivery remains disabled.'); }
catch { console.error('Local services failed. Check database availability, build files and configured ports.'); stop(1); }
