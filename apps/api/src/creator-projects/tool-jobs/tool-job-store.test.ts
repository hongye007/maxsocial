import assert from 'node:assert/strict';
import {
  selectLegacyJobsForImport,
  toolJobRecordToRow,
  toolJobRowToRecord,
  type ToolJobRecordShape
} from './tool-job-store.js';
import { toolPublishingUrl } from './finalized-work.js';

interface SampleJob extends ToolJobRecordShape {
  workerJobId: string;
  progress: number;
  referenceImageVersionId?: string;
}

const createdAt = '2026-12-09T10:00:00.000Z';
const updatedAt = '2026-12-09T10:05:00.000Z';

const sample: SampleJob = {
  id: 'mt_abc123',
  workspaceId: 'ws_1',
  kind: 'motion_transfer',
  status: 'succeeded',
  stage: 'completed',
  parentJobId: 'sht_parent01',
  projectId: 'proj_1',
  promotedProjectId: 'proj_2',
  workerJobId: 'gpu_1',
  progress: 100,
  referenceImageVersionId: 'ver_ref1',
  createdAt,
  updatedAt
};

// Round-trip: record -> row -> record preserves indexed columns and payload fields
const rowData = toolJobRecordToRow(sample);
assert.equal(rowData.id, 'mt_abc123');
assert.equal(rowData.workspaceId, 'ws_1');
assert.equal(rowData.kind, 'motion_transfer');
assert.equal(rowData.status, 'succeeded');
assert.equal(rowData.stage, 'completed');
assert.equal(rowData.parentJobId, 'sht_parent01');
assert.equal(rowData.projectId, 'proj_1');
assert.equal(rowData.promotedProjectId, 'proj_2');
assert.equal(rowData.createdAt.toISOString(), createdAt);

const roundTripped = toolJobRowToRecord<SampleJob>({
  ...rowData,
  updatedAt: new Date(updatedAt)
});
assert.deepEqual(roundTripped, sample);

// Columns win over stale payload values when reconstructing record
const overridden = toolJobRowToRecord<SampleJob>({
  ...rowData,
  status: 'failed',
  stage: 'failed',
  parentJobId: null,
  promotedProjectId: null,
  updatedAt: new Date(updatedAt)
});
assert.equal(overridden.status, 'failed');
assert.equal(overridden.stage, 'failed');
assert.equal(overridden.parentJobId, undefined);
assert.equal(overridden.promotedProjectId, undefined);
assert.equal(overridden.referenceImageVersionId, 'ver_ref1');

// Default kind fallback when omitted
const defaultKindRow = toolJobRecordToRow({
  id: 'csw_1',
  workspaceId: 'ws_1',
  status: 'queued',
  stage: 'queued',
  createdAt,
  updatedAt
});
assert.equal(defaultKindRow.kind, 'character_swap');

// Legacy import filtering: workspace scoping, dedup (first wins), malformed entries dropped
const imported = selectLegacyJobsForImport<SampleJob>(
  {
    jobs: [
      null,
      'invalid',
      { id: '', status: 'queued' },
      { id: 'mt_keep', workspaceId: 'ws_1', status: 'succeeded', stage: 'completed', workerJobId: 'w1', progress: 100 },
      { id: 'mt_keep', workspaceId: 'ws_1', status: 'failed', stage: 'failed', workerJobId: 'w2', progress: 0 },
      { id: 'mt_other_ws', workspaceId: 'ws_2', status: 'succeeded', stage: 'completed', workerJobId: 'w3', progress: 100 },
      { id: 'mt_no_ws', status: 'scheduled', workerJobId: '', progress: 0 }
    ]
  },
  'ws_1'
);
assert.equal(imported.length, 2);
assert.equal(imported[0]?.id, 'mt_keep');
assert.equal(imported[0]?.status, 'succeeded');
assert.equal(imported[1]?.id, 'mt_no_ws');
assert.equal(imported[1]?.workspaceId, 'ws_1');
assert.equal(imported[1]?.stage, 'scheduled');

assert.deepEqual(selectLegacyJobsForImport(null, 'ws_1'), []);
assert.deepEqual(selectLegacyJobsForImport({ jobs: 'not-array' }, 'ws_1'), []);

// Publishing handoff URL format
assert.equal(toolPublishingUrl('proj_123'), '/publishing?workId=proj_123');
assert.equal(toolPublishingUrl('a b/c'), '/publishing?workId=a%20b%2Fc');

console.log('tool-job-store tests passed');
