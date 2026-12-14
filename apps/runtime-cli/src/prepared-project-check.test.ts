import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectPreparedProject } from './prepared-project-check.js';
const root = await mkdtemp(join(tmpdir(), 'prepared-check-'));
const previous = process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT;
try {
  process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT = root;
  const empty = await inspectPreparedProject(root);
  assert.equal(empty.ready, false);
  for (const group of ['documents', 'resources', 'subtitles', 'recipe']) assert.ok(empty.issues.some((i) => i.group === group));
  await writeFile(join(root, 'episode.json'), '{bad json');
  await writeFile(join(root, 'motion-plan.json'), JSON.stringify({ projects: {}, outro: {} }));
  await writeFile(join(root, 'audio_meta.json'), JSON.stringify({ status: 'structure_preview_not_final', srt_path: 'bad.srt', audio_path: '../escape.mp3' }));
  await writeFile(join(root, 'bad.srt'), '1\n00:00:02,000 --> 00:00:01,000\nwrong\n');
  const broken = await inspectPreparedProject(root);
  for (const code of ['invalid_json', 'path_outside_project', 'audio_not_final', 'invalid_srt_timing', 'anchor_missing']) assert.ok(broken.issues.some((i) => i.code === code), code);
  assert.notEqual(empty.fingerprint, broken.fingerprint, 'Changed inputs invalidate the snapshot.');
  await mkdir(join(root, 'snapshots'));
  await writeFile(join(root, 'snapshots', 'review.png'), 'review output');
  assert.equal((await inspectPreparedProject(root)).fingerprint, broken.fingerprint, 'Review screenshots are not production inputs.');
  await writeFile(join(root, 'episode.json'), JSON.stringify({ projects: [null, {}] }));
  const malformed = await inspectPreparedProject(root);
  assert.equal(malformed.ready, false);
  assert.ok(malformed.issues.some((i) => i.code === 'project_copy'));
  await symlink('/tmp', join(root, 'escape'));
  assert.deepEqual((await inspectPreparedProject(root)).issues.map((i) => i.code), ['directory_not_authorized']);
} finally {
  if (previous === undefined) delete process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT; else process.env.MAXSOCIAL_RECIPE_PROJECT_ROOT = previous;
  await rm(root, { recursive: true, force: true });
}
console.log('prepared-project aggregation, malformed inputs, snapshot and grant tests passed');
