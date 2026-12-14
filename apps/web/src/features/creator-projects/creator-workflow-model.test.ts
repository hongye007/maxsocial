import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { projectWorkspaceV1Schema } from '@maxsocial/shared';

import { deriveCreatorWorkflow, selectWorkspaceContent } from './creator-workflow-model';

const fixtureUrl = new URL('../../../../../packages/shared/tests/fixtures/project-workspace-v1/two-content-two-channel.json', import.meta.url);
const workspace = projectWorkspaceV1Schema.parse(JSON.parse(readFileSync(fixtureUrl, 'utf8')));
const video = selectWorkspaceContent(workspace, 'content-a');
const image = selectWorkspaceContent(workspace, 'content-b');

assert.ok(video);
assert.ok(image);
assert.equal(selectWorkspaceContent(workspace, 'missing')?.id, 'content-a');

const videoWorkflow = deriveCreatorWorkflow(video);
assert.equal(videoWorkflow.briefConfirmed, true);
assert.equal(videoWorkflow.productionPlanned, true, 'a creation preset is a valid lightweight production plan');
assert.equal(videoWorkflow.reviewApproved, true);
assert.equal(videoWorkflow.channelCount, 2);
assert.equal(videoWorkflow.publishedChannelCount, 1);
assert.equal(videoWorkflow.publishingChannelCount, 1);
assert.equal(videoWorkflow.releaseCompleted, false, 'one publication must not complete the other channel');

const imageWorkflow = deriveCreatorWorkflow(image);
assert.equal(imageWorkflow.briefConfirmed, false);
assert.equal(imageWorkflow.productionPlanned, false);
assert.equal(imageWorkflow.productionStarted, false);
assert.equal(imageWorkflow.reviewApproved, false);
assert.equal(imageWorkflow.releaseCompleted, false);

console.log('creator workflow model tests passed');
