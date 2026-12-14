import { loadLocalProviderConfig, toLocalProviderStatus } from './provider-config.js';
import type { RuntimeExecutionResult } from './mock-executor.js';
import type { AgentTask } from './runtime-client.js';

const defaultOutputDir = 'output/openmontage';

export async function executeOpenMontageTask(task: AgentTask): Promise<RuntimeExecutionResult> {
  const config = await loadLocalProviderConfig();
  const status = toLocalProviderStatus('openmontage', config);
  const entry = config.providers.openmontage;
  const brief = readText(task.input);
  const targetPlatform = readString(task.input.targetPlatform) ?? readString(task.input.platform) ?? 'short_video';
  const outputDir = readString(task.input.outputDir) ?? entry?.settings.outputDir ?? defaultOutputDir;
  const realEnabled = process.env.MAXSOCIAL_OPENMONTAGE_REAL_PIPELINE_ENABLED === 'true';

  if (realEnabled) {
    throw new Error('OpenMontage real pipeline execution is not enabled by a reviewed adapter.');
  }

  const report = {
    taskId: task.id,
    provider: 'openmontage',
    adapter: 'openmontage-pipeline',
    dryRun: true,
    realEnabled,
    configured: status.configured,
    plaintextCredentialIncluded: false,
    requestPreview: {
      briefChars: brief.length,
      targetPlatform,
      outputDir
    },
    pipelinePlan: {
      steps: [
        'analyze_media_brief',
        'plan_voiceover',
        'plan_captions',
        'plan_hyperframes_render',
        'package_outputs'
      ],
      expectedOutputs: [
        `${outputDir}/media-plan.json`,
        `${outputDir}/voiceover.mp3`,
        `${outputDir}/captions.srt`,
        `${outputDir}/final.mp4`,
        `${outputDir}/cover.png`,
        `${outputDir}/render-report.json`,
        `${outputDir}/provider-decisions.json`
      ]
    },
    completedAt: new Date().toISOString()
  };
  const serializedReport = JSON.stringify(report);

  return {
    eventMessage: 'OpenMontage adapter produced dry-run media pipeline metadata.',
    artifact: {
      kind: 'report',
      filename: 'openmontage-pipeline-report.json',
      contentType: 'application/json',
      byteSize: Buffer.byteLength(serializedReport),
      metadata: {
        provider: 'openmontage',
        adapter: 'openmontage-pipeline',
        dryRun: true,
        realEnabled,
        outputDir,
        targetPlatform,
        plaintextCredentialIncluded: false
      }
    },
    result: {
      summary: 'OpenMontage media pipeline dry-run complete.',
      report
    }
  };
}

function readText(input: Record<string, unknown>): string {
  const value = readString(input.script) ?? readString(input.brief) ?? readString(input.text);
  if (!value) {
    throw new Error('media_pipeline task input requires brief, script, or text.');
  }

  return value;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
