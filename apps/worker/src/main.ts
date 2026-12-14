import { loadServerEnv } from '@maxsocial/config';
import { createHealthStatus } from '@maxsocial/shared';

const env = loadServerEnv();
const mode = process.env.MAXSOCIAL_WORKER_MODE ?? 'health';

if (mode === 'notification-digest-once') {
  await runNotificationDigestOnce();
} else if (mode === 'notification-digest-scheduler') {
  await runNotificationDigestScheduler();
} else {
  const health = createHealthStatus('worker');

  console.log(`MaxSocial worker placeholder started in ${env.NODE_ENV} mode.`);
  console.log(JSON.stringify(health));
}

async function runNotificationDigestOnce() {
  const result = await processNotificationDigest({
    trigger: 'worker_once',
    worker: 'notification_digest_once',
    startedAt: new Date().toISOString()
  });

  console.log(JSON.stringify(result));
}

async function runNotificationDigestScheduler() {
  const intervalMs = readPositiveIntegerEnv('MAXSOCIAL_WORKER_INTERVAL_MS', 60 * 60 * 1000);
  const maxTicks = readPositiveIntegerEnv('MAXSOCIAL_WORKER_MAX_TICKS', Number.POSITIVE_INFINITY);
  let tick = 0;

  console.log(
    JSON.stringify({
      worker: 'notification_digest_scheduler',
      apiUrl: env.API_URL,
      intervalMs,
      maxTicks: Number.isFinite(maxTicks) ? maxTicks : null,
      status: 'started'
    })
  );

  while (tick < maxTicks) {
    tick += 1;
    const startedAt = new Date().toISOString();

    try {
      const result = await processNotificationDigest({
        trigger: 'worker_scheduler',
        worker: 'notification_digest_scheduler',
        tick,
        startedAt
      });
      console.log(
        JSON.stringify({
          ...result,
          worker: 'notification_digest_scheduler_tick',
          tick,
          startedAt,
          finishedAt: new Date().toISOString()
        })
      );
    } catch (caught) {
      console.error(
        JSON.stringify({
          worker: 'notification_digest_scheduler_tick',
          tick,
          startedAt,
          finishedAt: new Date().toISOString(),
          status: 'failed',
          message: caught instanceof Error ? caught.message : 'Notification digest scheduler failed.'
        })
      );
    }

    if (tick >= maxTicks) {
      break;
    }

    await delay(intervalMs);
  }

  console.log(
    JSON.stringify({
      worker: 'notification_digest_scheduler',
      status: 'stopped',
      ticks: tick
    })
  );
}

async function processNotificationDigest(input: {
  trigger: 'worker_once' | 'worker_scheduler';
  worker: string;
  tick?: number;
  startedAt: string;
}) {
  const workspaceId = requireEnv('MAXSOCIAL_WORKSPACE_ID');
  const authToken = requireEnv('MAXSOCIAL_AUTH_TOKEN');
  const response = await fetch(
    `${env.API_URL}/workspaces/${workspaceId}/notification-deliveries/process`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(10_000)
    }
  );
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(`Notification digest worker failed with ${response.status}: ${text}`);
  }

  return {
    worker: 'notification_digest_once',
    apiUrl: env.API_URL,
    workspaceId,
    processedJobs: body?.processedJobs ?? 0,
    enqueuedDigestJobs: body?.enqueuedDigestJobs ?? 0,
    resultSummary: body?.resultSummary ?? { delivered: 0, skipped: 0, failed: 0 },
    digest: body?.digest ?? null,
    provider: body?.provider ?? null,
    trigger: body?.trigger ?? input.trigger,
    apiWorker: body?.worker ?? input.worker,
    apiTick: body?.tick ?? input.tick ?? null
  };
}

function requireEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required for ${mode}.`);
  }

  return value;
}

function readPositiveIntegerEnv(name: string, fallback: number) {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return parsed;
}

function delay(durationMs: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, durationMs);
  });
}
