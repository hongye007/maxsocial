import assert from 'node:assert/strict';
import {
  buildJobChildrenMap,
  canSubmitMotionPipeline,
  createInitialMotionPipelineState,
  effectiveRefVersionId,
  getRecomputeSteps,
  inferCharacterRoleFromSubTag,
  isOutputStale,
  isRefStale,
  isRefStepSkipped,
  motionPipelineReducer,
  shouldAutoGenerateRef
} from './motion-pipeline';

// 1. Role inference
assert.equal(inferCharacterRoleFromSubTag('makeup_ref'), 'makeup_ref');
assert.equal(inferCharacterRoleFromSubTag('three_view'), 'three_view');
assert.equal(inferCharacterRoleFromSubTag('portrait'), 'portrait');
assert.equal(inferCharacterRoleFromSubTag('lookbook_ref'), 'unknown');
assert.equal(inferCharacterRoleFromSubTag(undefined), 'unknown');

// 2. Path inference: makeup_ref skips step ③; portrait/three_view requires step ③
let state = createInitialMotionPipelineState();
state = motionPipelineReducer(state, { type: 'SET_VIDEO', versionId: 'vid_1' });
state = motionPipelineReducer(state, { type: 'SET_CHARACTER', versionId: 'ref_1', role: 'makeup_ref' });
assert.equal(isRefStepSkipped(state), true);
assert.equal(effectiveRefVersionId(state), 'ref_1');
assert.equal(shouldAutoGenerateRef(state), false);
assert.deepEqual(getRecomputeSteps(state), ['generate']);
assert.equal(canSubmitMotionPipeline(state, false), true);

// Switching to a three_view sheet re-enables step ③
state = motionPipelineReducer(state, { type: 'SET_CHARACTER', versionId: 'sheet_1', role: 'three_view' });
assert.equal(isRefStepSkipped(state), false);
assert.equal(effectiveRefVersionId(state), '');
assert.equal(shouldAutoGenerateRef(state), true);
assert.deepEqual(getRecomputeSteps(state), ['ref', 'generate']);
assert.equal(canSubmitMotionPipeline(state, false), false);
assert.equal(canSubmitMotionPipeline(state, true), true);

// 3. Generating ref clears staleness; upstream changes propagate staleness to ③
state = motionPipelineReducer(state, {
  type: 'SET_GENERATED_REF',
  versionId: 'gen_ref_1',
  previewUrl: 'data:image/png;base64,AAA'
});
assert.equal(isRefStale(state), false);
assert.equal(shouldAutoGenerateRef(state), false);
assert.deepEqual(getRecomputeSteps(state), ['generate']);

// Changing character invalidates ③
state = motionPipelineReducer(state, { type: 'SET_CHARACTER', versionId: 'sheet_2', role: 'three_view' });
assert.equal(isRefStale(state), true);
assert.equal(shouldAutoGenerateRef(state), true);
assert.deepEqual(getRecomputeSteps(state), ['ref', 'generate']);

// Re-generating ref with sheet_2 makes ③ fresh again
state = motionPipelineReducer(state, {
  type: 'SET_GENERATED_REF',
  versionId: 'gen_ref_2',
  previewUrl: 'data:image/png;base64,BBB'
});
assert.equal(isRefStale(state), false);

// Changing outfit spec marks ③ stale
state = motionPipelineReducer(state, { type: 'SET_OUTFIT_SPEC', value: '黑衣皮裤' });
assert.equal(isRefStale(state), true);
state = motionPipelineReducer(state, { type: 'SET_OUTFIT_SPEC', value: '' });
assert.equal(isRefStale(state), false);

// Toggling preserveVideoBackground marks ③ stale
state = motionPipelineReducer(state, { type: 'SET_PRESERVE_BG', value: true });
assert.equal(isRefStale(state), true);
state = motionPipelineReducer(state, {
  type: 'SET_GENERATED_REF',
  versionId: 'gen_ref_3',
  previewUrl: 'data:image/png;base64,CCC'
});
assert.equal(isRefStale(state), false);

// When preserveVideoBackground is true, changing video marks ③ stale
state = motionPipelineReducer(state, { type: 'SET_VIDEO', versionId: 'vid_2' });
assert.equal(isRefStale(state), true);

// 4. Output staleness propagation
state = motionPipelineReducer(state, { type: 'MARK_RUN_SUBMITTED', jobId: 'mt_1' });
assert.equal(isOutputStale(state, true), false);
state = motionPipelineReducer(state, { type: 'SET_ADVANCED', patch: { preset: '576p' } });
assert.equal(isOutputStale(state, true), true);
assert.equal(isOutputStale(state, false), false);

// 5. Cloning a historical job reloads its chain into the pipeline
const cloned = motionPipelineReducer(createInitialMotionPipelineState(), {
  type: 'CLONE_FROM_JOB',
  job: {
    id: 'mt_old',
    sourceVideoVersionId: 'vid_9',
    characterSheetVersionId: 'sheet_9',
    referenceImageVersionId: 'ref_9',
    backgroundMode: 'preserve_source',
    taraStrength: 1.4,
    enableFaceLock: false,
    scheduledMotionInput: {
      motionVideoVersionId: 'vid_9',
      characterSheetVersionId: 'sheet_9',
      referenceImageVersionId: 'ref_9',
      outfit: '白裙清冷',
      preset: '576p',
      delivery1080p: false,
      backgroundMode: 'preserve_source'
    }
  },
  resolvedCharacterRole: 'three_view'
});
assert.equal(cloned.videoVersionId, 'vid_9');
assert.equal(cloned.characterVersionId, 'sheet_9');
assert.equal(cloned.characterRole, 'three_view');
assert.equal(cloned.generatedRefVersionId, 'ref_9');
assert.equal(cloned.preserveVideoBackground, true);
assert.equal(cloned.outfitSpec, '白裙清冷');
assert.equal(cloned.preset, '576p');
assert.equal(cloned.delivery1080p, false);
assert.equal(isRefStale(cloned), false);

// 6. Lineage map groups children by parentJobId
const children = buildJobChildrenMap([
  { id: 'mt_1' },
  { id: 'up2_1', parentJobId: 'mt_1' },
  { id: 'up2_2', parentJobId: 'mt_1' },
  { id: 'sht_1' }
]);
assert.equal(children.get('mt_1')?.length, 2);
assert.equal(children.get('sht_1'), undefined);

console.log('motion-pipeline tests passed');
