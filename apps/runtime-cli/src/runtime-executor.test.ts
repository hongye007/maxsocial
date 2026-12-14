import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { executeRuntimeTask } from './runtime-executor.js';
import { checkCapture, checkOfficialImage } from './mixed-source-evidence.js';
import { maxVisualHold, readFreezeIntervals, summarizeVisualTimeline, visualDetailCuts } from './mixed-source-motion.js';
import { readVerifiedBaselineMedia } from './mixed-source-supplement.js';
import { upsertLocalExecutorProfile, upsertLocalProviderConfig } from './provider-config.js';
import type { AgentTask } from './runtime-client.js';

const verifiedCapture = {
  url: 'https://april-zhu.com/tinycharts/draw/refunds.html',
  viewport: { width: 960, height: 760 }, target: { x: 300, y: 400, width: 100, height: 44 },
  before: 'step 1 of 7 · form sent', after: 'step 2 of 7 · label emailed',
  clickOffset: 1.8, elapsed: 6.4
};
assert.doesNotThrow(() => checkCapture(verifiedCapture, 6.4));
assert.throws(() => checkCapture({ ...verifiedCapture, after: verifiedCapture.before }, 6.4), /before\/after/);
assert.throws(() => checkCapture({ ...verifiedCapture, url: 'https://example.test/refunds.html' }, 6.4), /before\/after/);
assert.throws(() => checkOfficialImage(Buffer.from('GIF89a'), true), /evidence type/);
assert.doesNotThrow(() => checkOfficialImage(Buffer.from('89504e470d0a1a0a', 'hex'), true));

const viewportFreezes = readFreezeIntervals(`lavfi.freezedetect.freeze_start: 2.5
lavfi.freezedetect.freeze_end: 5
lavfi.freezedetect.freeze_start: 6`, 11);
assert.deepEqual(viewportFreezes, [{ start: 2.5, end: 5 }, { start: 6, end: 11 }]);
const stillShot = { id: 'focus-3', kind: 'still' as const, start: 6, end: 11 };
const detailCuts = visualDetailCuts(stillShot, viewportFreezes);
assert.deepEqual(detailCuts.map(cut => cut.start), [230 / 30, 280 / 30]);
const shotBoundaries = [stillShot.start, ...detailCuts.map(cut => cut.start), stillShot.end];
assert.ok(shotBoundaries.slice(1).every((end, index) => end - shotBoundaries[index] < maxVisualHold));
const motionReport = summarizeVisualTimeline([{ text: '第一句', start: 0, end: 7.5 }, { text: '第二句', start: 7.5, end: 11 }],
  [stillShot], detailCuts, viewportFreezes, false);
assert.equal(motionReport.cues[0].effects.length, 0);
assert.equal(motionReport.cues[1].effects.length, 2);
assert.deepEqual(motionReport.cues[1].freezes, [{ start: 6, end: 11 }]);

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-executor-'));
const providerConfigPath = join(tempDir, 'providers.json');
const previousProviderConfig = process.env.MAXSOCIAL_PROVIDER_CONFIG;
const previousDoubaoKey = process.env.DOUBAO_API_KEY;
const previousDoubaoGate = process.env.MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED;
const previousHyperframesGate = process.env.MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED;
const previousLocalCliRealAgentGate = process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED;
const previousLocalCliAgentTimeout = process.env.MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS;
const previousPath = process.env.PATH;

function createTask(kind: string, input: Record<string, unknown>): AgentTask {
  return {
    id: `task_${kind}`,
    workspaceId: 'workspace_1',
    kind,
    input,
    status: 'running'
  };
}

try {
  const previousTask = 'approvedrender01';
  const previousWorkdir = join(tempDir, previousTask, 'workdir');
  await mkdir(previousWorkdir, { recursive: true });
  const currentWorkdir = join(tempDir, 'new-render', 'workdir');
  await mkdir(currentWorkdir, { recursive: true });
  const sample = Buffer.from('GIF89a test evidence');
  const sampleHash = createHash('sha256').update(sample).digest('hex');
  await writeFile(join(previousWorkdir, 'source-0.gif'), sample);
  assert.deepEqual(await readVerifiedBaselineMedia(currentWorkdir, previousTask, 'source-0.gif', sampleHash), sample);
  assert.equal(await readVerifiedBaselineMedia(currentWorkdir, previousTask, 'source-0.gif', '0'.repeat(64)), undefined);
  assert.equal(await readVerifiedBaselineMedia(currentWorkdir, previousTask, '../source-0.gif', sampleHash), undefined);

  const fakeBinDir = join(tempDir, 'bin');
  await mkdir(fakeBinDir);
  const fakeCodexPath = join(fakeBinDir, 'codex');
  await writeFile(
    fakeCodexPath,
    [
      `#!${process.execPath}`,
      'const readline = require("node:readline");',
      'const keepAlive = setInterval(() => {}, 1000);',
      'process.on("SIGTERM", () => { clearInterval(keepAlive); process.exit(0); });',
      'const args = process.argv.slice(2);',
      'if (args[0] === "--version") { console.log("codex-cli test"); process.exit(0); }',
      'if (args[0] !== "app-server") { console.error("expected app-server"); process.exit(3); }',
      'if (!args.includes("--listen") || !args.includes("stdio://")) { console.error("missing stdio listener"); process.exit(4); }',
      'const rl = readline.createInterface({ input: process.stdin });',
      'function write(value) { process.stdout.write(JSON.stringify(value) + "\\n"); }',
      'rl.on("line", (line) => {',
      '  if (!line.trim()) return;',
      '  const req = JSON.parse(line);',
      '  if (req.method === "initialize") { write({ id: req.id, result: { protocolVersion: 2 } }); return; }',
      '  if (req.method === "thread/start") {',
      '    if (req.params.sandbox !== "danger-full-access") { write({ id: req.id, error: { message: "expected danger-full-access thread sandbox" } }); return; }',
      '    write({ id: req.id, result: { thread: { id: "thread_fake_1", sessionId: "session_fake_1", turns: [], cwd: req.params.cwd, status: "running" }, model: "fake-model", modelProvider: "fake", cwd: req.params.cwd } });',
      '    write({ method: "thread/started", params: { thread: { id: "thread_fake_1", sessionId: "session_fake_1", turns: [], cwd: req.params.cwd, status: "running" } } });',
      '    return;',
      '  }',
      '  if (req.method === "thread/name/set") { write({ id: req.id, error: { code: -32600, message: "ephemeral thread does not support metadata updates" } }); return; }',
      '  if (req.method === "turn/start") {',
      '    if (req.params.sandboxPolicy?.type !== "dangerFullAccess") { write({ id: req.id, error: { message: "expected dangerFullAccess turn sandbox" } }); return; }',
      '    const turn = { id: "turn_fake_1", status: "running", items: [], itemsView: "complete", error: null, startedAt: 1, completedAt: null, durationMs: null };',
      '    write({ id: req.id, result: { turn } });',
      '    write({ method: "turn/started", params: { threadId: req.params.threadId, turn } });',
      '    const commentary = { type: "agentMessage", id: "commentary_1", text: "I will inspect the source. token: secret-test-value", phase: "commentary", memoryCitation: null };',
      '    write({ method: "item/started", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: commentary, startedAtMs: 10 } });',
      '    write({ method: "item/agentMessage/delta", params: { threadId: req.params.threadId, turnId: "turn_fake_1", itemId: "commentary_1", delta: commentary.text } });',
      '    write({ method: "item/completed", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: commentary, completedAtMs: 20 } });',
      '    const command = { type: "commandExecution", id: "command_1", command: "cat /private/source.md", cwd: req.params.cwd, processId: null, source: "agent", status: "inProgress", commandActions: [{ type: "read", command: "cat /private/source.md", name: "source.md", path: "/private/source.md" }], aggregatedOutput: null, exitCode: null, durationMs: null };',
      '    write({ method: "item/started", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: command, startedAtMs: 20 } });',
      '    write({ method: "item/completed", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: { ...command, status: "completed", aggregatedOutput: "private output", exitCode: 0, durationMs: 35 }, completedAtMs: 55 } });',
      '    const finalText = "fake streamed codex\\n\\n**Section**\\n\\nPreserved spacing";',
      '    const finalMessage = { type: "agentMessage", id: "final_1", text: finalText, phase: "final_answer", memoryCitation: null };',
      '    write({ method: "item/started", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: finalMessage, startedAtMs: 55 } });',
      '    for (const delta of ["fake streamed codex", "\\n\\n", "**Section**", "\\n\\n", "Preserved spacing"]) {',
      '      write({ method: "item/agentMessage/delta", params: { threadId: req.params.threadId, turnId: "turn_fake_1", itemId: "final_1", delta } });',
      '    }',
      '    write({ method: "item/completed", params: { threadId: req.params.threadId, turnId: "turn_fake_1", item: finalMessage, completedAtMs: 70 } });',
      '    write({ method: "turn/completed", params: { threadId: req.params.threadId, turn: { ...turn, status: "completed", completedAt: 2, durationMs: 100 } } });',
      '    return;',
      '  }',
      '  write({ id: req.id, error: { message: "unexpected method " + req.method } });',
      '});'
    ].join('\n')
  );
  await chmod(fakeCodexPath, 0o755);

  process.env.PATH = fakeBinDir;
  process.env.MAXSOCIAL_PROVIDER_CONFIG = providerConfigPath;
  process.env.DOUBAO_API_KEY = 'secret-doubao-test-value';
  process.env.MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED = 'false';
  process.env.MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED = 'false';
  process.env.MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS = '1000';
  delete process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED;

  await upsertLocalProviderConfig(
    {
      providerId: 'doubao_voice',
      credentialMode: 'local_env',
      credentialEnv: 'DOUBAO_API_KEY',
      settings: {
        speaker: 'zh_male_liufei_uranus_bigtts',
        format: 'mp3'
      }
    },
    providerConfigPath
  );
  await upsertLocalExecutorProfile(
    {
      id: 'chief_editor_codex',
      displayName: 'Chief Editor Codex',
      providerId: 'codex_cli',
      commandName: 'codex',
      fixedArgs: ['--config', 'model="gpt-5"'],
      enabled: true,
      isDefault: true
    },
    providerConfigPath
  );
  await upsertLocalProviderConfig(
    {
      providerId: 'hyperframes',
      credentialMode: 'none',
      settings: {
        outputPath: 'output/final.mp4'
      }
    },
    providerConfigPath
  );
  await upsertLocalProviderConfig(
    {
      providerId: 'openmontage',
      credentialMode: 'none',
      settings: {
        outputDir: 'output/openmontage'
      }
    },
    providerConfigPath
  );

  const cliEvents: Array<{ message: string; metadata?: Record<string, unknown> }> = [];
  const cliAgent = await executeRuntimeTask(
    createTask('local_cli_agent', {
      prompt: '写一个 MaxSocial 选题方向',
      agentId: 'chiefEditor',
      agentName: '主编',
      executorProfileId: 'chief_editor_codex',
      preferredProvider: 'codex_cli',
      cliModels: { codex_cli: 'workspace-default-model' }
    }),
    {
      cwd: join(tempDir, 'workdir'),
      onEvent: (event) => {
        cliEvents.push(event);
      }
    }
  );
  assert.equal(cliAgent.artifact.kind, 'report');
  assert.equal(cliAgent.artifact.metadata?.provider, 'codex_cli');
  assert.equal(cliAgent.artifact.metadata?.dryRun, false);
  assert.equal(cliAgent.artifact.metadata?.realEnabled, true);
  assert.equal(String(cliAgent.result.displayText).includes('fake streamed codex'), true);
  assert.equal(cliAgent.result.displayText, 'fake streamed codex\n\n**Section**\n\nPreserved spacing');
  assert.equal((cliAgent.result.report as Record<string, unknown>).adapter, 'codex-app-server');
  assert.equal((cliAgent.result.report as Record<string, unknown>).threadId, 'thread_fake_1');
  assert.deepEqual((cliAgent.result.report as Record<string, unknown>).commandPreview, [
    fakeCodexPath,
    'app-server',
    '--config',
    'model="gpt-5"',
    '--listen',
    'stdio://'
  ]);
  assert.equal(cliAgent.artifact.metadata?.executorProfileId, 'chief_editor_codex');
  // A model pinned by the executor profile wins over the workspace default model.
  assert.equal((cliAgent.result.report as Record<string, unknown>).model, null);
  await assert.rejects(executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'claude_cli', prompt: 'Unavailable CLI test'
  }), {}), /No local CLI executor is available/);

  const fakeClaudePath = join(fakeBinDir, 'claude');
  await writeFile(fakeClaudePath, "#!/bin/sh\nprintf '%s\\n' '{\"reply\":\"Claude handled this request.\"}'\n", { mode: 0o755 });
  const copilot = await executeRuntimeTask(createTask('project_copilot', {
    preferredProviderId: 'claude_cli', prompt: 'Default CLI routing test', context: { history: [] }
  }), { cwd: join(tempDir, 'workdir') });
  assert.equal(copilot.result.displayText, 'Claude handled this request.');
  assert.match(String(copilot.result.model), /^claude_cli:/);

  await writeFile(fakeClaudePath, "#!/bin/sh\nprintf '%s ' \"$@\"\n", { mode: 0o755 });
  const claudeWithModel = await executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'claude_cli', prompt: 'Workspace model test',
    cliModels: { claude_cli: 'claude-sonnet-5', codex_cli: 'ignored-for-claude', opencode_cli: '--bad' }
  }), { cwd: join(tempDir, 'workdir') });
  assert.match(String(claudeWithModel.result.displayText), /--model claude-sonnet-5 /);
  assert.equal((claudeWithModel.result.report as Record<string, unknown>).model, 'claude-sonnet-5');
  const claudeDefault = await executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'claude_cli', prompt: 'CLI default model test'
  }), { cwd: join(tempDir, 'workdir') });
  assert.doesNotMatch(String(claudeDefault.result.displayText), /--model/);
  assert.equal((claudeDefault.result.report as Record<string, unknown>).model, null);
  const claudeReadOnly = await executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'claude_cli', prompt: 'Read-only order check'
  }), { cwd: join(tempDir, 'workdir'), readOnlyAgent: true });
  const claudeReadOnlyArgs = String(claudeReadOnly.result.displayText);
  assert.ok(claudeReadOnlyArgs.startsWith('--print '));
  assert.ok(claudeReadOnlyArgs.indexOf('Read-only order check') < claudeReadOnlyArgs.indexOf('--mcp-config'));
  assert.match(claudeReadOnlyArgs, /--mcp-config \{"mcpServers":\{\}\}$/);

  const antigravityWorkdir = join(tempDir, 'antigravity', 'workdir');
  await mkdir(antigravityWorkdir, { recursive: true });
  await writeFile(join(fakeBinDir, 'agy'), [
    `#!${process.execPath}`,
    'const assert = require("node:assert/strict");',
    'const args = process.argv.slice(2);',
    'if (args[0] === "--version") { console.log("1.5.9"); process.exit(0); }',
    'assert.equal(args[args.indexOf("--output-format") + 1], "json");',
    'assert.equal(JSON.parse(args[args.indexOf("--settings") + 1]).toolPermission, "strict");',
    'assert.ok(!args.includes("--dangerously-skip-permissions"));',
    'assert.equal(require("node:path").basename(process.cwd()), "workdir");',
    'const prompt = args.find(arg => arg.startsWith("--print="));',
    'if (prompt.includes("Antigravity routing test")) assert.equal(args[0], "--model=gemini-test-model");',
    'if (prompt.includes("Login test")) {',
    '  console.log(JSON.stringify({ status: "ERROR", error: "authentication required (private-login-url)" })); process.exit(1);',
    '}',
    'console.log(JSON.stringify({ status: "SUCCESS", response: JSON.stringify({ reply: "Antigravity handled this request." }) }));'
  ].join('\n'), { mode: 0o755 });
  const agyCopilot = await executeRuntimeTask(createTask('project_copilot', {
    preferredProviderId: 'antigravity_cli', prompt: 'Antigravity routing test', context: { history: [] },
    cliModels: { antigravity_cli: 'gemini-test-model' }
  }), { cwd: antigravityWorkdir });
  assert.equal(agyCopilot.result.displayText, 'Antigravity handled this request.');
  assert.match(String(agyCopilot.result.model), /^antigravity_cli:/);
  const agyReadOnly = await executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'antigravity_cli', prompt: 'Antigravity read-only check'
  }), { cwd: antigravityWorkdir, readOnlyAgent: true });
  assert.match(String(agyReadOnly.result.displayText), /Antigravity handled this request\./);
  await assert.rejects(executeRuntimeTask(createTask('local_cli_agent', {
    preferredProviderId: 'antigravity_cli', prompt: 'Login test'
  }), { cwd: antigravityWorkdir }), { message: /requires local authentication/ });

  assert.ok(cliEvents.some((event) => event.message.includes('Codex app-server thread started')));
  const commentaryEvent = cliEvents.find((event) => event.metadata?.category === 'commentary');
  assert.ok(commentaryEvent?.message.includes('I will inspect the source.'));
  assert.equal(commentaryEvent?.message.includes('secret-test-value'), false);
  assert.equal(commentaryEvent?.metadata?.progress, true);
  assert.ok(
    cliEvents.some(
      (event) =>
        event.metadata?.kind === 'read' &&
        event.metadata?.status === 'running' &&
        event.metadata?.detail === 'source.md'
    )
  );
  assert.ok(
    cliEvents.some(
      (event) =>
        event.metadata?.kind === 'read' &&
        event.metadata?.status === 'completed' &&
        event.metadata?.durationMs === 35
    )
  );
  assert.equal(JSON.stringify(cliEvents).includes('/private/source.md'), false);
  assert.equal(JSON.stringify(cliEvents).includes('private output'), false);

  process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED = 'false';
  const dryRunCliAgent = await executeRuntimeTask(
    createTask('local_cli_agent', {
      prompt: '写一个 MaxSocial 选题方向',
      agentId: 'chiefEditor',
      agentName: '主编',
      preferredProvider: 'codex_cli',
      localAttachments: [
        {
          id: 'attachment_1',
          filename: 'source.txt',
          contentType: 'text/plain',
          byteSize: 131072,
          relativePath: 'attachments/01-source.txt',
          absolutePath: join(tempDir, 'workdir', 'attachments', '01-source.txt')
        }
      ]
    })
  );
  assert.equal(dryRunCliAgent.artifact.metadata?.dryRun, true);
  assert.equal(dryRunCliAgent.artifact.metadata?.realEnabled, false);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('显式关闭'), true);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('请用中文回答，结构包括：结论、建议、下一步。'), false);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('用户正在直接和你对话。请自然回复用户。'), true);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('访问网络、执行本机命令'), true);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('不要修改本机文件'), false);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('attachments/01-source.txt'), true);
  assert.equal(String(dryRunCliAgent.result.displayText).includes('128 KB'), true);

  const structuredDryRunCliAgent = await executeRuntimeTask(
    createTask('local_cli_agent', {
      prompt: '请评估这个选题是否适合小红书',
      agentId: 'chiefEditor',
      agentName: '主编',
      outputContract: 'structured_work',
      preferredProvider: 'codex_cli'
    })
  );
  assert.equal(
    String(structuredDryRunCliAgent.result.displayText).includes('请用中文回答，结构包括：结论、建议、下一步。'),
    true
  );

  const mockAgent = await executeRuntimeTask(
    createTask('mock_media_render', {
      prompt: '介绍本机 Runtime 工作流',
      agentId: 'chiefEditor',
      agentName: '主编'
    })
  );
  assert.equal(mockAgent.artifact.filename, 'agent-response.json');
  assert.equal(mockAgent.result.summary, '主编已生成方向建议。');
  assert.equal(typeof mockAgent.result.displayText, 'string');
  assert.equal(Array.isArray(mockAgent.result.sections), true);
  assert.equal(Array.isArray(mockAgent.result.nextActions), true);

  const voiceover = await executeRuntimeTask(
    createTask('voiceover', {
      text: '你好，这是一个语音测试'
    })
  );
  assert.equal(voiceover.artifact.kind, 'audio');
  assert.equal(voiceover.artifact.contentType, 'audio/mpeg');
  assert.equal(voiceover.artifact.metadata?.provider, 'doubao_voice');
  assert.equal(voiceover.artifact.metadata?.speaker, 'zh_male_liufei_uranus_bigtts');
  assert.equal(voiceover.result.summary, 'Doubao voiceover dry-run complete.');
  assert.equal(JSON.stringify(voiceover).includes('secret-doubao-test-value'), false);

  const render = await executeRuntimeTask(
    createTask('render', {
      compositionPath: 'compositions/demo.html',
      outputPath: 'output/demo.mp4'
    })
  );
  assert.equal(render.artifact.kind, 'video');
  assert.equal(render.artifact.contentType, 'video/mp4');
  assert.equal(render.artifact.metadata?.provider, 'hyperframes');
  assert.equal(render.result.summary, 'HyperFrames render dry-run complete.');

  const mediaPipeline = await executeRuntimeTask(
    createTask('media_pipeline', {
      brief: 'Turn the approved script into a short vertical video.',
      script: 'Use the edited production script.',
      targetPlatform: 'douyin'
    })
  );
  assert.equal(mediaPipeline.artifact.kind, 'report');
  assert.equal(mediaPipeline.artifact.contentType, 'application/json');
  assert.equal(mediaPipeline.artifact.metadata?.provider, 'openmontage');
  assert.equal(mediaPipeline.artifact.metadata?.dryRun, true);
  assert.equal(mediaPipeline.result.summary, 'OpenMontage media pipeline dry-run complete.');
  assert.equal(((mediaPipeline.result.report as Record<string, unknown>).requestPreview as Record<string, unknown>).briefChars, 'Use the edited production script.'.length);

  const htmlPlayerTask = await executeRuntimeTask(
    createTask('render', {
      renderEngine: 'html-player',
      htmlPlayerProduction: {
        outDir: join(tempDir, 'html-player-out'),
        shapes: ['16:9', '9:16'],
        renderMp4: false,
        spec: {
          title: 'Runtime HTML Player Test',
          duration: 1.0,
          fps: 10,
          shots: [
            { id: 's1', start: 0, end: 0.5, kind: 'chapter_card', stepNumber: '01', title: '开场' },
            { id: 's2', start: 0.5, end: 1.0, kind: 'metric_punch', title: '100%', subtitle: 'MIT 默认底座' }
          ]
        }
      }
    })
  );
  assert.equal(htmlPlayerTask.artifact.metadata?.provider, 'html-player');
  assert.equal(htmlPlayerTask.artifact.metadata?.license, 'MIT');
  assert.equal(htmlPlayerTask.artifact.metadata?.failedGates, 0);
  assert.equal(htmlPlayerTask.artifact.contentType, 'text/html');
} finally {
  if (previousProviderConfig === undefined) {
    delete process.env.MAXSOCIAL_PROVIDER_CONFIG;
  } else {
    process.env.MAXSOCIAL_PROVIDER_CONFIG = previousProviderConfig;
  }

  if (previousDoubaoKey === undefined) {
    delete process.env.DOUBAO_API_KEY;
  } else {
    process.env.DOUBAO_API_KEY = previousDoubaoKey;
  }

  if (previousDoubaoGate === undefined) {
    delete process.env.MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED;
  } else {
    process.env.MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED = previousDoubaoGate;
  }

  if (previousHyperframesGate === undefined) {
    delete process.env.MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED;
  } else {
    process.env.MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED = previousHyperframesGate;
  }

  if (previousLocalCliRealAgentGate === undefined) {
    delete process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED;
  } else {
    process.env.MAXSOCIAL_LOCAL_CLI_REAL_AGENT_ENABLED = previousLocalCliRealAgentGate;
  }

  if (previousLocalCliAgentTimeout === undefined) {
    delete process.env.MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS;
  } else {
    process.env.MAXSOCIAL_LOCAL_CLI_AGENT_TIMEOUT_MS = previousLocalCliAgentTimeout;
  }

  if (previousPath === undefined) {
    delete process.env.PATH;
  } else {
    process.env.PATH = previousPath;
  }

  await rm(tempDir, { recursive: true, force: true });
}

console.log('runtime executor tests passed');
