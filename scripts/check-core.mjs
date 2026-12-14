import process from 'node:process';
import { spawn } from 'node:child_process';
import { loadServerEnv } from '../packages/config/dist/index.js';
loadServerEnv();
const child = spawn('pnpm', ['smoke:baseline'], { env: process.env, stdio: 'inherit' });
child.on('error', () => { process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
