// Regression set for narration quality. Each folder under fixtures/narration holds a real draft,
// a human label and (optionally) a rewrite. Bad drafts must trip the expected rules; rewrites must pass.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { draftReviewErrors, reviewVideoDraft } from '../dist/index.js';

const root = new URL('./fixtures/narration/', import.meta.url);
const read = (dir, file) => JSON.parse(readFileSync(new URL(`${dir}/${file}`, root), 'utf8'));

for (const dir of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)) {
  const label = read(dir, 'label.json');
  test(`${dir}: ${label.verdict} draft trips the expected rules`, () => {
    const review = reviewVideoDraft(read(dir, 'draft.json'));
    const errors = new Set(draftReviewErrors(review).map(issue => issue.code));
    const all = new Set(review.issues.map(issue => issue.code));
    if (label.verdict === 'bad') assert.ok(errors.size > 0, 'a bad sample must produce at least one error');
    else assert.deepEqual([...errors], []);
    for (const code of label.expectErrors ?? []) assert.ok(errors.has(code), `expected error ${code}`);
    for (const code of label.expectWarnings ?? []) assert.ok(all.has(code), `expected warning ${code}`);
  });
  if (existsSync(new URL(`${dir}/rewrite.json`, root))) test(`${dir}: rewrite passes without errors`, () => {
    const rewrite = read(dir, 'rewrite.json');
    const review = reviewVideoDraft({ ...rewrite, visual: rewrite.narration.map(() => '画面') });
    assert.deepEqual(draftReviewErrors(review), []);
  });
}
