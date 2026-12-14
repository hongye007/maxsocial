// Run the hermetic smoke suite against an already running API/Web.
//
//   pnpm smoke:suite          every smoke that needs no fixtures, live services or local CLIs
//   pnpm e2e:core             only the core commercial chain
//
// Each smoke runs with an isolated MAXSOCIAL_HOME so local Runtime config, artifacts and logs never
// touch ~/.maxsocial. Configure the target with API_URL / WEB_URL (defaults: localhost:4000/3000).
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';

const core = [
  'smoke:health', 'smoke:auth', 'smoke:workspaces', 'smoke:permissions', 'smoke:channels',
  'smoke:recommendations', 'smoke:projects', 'smoke:core', 'smoke:publishing', 'smoke:work-handoff', 'smoke:feedback', 'smoke:notifications',
  'smoke:content-rhythm', 'smoke:web-auth', 'smoke:web-publishing'
];
const extended = [
  'smoke:reference-extraction', 'smoke:video-direction', 'smoke:google', 'smoke:ai-console', 'smoke:local-runtime', 'smoke:runtime-cli', 'smoke:agent-input-attachments',
  'smoke:telegram-v1', 'smoke:telegram-live-readiness', 'smoke:virtual-team-skills', 'smoke:production-batches',
  'smoke:conversation-voice-review', 'smoke:web-ai-console', 'smoke:web-channels',
  'smoke:web-calendar', 'smoke:web-projects', 'smoke:web-topics', 'smoke:system-settings', 'smoke:agent-profiles'
];
// Opt-in only: smoke:web-trend-radar (live tl1.com/GitHub), smoke:agent-input-attachments-e2e (local
// Codex CLI), smoke:telegram-live (real send). Retired milestone scripts live in scripts/archive/.

const suite = process.argv[2] === 'core' ? core : [...core, ...extended];
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? 240000);
const results = [];

for (const name of suite) {
  const home = await mkdtemp(join(tmpdir(), 'maxsocial-smoke-home-'));
  const started = Date.now();
  const code = await new Promise((resolve) => {
    const child = spawn('pnpm', ['run', '--silent', name], {
      env: { ...process.env, MAXSOCIAL_HOME: home },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ }
    }, timeoutMs);
    child.on('exit', (exitCode, signal) => {
      clearTimeout(timer);
      if (exitCode !== 0) console.log(output.split('\n').filter((line) => line.trim()).slice(-15).join('\n'));
      resolve(signal ? signal : exitCode);
    });
  });
  await rm(home, { recursive: true, force: true });
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({ name, code });
  console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${name} (${seconds}s)`);
}

const failed = results.filter((result) => result.code !== 0);
console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? `; failed: ${failed.map((r) => r.name).join(', ')}` : ''}`);
process.exitCode = failed.length ? 1 : 0;
