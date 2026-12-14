import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';
import { access } from 'node:fs/promises';
import { assertAvailablePorts } from './local-ports.mjs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadServerEnv } from '../packages/config/dist/index.js';

const env = loadServerEnv();
for (const gate of ['MAXSOCIAL_TELEGRAM_REAL_SEND_ENABLED', 'MAXSOCIAL_SLACK_REAL_SEND_ENABLED', 'MAXSOCIAL_DISCORD_REAL_SEND_ENABLED', 'MAXSOCIAL_SMTP_REAL_SEND_ENABLED']) {
  if (process.env[gate] === 'true') throw new Error(`Local candidate requires ${gate}=false.`);
}
await assertAvailablePorts([env.API_PORT, env.WEB_PORT]);
const api = fileURLToPath(new URL('../apps/api/dist/main.js', import.meta.url));
await access(api);
await access(new URL('../apps/web/.next/BUILD_ID', import.meta.url));
const next = createRequire(new URL('../apps/web/package.json', import.meta.url)).resolve('next/dist/bin/next');
const childEnv = { ...process.env, NODE_ENV: 'production' };
const children = [spawn(process.execPath, [api], { cwd: new URL('../apps/api', import.meta.url), env: childEnv, stdio: 'inherit' }), spawn(process.execPath, [next, 'start', '-p', String(env.WEB_PORT)], { cwd: new URL('../apps/web', import.meta.url), env: childEnv, stdio: 'inherit' })];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true; process.exitCode = code;
  children.forEach(child => { if (child.exitCode === null) child.kill('SIGTERM'); });
}
children.forEach(child => { child.on('error', () => stop(1)); child.on('exit', code => { if (!stopping) stop(code || 1); }); });
process.on('SIGINT', () => stop(0)); process.on('SIGTERM', () => stop(0));
console.log(`Local candidate: API ${env.API_URL}; Web ${env.WEB_URL}. Workers and external delivery remain inactive.`);
