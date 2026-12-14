import assert from 'node:assert/strict';
import test from 'node:test';
import { CharacterSwapService } from './character-swap.service.js';

function createMocks() {
  const settings = new Map<string, unknown>();
  const audits: unknown[] = [];
  const prisma = {
    systemSetting: {
      findUnique: async ({ where }: { where: { scope_key: { scope: string; key: string } } }) => {
        const val = settings.get(`${where.scope_key.scope}:${where.scope_key.key}`);
        return val ? { value: val } : null;
      },
      upsert: async ({ where, create, update }: { where: { scope_key: { scope: string; key: string } }; create: { value: unknown }; update: { value: unknown } }) => {
        const k = `${where.scope_key.scope}:${where.scope_key.key}`;
        settings.set(k, settings.has(k) ? update.value : create.value);
        return { value: settings.get(k) };
      }
    },
    auditEvent: {
      create: async ({ data }: { data: unknown }) => {
        audits.push(data);
        return data;
      }
    },
    fileVersion: {
      findFirst: async () => null
    }
  };
  const access = {
    requireMembership: async () => ({ role: 'owner' })
  };
  const library = {
    upload: async () => ({ versionId: 'ver_out_1', referenceId: 'ref_out_1' })
  };
  return { prisma, access, library, settings, audits };
}

test('CharacterSwapService.status reports unconfigured when no GPU worker is set', async () => {
  const prevUrl = process.env.MAXSOCIAL_GPU_WORKER_URL;
  delete process.env.MAXSOCIAL_GPU_WORKER_URL;
  try {
    const { prisma, access, library } = createMocks();
    const svc = new CharacterSwapService(prisma as never, access as never, library as never);
    const res = await svc.status('user_1', 'ws_1');
    assert.deepEqual(res, { configured: false, healthy: false });
  } finally {
    if (prevUrl !== undefined) process.env.MAXSOCIAL_GPU_WORKER_URL = prevUrl;
  }
});

test('CharacterSwapService.startJob rejects requests without portrait consent', async () => {
  const { prisma, access, library } = createMocks();
  const svc = new CharacterSwapService(prisma as never, access as never, library as never);
  await assert.rejects(
    () =>
      svc.startJob('user_1', 'ws_1', {
        sourceVideoVersionId: 'v_src',
        characterSheetVersionId: 'v_sheet',
        mode: 'full_character',
        loraStrength: 1.25,
        expansionPx: 96,
        enableFaceLock: true,
        faceLockBlend: 0.85,
        upscale2k: true,
        consentConfirmed: false
      }),
    /肖像授权/
  );
});

test('CharacterSwapService.listJobs returns workspace-scoped jobs list', async () => {
  const { prisma, access, library } = createMocks();
  const svc = new CharacterSwapService(prisma as never, access as never, library as never);
  const res = await svc.listJobs('user_1', 'ws_1');
  assert.deepEqual(res, { jobs: [] });
});
