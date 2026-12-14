import assert from 'node:assert/strict';
import type { Prisma } from '@maxsocial/db';
import { finalizeWork, requestWorkRevision, unfinalizeWorkIfMaster, withdrawWorkRevision } from './work-finalization.js';

function createMockTx(initial: Record<string, unknown>) {
  const project: Record<string, unknown> = {
    id: 'proj_1',
    workspaceId: 'ws_1',
    status: 'reviewing',
    headRevisionId: 'rev_1',
    confirmedRevisionId: 'rev_1',
    finalizedAt: null,
    finalizedVersion: 0,
    finalizedVideoVersionId: null,
    finalizedRevisionId: null,
    revisionRequestedAt: null,
    revisionRequestNote: null,
    revisionRequestSource: null,
    stageMetadata: { primaryConversationId: 'conv_1' },
    ...initial
  };
  const audits: Array<{ action: string; metadata: Record<string, unknown> }> = [];
  const messages: Array<{ content: string }> = [];

  const tx = {
    contentProject: {
      async findFirst({ where }: { where: Record<string, unknown> }) {
        if (where.id !== project.id || where.workspaceId !== project.workspaceId) return null;
        if (where.status && typeof where.status === 'object' && 'not' in where.status && project.status === (where.status as { not: string }).not) return null;
        return { ...project };
      },
      async update({ data }: { data: Record<string, unknown> }) {
        Object.assign(project, data);
        return { ...project };
      }
    },
    agentConversationMessage: {
      async create({ data }: { data: { content: string } }) {
        messages.push({ content: data.content });
        return data;
      }
    },
    auditEvent: {
      async create({ data }: { data: { action: string; metadata: Record<string, unknown> } }) {
        audits.push({ action: data.action, metadata: data.metadata });
        return data;
      }
    }
  } as unknown as Prisma.TransactionClient;

  return { tx, project, audits, messages };
}

async function run() {
  // 1. Cannot request revision before finalization.
  {
    const { tx } = createMockTx({});
    await assert.rejects(
      () => requestWorkRevision(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', note: 'trim intro' }),
      /WORK_NOT_FINALIZED|尚未定稿/
    );
  }

  // 2. Finalize v1, idempotent replay, request revision, finalize v2.
  {
    const { tx, project, audits, messages } = createMockTx({});
    const first = await finalizeWork(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_1', source: 'production_review' });
    assert.deepEqual(first, { finalizedVersion: 1, replayed: false });
    assert.equal(project.status, 'approved');
    assert.equal(project.finalizedVersion, 1);

    const replay = await finalizeWork(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_1', source: 'production_review' });
    assert.deepEqual(replay, { finalizedVersion: 1, replayed: true });
    assert.equal(audits.length, 1);

    const req = await requestWorkRevision(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_2', note: '前三秒太慢', platform: 'tiktok' });
    assert.equal(req.fromVersion, 1);
    assert.equal(project.status, 'editing');
    assert.equal(project.revisionRequestNote, '前三秒太慢');
    assert.equal(messages.length, 1);
    assert.ok(messages[0]!.content.includes('前三秒太慢'));

    // Duplicate revision request is rejected.
    await assert.rejects(
      () => requestWorkRevision(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_2', note: 'again' }),
      /REVISION_ALREADY_REQUESTED|已在修改中/
    );

    // Finalizing new video clears revision request and bumps to v2.
    const second = await finalizeWork(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_2', source: 'production_review' });
    assert.deepEqual(second, { finalizedVersion: 2, replayed: false });
    assert.equal(project.status, 'approved');
    assert.equal(project.revisionRequestedAt, null);
    assert.equal(project.finalizedVideoVersionId, 'vid_2');
  }

  // 3. Withdraw revision restores approved status; unfinalize only affects the current master.
  {
    const { tx, project } = createMockTx({});
    await finalizeWork(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_1', source: 'conversation_release' });
    await requestWorkRevision(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_2', note: 'fix subtitle' });
    const withdrawn = await withdrawWorkRevision(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1' });
    assert.deepEqual(withdrawn, { withdrawn: true });
    assert.equal(project.status, 'approved');
    assert.equal(project.revisionRequestedAt, null);

    assert.equal(await unfinalizeWorkIfMaster(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_other', reason: 'stale' }), false);
    assert.equal(await unfinalizeWorkIfMaster(tx, { workspaceId: 'ws_1', projectId: 'proj_1', userId: 'u_1', videoVersionId: 'vid_1', reason: 'revoked' }), true);
    assert.equal(project.finalizedAt, null);
    assert.equal(project.status, 'reviewing');
  }

  console.log('work-finalization tests passed');
}

void run();
