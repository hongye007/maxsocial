import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { loadLocalProviderConfig, toLocalProviderStatus } from './provider-config.js';
import type { RuntimeExecutionOptions, RuntimeExecutionResult } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';

import { runControlledProcess } from './controlled-process.js';
const defaultOutputPath = 'output/final.mp4';

type HyperframesRenderResult = {
  dryRun: boolean;
  byteSize: number;
  localFilePath?: string;
  commandPreview: string[];
  stdout: string;
  stderr: string;
};

export async function executeHyperframesTask(task: AgentTask, options: RuntimeExecutionOptions = {}): Promise<RuntimeExecutionResult> {
  const config = await loadLocalProviderConfig();
  const status = toLocalProviderStatus('hyperframes', config);
  const entry = config.providers.hyperframes;
  const compositionPath = readString(task.input.compositionPath) ?? readString(task.input.composition) ?? 'index.html';
  const outputPath = readString(task.input.outputPath) ?? entry?.settings.outputPath ?? defaultOutputPath;
  const realEnabled = process.env.MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED === 'true';
  const render = realEnabled
    ? await renderHyperframes({ compositionPath, outputPath }, options.signal)
    : createDryRunRender({ compositionPath, outputPath });
  const report = {
    taskId: task.id,
    provider: 'hyperframes',
    adapter: 'hyperframes-cli',
    dryRun: render.dryRun,
    realEnabled,
    configured: status.configured,
    plaintextCredentialIncluded: false,
    commandPreview: render.commandPreview,
    outputPath,
    stdout: render.stdout,
    stderr: render.stderr,
    completedAt: new Date().toISOString()
  };

  return {
    eventMessage: render.dryRun
      ? 'HyperFrames adapter produced dry-run render metadata.'
      : 'HyperFrames adapter completed render command.',
    artifact: {
      kind: 'video',
      filename: outputPath.split('/').at(-1) ?? 'final.mp4',
      contentType: 'video/mp4',
      byteSize: render.byteSize,
      ...(render.localFilePath ? { localFilePath: render.localFilePath } : {}),
      metadata: {
        provider: 'hyperframes',
        adapter: 'hyperframes-cli',
        dryRun: render.dryRun,
        realEnabled,
        compositionPath,
        outputPath,
        plaintextCredentialIncluded: false
      }
    },
    result: {
      summary: render.dryRun ? 'HyperFrames render dry-run complete.' : 'HyperFrames render complete.',
      report
    }
  };
}

async function renderHyperframes(input: { compositionPath: string; outputPath: string }, signal?: AbortSignal): Promise<HyperframesRenderResult> {
  const args = ['hyperframes', 'render', input.compositionPath, '--output', input.outputPath];
  const result = await runControlledProcess('npx', args, {
    signal,
    timeout: 10 * 60 * 1000,
    maxBuffer: 1024 * 1024
  });
  const localFilePath = resolve(input.outputPath);
  const output = await stat(localFilePath).catch(() => null);

  if (!output?.isFile() || output.size <= 0) {
    throw new Error(`HyperFrames render did not produce output file at ${localFilePath}.`);
  }

  return {
    dryRun: false,
    byteSize: output.size,
    localFilePath,
    commandPreview: ['npx', ...args],
    stdout: truncate(result.stdout),
    stderr: truncate(result.stderr)
  };
}

function createDryRunRender(input: { compositionPath: string; outputPath: string }): HyperframesRenderResult {
  return {
    dryRun: true,
    byteSize: 1024,
    commandPreview: ['npx', 'hyperframes', 'render', input.compositionPath, '--output', input.outputPath],
    stdout: 'dry-run: hyperframes render command not executed',
    stderr: ''
  };
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function truncate(value: string): string {
  return value.length > 4000 ? `${value.slice(0, 4000)}...` : value;
}
